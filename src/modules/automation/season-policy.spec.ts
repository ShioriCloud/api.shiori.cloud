import { AutomationAdminController } from './automation-admin.controller';
import { AutomationService } from './automation.service';
import { currentScope, seasonState } from './season-policy';

const id = '1ca1504c-c249-4404-ba4a-60f20c507136';
const now = currentScope();
const [year, season] = now.split('-');
const anime = { year: Number(year), season, airingStatus: 'RELEASING' };
const previous = { ...anime, year: anime.year - 1 };

it('follows Tehran winter across the Gregorian year boundary', () => {
  expect(currentScope(new Date('2026-12-24T00:00Z'))).toBe('2027-WINTER');
  expect(currentScope(new Date('2027-01-02T00:00Z'))).toBe('2027-WINTER');
  expect(currentScope(new Date('2027-04-04T00:00Z'))).toBe('2027-SPRING');
});

it('blocks missing dates, future titles and unstarted or finished shows even with approval', () => {
  const p = { extra: { automation_scope: now } };
  expect(seasonState({ ...anime, year: null }, p).stage).toBe('unknown');
  expect(seasonState({ ...anime, year: anime.year + 1 }, p).stage).toBe(
    'future',
  );
  expect(
    seasonState({ ...anime, airingStatus: 'NOT_YET_RELEASED' }, p).stage,
  ).toBe('waiting');
  expect(seasonState({ ...anime, airingStatus: 'FINISHED' }, p).stage).toBe(
    'ended',
  );
  expect(seasonState(anime, p).stage).toBe('approved');
  expect(seasonState(previous, p, anime.year + 1 + '-' + season).stage).toBe(
    'continuing',
  );
});

function fixture(a = previous, status = 'active') {
  const config = { status };
  const profile = {
    extra: {
      episode_search_offset: 12,
      processing: { mode: 'direct' },
    } as Record<string, unknown>,
  };
  const service = Object.assign(Object.create(AutomationService.prototype), {
    requireAnime: async () => a,
    ensureConfig: async () => config,
    configRepo: { findOne: async () => config, save: jest.fn() },
    profileRepo: { findOne: async () => profile, save: jest.fn() },
  });
  service.serializeIntake = (fn: (s: AutomationService) => unknown) =>
    fn(service);
  const change = (action: string, scope = now, confirmed = true) =>
    service.changeSeason({ scope, action, ids: [id], confirmed });
  return { service, config, profile, change };
}

it('requires confirmation each season and keeps the original processing plan', async () => {
  const { change, service, profile } = fixture();
  await expect(change('carry', '2020-FALL')).rejects.toThrow();
  await expect(change('carry', now, false)).rejects.toThrow();
  expect((await service.checkEligibility(id, 1)).ok).toBe(false);
  await change('carry');
  expect(profile.extra).toEqual({
    episode_search_offset: 12,
    processing: { mode: 'direct' },
    automation_scope: now,
  });
  expect((await service.checkEligibility(id, 1)).ok).toBe(true);
  await expect(change('carry')).rejects.toThrow();
  await expect(change('archive')).rejects.toThrow();
});

it('archive and restore never re-enable a title without approval', async () => {
  const { change, config, service, profile } = fixture();
  await change('archive');
  expect(config.status).toBe('disabled');
  expect(seasonState(previous, profile).stage).toBe('archived');
  await expect(change('carry')).rejects.toThrow();
  await change('restore');
  expect((await service.checkEligibility(id, 2)).ok).toBe(false);
  expect(profile.extra.episode_search_offset).toBe(12);
});

it('keeps paused titles paused and requires a saved profile for new titles', async () => {
  const paused = fixture(previous, 'paused');
  await paused.change('carry');
  expect(paused.config.status).toBe('paused');
  const current = fixture(anime, 'disabled');
  await expect(current.change('approve')).rejects.toThrow();
  current.profile.extra.automation_configured = now;
  await current.change('approve');
  expect(current.config.status).toBe('active');
});

it('imports inactive schedule candidates without reactivating existing titles', async () => {
  const { service } = fixture();
  const candidates = [
    { ...anime, id: 'existing' },
    { ...anime, id: 'new', airingStatus: 'NOT_YET_RELEASED' },
    { ...anime, id: 'future', year: anime.year + 1 },
  ];
  const source = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: async () => candidates,
  };
  const writer = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest
      .fn()
      .mockResolvedValueOnce({ raw: [] })
      .mockResolvedValueOnce({ raw: [{ id }] }),
  };
  service.animeRepo = { createQueryBuilder: () => source };
  service.configRepo.createQueryBuilder = () => writer;
  expect(await service.syncFromWeeklySchedule()).toMatchObject({
    created: 1,
    activated: 0,
    skipped_preserved: 1,
  });
  expect(writer.orIgnore).toHaveBeenCalledTimes(2);
  expect(writer.values).toHaveBeenCalledWith({
    animeId: 'new',
    status: 'disabled',
    triggerMode: 'subtitle',
  });
  expect(service.profileRepo.save).not.toHaveBeenCalled();
});

it('requires a single configured owner for carry, never a request-supplied identity', () => {
  const controller = Object.create(AutomationAdminController.prototype);
  controller.automation = { changeSeason: jest.fn() };
  const request = { portalRole: 'admin', portalTelegramUserId: '101' };
  const body = { action: 'carry', confirmed: true, owner: '101' };
  for (const owner of [undefined, '', '101,202', '202']) {
    controller.config = { get: () => owner };
    expect(() => controller.changeSeason(body, request)).toThrow();
  }
  expect(controller.automation.changeSeason).not.toHaveBeenCalled();
  controller.config = { get: () => '101' };
  controller.changeSeason(body, request);
  expect(controller.automation.changeSeason).toHaveBeenCalledTimes(1);
});

it('restricts approvals to administrators', () => {
  const controller = Object.create(AutomationAdminController.prototype);
  controller.automation = { changeSeason: jest.fn() };
  expect(() =>
    controller.changeSeason({}, { portalRole: 'moderator' }),
  ).toThrow();
  expect(controller.automation.changeSeason).not.toHaveBeenCalled();
});

it('prevents a new title from being transferred before the first release', async () => {
  const { change, service } = fixture(
    { ...anime, airingStatus: 'NOT_YET_RELEASED' },
    'disabled',
  );
  await expect(change('approve')).rejects.toThrow();
  await expect(change('carry')).rejects.toThrow();
  expect(service.profileRepo.save).not.toHaveBeenCalled();
});

it('retains the subtitle for later review while the season is pending', async () => {
  const { service } = fixture();
  service.findPairedJob = async () => null;
  service.subRepo = { save: jest.fn() };
  service.toSubmissionDto = (s: unknown) => s;
  const result = await service.processMatchedSubmission({
    animeId: id,
    episodeNumber: 1,
    extractedMeta: { test_mode: true },
  });
  expect(result).toMatchObject({ job: null, reason: 'season_pending' });
  expect(service.subRepo.save).toHaveBeenCalledWith(
    expect.objectContaining({
      status: 'ineligible',
      extractedMeta: { test_mode: true },
    }),
  );
});

it('blocks manual creation and queue retries for an unapproved title', async () => {
  const { service } = fixture();
  service.jobRepo = {
    findOne: async () => ({ animeId: id, episodeNumber: 1, state: 'FAILED' }),
    save: jest.fn(),
  };
  await expect(service.retryJob('job')).rejects.toThrow('season_pending');
  await expect(
    service.createManualJob({ anime_id: id, episode_number: 1 }),
  ).rejects.toThrow('season_pending');
  expect(service.jobRepo.save).not.toHaveBeenCalled();
});
