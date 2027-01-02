import { processing } from './processing';
const rule = {
  source: 'direct',
  title: 'Example',
  from: 13,
  to: 24,
  first: 1,
  part: 2,
  season: 0,
};
const plan = {
  mode: 'direct',
  group: 'ToonsHub',
  waitMinutes: 60,
  rules: [rule],
};
const preset = {
  VersionMajor: 72,
  VersionMinor: 0,
  VersionMicro: 0,
  PresetList: [
    { PresetName: 'Example', VideoEncoder: 'x264', FileFormat: 'av_mkv' },
  ],
};
test('round trip all modes and separate numbering', () => {
  for (const mode of ['direct', 'encode', 'hybrid']) {
    const body = {
      ...plan,
      mode,
      preset,
      rules: [rule, { ...rule, source: 'encode' }],
    };
    expect(processing(body)).toEqual(body);
  }
});
test('reject unsafe or ambiguous profiles', () => {
  for (const patch of [
    { mode: 'bad' },
    { mode: 'encode' },
    { rules: [rule, rule] },
    { waitMinutes: -1 },
    { preset: {} },
    {
      preset: {
        ...preset,
        PresetList: [
          { ...preset.PresetList[0], VideoOptionExtra: 'stats=path' },
        ],
      },
    },
  ])
    expect(() => processing({ ...plan, ...patch })).toThrow();
});

import { currentScope } from './season-policy';
import { AutomationService } from './automation.service';
test('profile save and worker DTO preserve numbering, preset and existing fields', async () => {
  const service = Object.create(AutomationService.prototype);
  const [year, season] = currentScope().split('-');
  service.requireAnime = async () => ({ year: +year, season, airingStatus: 'RELEASING' });
  service.ensureProfile = async () => ({ extra: { search_season: 2 } });
  service.profileRepo = { save: async (v: unknown) => v };
  const config = { ...plan, mode: 'hybrid', preset };
  const dto = await service.upsertSourceProfile('x', {
    extra: { processing: config, automation_scope: currentScope(), automation_archived: true },
  });
  expect(dto.extra).toEqual({ search_season: 2, processing: config, automation_configured: currentScope() });
  expect(dto.custom_encoding_enabled).toBe(true);
  expect(dto.handbrake_preset).toBe('Example');
  await expect(
    service.upsertSourceProfile('x', {
      preferred_groups: ['ToonsHub'],
      extra: { processing: config },
    }),
  ).rejects.toThrow();
});
test('encoding lease renewal only for owner in the same mode', async () => {
  const s = Object.create(AutomationService.prototype);
  const job = {
    id: 'a',
    idempotencyKey: 'test:a',
    state: 'ENCODING',
    claimedBy: 'w', claimedAt: new Date(), claimId: 'generation',
  };
  const save = jest.fn();
  s.scoped = () => s;
  s.jobRepo = {
    manager: { transaction: (run: (manager: object) => unknown) => run({}) },
    findOne: async () => job, save,
  };
  const body = { test_mode: true, worker_id: 'w', claim_id: 'generation' };
  await s.heartbeat('a', body);
  await expect(s.heartbeat('a', { ...body, test_mode: false })).rejects.toThrow();
  job.claimedBy = 'other';
  await expect(s.heartbeat('a', body)).rejects.toThrow();
  expect(save).toHaveBeenCalledTimes(1);
});
