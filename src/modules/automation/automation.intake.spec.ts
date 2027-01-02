import { currentScope } from './season-policy';
import { AutomationService } from './automation.service';

function fixture() {
  const [year, season] = currentScope().split('-');
  const part = { id: 'part2', title: 'Series Part 2', year: +year, season, airingStatus: 'RELEASING' };
  const profile = { anime: part, animeId: part.id, altTitles: ['Series'], extra: { episode_search_offset: 13, automation_scope: currentScope() } };
  const rows = [profile];
  const exact = [{ id: 'part1' }];
  const qb = { where: jest.fn().mockReturnThis(), getMany: async () => exact };
  const config = { status: 'disabled' };
  const sub = { id: 'sub', status: 'ineligible', animeId: part.id, episodeNumber: 10,
    matchNote: 'automation_disabled', originalFileName: 'Series - 23.zip', telegramFileId: 'test-file',
    extractedMeta: { test_mode: true } };
  const service = Object.assign(Object.create(AutomationService.prototype), {
    animeRepo: { createQueryBuilder: () => qb },
    profileRepo: { find: async () => rows, findOne: async () => profile },
    configRepo: { findOne: async () => config, save: jest.fn() },
    subRepo: { findOne: async () => sub, save: jest.fn() },
    requireAnime: async () => part, ensureProfile: jest.fn(),
    checkEligibility: jest.fn().mockResolvedValue({ ok: true, mode: 'active' }),
    eventRepo: { create: (x: object) => x, save: jest.fn() },
    jobRepo: { findOne: async () => null, create: (x: object) => x,
      save: jest.fn(async (x: object) => ({ id: 'job', ...x })) },
  });
  return { service, sub, rows, exact, config };
}

it('maps the base title and absolute number to the correct split cour', async () => {
  const { service, exact, rows } = fixture();
  expect(await service.resolveAnimeByTitle('Series', 23)).toMatchObject({ anime: { id: 'part2' }, localEpisode: 10 });
  expect(await service.resolveAnimeByTitle('Series', 13)).toMatchObject({ anime: { id: 'part1' } });
  exact[0] = { id: 'part2' };
  expect(await service.resolveAnimeByTitle('Series Part 2', 10)).toEqual({ anime: { id: 'part2' }, note: 'exact_title' });
  exact.length = 0;
  rows.push({ ...rows[0], animeId: 'other' });
  expect(await service.resolveAnimeByTitle('Series', 23)).toMatchObject({ anime: null, note: 'ambiguous_offset' });
});

it('activates only a disabled matched anime and retries the same test file once', async () => {
  const { service, sub, config } = fixture();
  service.findPairedJob = async () => null;
  const opts = { activate: true, anime_id: 'part2', episode_number: 10 };
  await expect(service.resolveSubtitleSubmission(sub.id, { ...opts, anime_id: 'part1' })).rejects.toThrow();
  expect(config.status).toBe('disabled');
  const result = await service.resolveSubtitleSubmission(sub.id, opts);
  expect(config.status).toBe('active');
  expect(result.job).toMatchObject({ test_mode: true, subtitle_submission_id: sub.id, state: 'ELIGIBLE' });
  await expect(service.resolveSubtitleSubmission(sub.id, opts)).rejects.toThrow();
  expect(service.jobRepo.save).toHaveBeenCalledTimes(1);
});

it('returns the sibling job without a second create or live notification', async () => {
  const { service, sub } = fixture();
  const query = { innerJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(),
    getOne: async () => ({ id: 'paired', idempotencyKey: 'test:first', episodeNumber: 10 }) };
  service.jobRepo.createQueryBuilder = () => query;
  const res = await service.processMatchedSubmission(sub);
  expect(query.andWhere).toHaveBeenCalledWith(expect.stringContaining('test:%'), {test:true});
  expect(query.andWhere).toHaveBeenCalledWith(expect.stringContaining(':other'), expect.objectContaining({ other: 'Series - 23.ass', fileId: 'test-file', sameName: 'Series - 23.zip' }));
  expect(query.andWhere.mock.calls.flat().join(' ')).not.toContain('created_at');
  expect(res.job.id).toBe('paired');
  expect(service.jobRepo.save).not.toHaveBeenCalled();
});

describe('history matching and replay', () => {
  it('uses exact archive titles and rejects partial, conflicting and inconsistent matches', async () => {
    const { service, exact } = fixture();
    exact.length = 0;
    const episode = { anime_id: 'part2', episode_number: '3', name: '[Shiori] Horemajo - 03 [1080p HEVC].mkv' };
    const history = [episode];
    service.animeRepo.query = async () => history;
    service.profileRepo.find = async () => [];
    expect((await service.resolveAnimeByTitle('Horemajo', 11)).localEpisode).toBe(11);
    expect((await service.resolveAnimeByTitle('Hore', 11)).anime).toBeNull();
    history.push({ ...episode, anime_id: 'other' });
    expect((await service.resolveAnimeByTitle('Horemajo', 11)).anime).toBeNull();
    history[1] = { ...episode, episode_number: '2' };
    expect((await service.resolveAnimeByTitle('Horemajo', 11)).anime).toBeNull();
  });

  it('pairs only the pending sibling of the same mode', async () => {
    const { service, sub } = fixture();
    const testPair = { ...sub, revision: 1, status: 'ambiguous' };
    const realPair = { ...testPair, extractedMeta: {test_mode:false} };
    const qb = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(), getMany: async () => [testPair, realPair] };
    service.subRepo.createQueryBuilder = () => qb;
    await service.attachPendingPair(sub, 'test-job');
    expect(qb.andWhere.mock.calls.flat().join(' ')).not.toContain('created_at');
    expect(testPair.matchNote).toBe('paired:test-job');
    expect(realPair.status).toBe('ambiguous');
    expect(service.subRepo.save).toHaveBeenCalledTimes(1);
  });

  it('never learns from tests or replays production as a test', async () => {
    const { service, sub } = fixture();
    Object.assign(sub, { filenameTitle: 'Horemajo', status: 'ambiguous' });
    await expect(service.resolveSubtitleSubmission(sub.id, {
      anime_id: 'part2', episode_number: 10, remember_alias: true,
    })).rejects.toThrow('production');
    service.subRepo.findOneByOrFail = async () => ({ ...sub, extractedMeta: { test_mode:false } });
    await expect(service.rematchPendingTest(sub.id)).rejects.toThrow('test submission');
  });
});
