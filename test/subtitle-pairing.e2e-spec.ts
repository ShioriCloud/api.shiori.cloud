import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import * as entities from '../src/entities';
import { AutomationService } from '../src/modules/automation/automation.service';
import type { ChannelDraftsService } from '../src/modules/bot/channel-drafts.service';

// Use a disposable PostgreSQL instance. The test creates its own isolated schema.
const url = process.env.SHIORI_PAIRING_TEST_URL;
(url ? describe : describe.skip)('subtitle pairing on PostgreSQL', () => {
  const schema = 'pair_' + randomUUID().replace(/-/g, '');
  const db = new DataSource({
    type: 'postgres',
    url,
    schema,
    entities: Object.values(entities).filter((e) => typeof e === 'function'),
  });
  const {
    Anime,
    AnimeAutomationConfig,
    AnimeSourceProfile,
    AutomationJob,
    AutomationJobEvent,
    SubtitleSubmission,
  } = entities;
  const jobs = db.getRepository(AutomationJob);
  const submissions = db.getRepository(SubtitleSubmission);
  const service = new AutomationService(
    db.getRepository(Anime),
    db.getRepository(AnimeAutomationConfig),
    db.getRepository(AnimeSourceProfile),
    jobs,
    db.getRepository(AutomationJobEvent),
    submissions,
    {} as ChannelDraftsService,
    new ConfigService(),
  );
  let animeId: string;
  let seq = 0;
  beforeAll(async () => {
    await db.initialize();
    await db.query('CREATE SCHEMA ' + schema);
    await db.synchronize();
    animeId = (await db.getRepository(Anime).save({ title: 'Horemajo' })).id;
    await db
      .getRepository(AnimeAutomationConfig)
      .save({ animeId, status: 'active' });
  }, 30000);

  afterAll(async () => {
    if (db.isInitialized) {
      try {
        await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
      } finally {
        await db.destroy();
      }
    }
  });

  function post(
    ext: string,
    ep: number,
    testMode = true,
    chat = '123',
    message = String(++seq),
  ) {
    return service.serializeIntake((s) =>
      s.ingestSubtitleSubmission(
        {
          anime_id: animeId,
          episode_number: ep,
          telegram_chat_id: chat,
          telegram_message_id: message,
          telegram_file_id: 'file-' + message,
          original_file_name: `Horemajo - ${ep} [Shiori].${ext}`,
        },
        testMode,
      ),
    );
  }

  it.each([
    ['ass', 'ZIP', 10, true],
    ['zip', 'ASS', 11, true],
    ['ass', 'zip', 12, false],
    ['zip', 'ass', 13, false],
  ] as const)(
    'joins a day-late %s/%s pair for episode %i',
    async (first, second, ep, testMode) => {
      const { job } = await post(first, ep, testMode);
      const state = testMode ? 'TEST_COMPLETED' : 'PUBLISHED';
      await submissions.update(job!.subtitle_submission_id!, {
        createdAt: new Date(Date.now() - 86400000),
      });
      await jobs.update(job!.id, { state, progress: { marker: 'preserve' } });
      const before = await jobs.findOneByOrFail({ id: job!.id });
      const message = String(++seq);
      const result = await post(second, ep, testMode, '123', message);
      expect(result).toMatchObject({
        duplicate: true,
        job: { id: job!.id, state },
      });
      if (!testMode) await post(second, ep, false, '123', message);
      expect(await jobs.findBy({ animeId, episodeNumber: ep })).toEqual([
        before,
      ]);
      expect(await submissions.countBy({ animeId, episodeNumber: ep })).toBe(2);
    },
  );

  it('serializes simultaneous posts but separates channels and modes', async () => {
    const [a, b] = await Promise.all([post('ass', 14), post('zip', 14)]);
    expect(a.job!.id).toBe(b.job!.id);
    expect((await post('ass', 14, false)).job!.id).not.toBe(a.job!.id);
    expect((await post('zip', 14, true, '456')).job!.id).not.toBe(a.job!.id);
  });

  it.each(['CANCELLED', 'FAILED'] as const)(
    'allows a new pair after %s',
    async (state) => {
      const ep = state === 'CANCELLED' ? 15 : 16;
      const first = await post('ass', ep);
      await jobs.update(first.job!.id, { state });
      const retry = await post('zip', ep);
      expect(retry.job!.id).not.toBe(first.job!.id);
      expect(retry.job!.state).toBe('ELIGIBLE');
    },
  );

  it('distinguishes a same-format correction from a duplicate upload', async () => {
    const first = await post('ass', 17);
    await jobs.update(first.job!.id, { state: 'TEST_COMPLETED' });
    const original = await submissions.findOneByOrFail({
      id: first.job!.subtitle_submission_id!,
    });
    const repeated = await service.serializeIntake((s) =>
      s.ingestSubtitleSubmission(
        {
          anime_id: animeId,
          episode_number: 17,
          telegram_chat_id: original.telegramChatId,
          telegram_message_id: String(++seq),
          telegram_file_id: original.telegramFileId!,
          original_file_name: original.originalFileName,
        },
        true,
      ),
    );
    expect(repeated.job!.id).toBe(first.job!.id);
    expect((await post('ass', 17)).job!.id).not.toBe(first.job!.id);
  });
});
