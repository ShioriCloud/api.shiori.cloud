import { AutomationService } from './automation.service';
import { AutomationAdminController } from './automation-admin.controller';
import { DataSource, EntitySchema } from 'typeorm';
import {
  Anime,
  AnimeEpisode,
  AutomationJob,
  AutomationJobEvent,
  SubtitleSubmission,
} from '../../entities';
import { ProductionReviewService } from './production-review.service';

// Run with a fresh local PostgreSQL test database only. Never use app connection settings.
const settings = {
  PREMIUM_PUBLISH_WORKER: 'worker',
  PREMIUM_TEST_CHANNEL: '-100111',
  PREMIUM_PUBLISH_CHANNEL: '-100222',
  SHIORI_REVIEW_SECRET: 'x'.repeat(32),
  SHIORI_WORKER_REVIEW_SECRET: 'y'.repeat(32),
  'telegram.adminUserId': '123,124',
  SHIORI_REVIEWER_IDS: '123',
};
const notify = { notifyEpisodeRelease: jest.fn() };
const service = (db?: DataSource) =>
  new ProductionReviewService(
    db!,
    { get: (k: keyof typeof settings) => settings[k] } as any,
    notify as any,
  );
it('returns effective dashboard permissions and denies legacy approval for non-reviewers', async () => {
  const api = { getJob: async () => ({ job: {} }), requestPublish: jest.fn() };
  const controller = new AutomationAdminController(
    api as any,
    {} as any,
    service(),
  );
  for (const [role, id, allowed] of [
    ['admin', '123', true],
    ['admin', '124', false],
    ['editor', '123', false],
  ]) {
    const req = { portalRole: role, portalTelegramUserId: id } as any;
    expect((await controller.getJob('job', req)).can_review).toBe(allowed);
    if (!allowed) expect(() => controller.requestPublish('job', req)).toThrow();
  }
  expect(api.requestPublish).not.toHaveBeenCalled();
});
it('separates admin, bot and worker privileges', () => {
  const s = service();
  expect(() => s.checkBot(settings.SHIORI_REVIEW_SECRET, '124')).toThrow();
  expect(() =>
    s.checkBot(settings.SHIORI_WORKER_REVIEW_SECRET, '123'),
  ).toThrow();
  expect(() => s.checkWorker(settings.SHIORI_REVIEW_SECRET)).toThrow();
  s.checkBot(settings.SHIORI_REVIEW_SECRET, '123');
});

it('blocks general admins before accessing a job and allows explicit additions only', async () => {
  const s = service();
  for (const action of ['approve', 'reject', 'manual'] as const) {
    await expect(
      s.decide('job', 'review', action, '124'),
    ).rejects.toMatchObject({ status: 403 });
  }
  const original = settings.SHIORI_REVIEWER_IDS;
  try {
    settings.SHIORI_REVIEWER_IDS = '';
    expect(() => s.checkBot(settings.SHIORI_REVIEW_SECRET, '123')).toThrow();
    settings.SHIORI_REVIEWER_IDS = '123, 124';
    s.checkBot(settings.SHIORI_REVIEW_SECRET, '124');
    expect(() => s.requireReviewer('12')).toThrow();
  } finally {
    settings.SHIORI_REVIEWER_IDS = original;
  }
});

(process.env.SHIORI_REVIEW_PG_TEST === '1' ? describe : describe.skip)(
  'isolated publication database',
  () => {
    const id = { type: 'uuid', primary: true, generated: 'uuid' };
    const animeId = { type: 'uuid', name: 'anime_id' };
    const episodeNumber = { type: 'numeric', name: 'episode_number' };
    const schema = (target: any, columns: any, extra = {}) =>
      new EntitySchema({
        target,
        name: target.name,
        columns: { id, ...columns },
        ...extra,
      });
    const db = new DataSource({
      type: 'postgres',
      // The isolated cluster supplies a random loopback port and credentials.
      synchronize: true,
      entities: [
        schema(
          Anime,
          {
            title: { type: 'text' },
            ...Object.fromEntries(
              ['last_episode_at', 'last_edited_at', 'updated_at'].map((k) => [
                k,
                { type: 'timestamptz', nullable: true },
              ]),
            ),
          },
          { tableName: 'anime' },
        ),
        schema(AnimeEpisode, {
          animeId,
          episodeNumber,
          videoFileType: { type: 'text' },
          downloadLink: { type: 'text', nullable: true },
        }),
        schema(AutomationJobEvent, {
          jobId: { type: 'uuid' },
          fromState: { type: 'text', name: 'from_state', nullable: true },
          toState: { type: 'text', name: 'to_state', nullable: true },
          createdAt: { type: 'timestamptz', name: 'created_at', createDate: true },
          message: { type: 'text' },
          meta: { type: 'jsonb' },
        }),
        schema(
          SubtitleSubmission,
          {
            originalFileName: { name: 'original_file_name', type: 'text' },
            telegramChatId: { name: 'telegram_chat_id', type: 'text' },
            telegramFileId: { name: 'telegram_file_id', type: 'text' },
            extractedMeta: { name: 'extracted_meta', type: 'jsonb' },
          },
        ),
        schema(
          AutomationJob,
          {
            subtitleSubmissionId: { name: 'subtitle_submission_id', type: 'uuid', nullable: true },
            createdAt: { name: 'created_at', type: 'timestamptz', createDate: true },
            animeId,
            episodeNumber,
            idempotencyKey: { name: 'idempotency_key', type: 'text' },
            draftId: { type: 'uuid', nullable: true, name: 'draft_id' },
            progress: { type: 'jsonb' },
            state: { type: 'text' },
            archiveFileKey: { type: 'text' },
            downloadLink: { type: 'text' },
            updatedAt: {
              type: 'timestamptz',
              updateDate: true,
              name: 'updated_at',
            },
          },
          {
            relations: {
              anime: {
                type: 'many-to-one',
                target: () => Anime,
                joinColumn: { name: 'anime_id' },
              },
            },
          },
        ),
      ],
    });
    const s = service(db);
    const aid = '9abbeb1a-de0e-4c54-a4e9-9513481dc553';
    const jobId = '254a7966-574b-4084-8b14-b5c605175b17';
    let finish: () => void;
    let lifecycle: Promise<void>;
    beforeAll(async () => {
      const { withIsolatedPostgres } = await import('../../../scripts/test-automation-pg');
      const untilDone = new Promise<void>(resolve => { finish = resolve; });
      await new Promise<void>((ready, reject) => {
        lifecycle = withIsolatedPostgres(async cluster => {
          const opts = cluster.options;
          if (opts.type !== 'postgres' || opts.host !== '127.0.0.1') throw Error('Expected isolated PostgreSQL');
          const { host, port, username, password, database } = opts;
          db.setOptions({ host, port, username, password, database });
          try {
            await db.initialize();
            await db.manager.insert(Anime, { id: aid, title: 'Juukishi' });
            ready();
            await untilDone;
          } finally {
            if (db.isInitialized) await db.destroy();
          }
        });
        lifecycle.catch(reject);
      });
    }, 60000);
    afterAll(async () => {
      finish?.();
      await lifecycle;
    }, 30000);
    it('pairs repeated Ranma batches with rotated IDs and respects mode, chat and corrections', async () => {
      const svc = Object.assign(Object.create(AutomationService.prototype), {
        jobRepo: db.getRepository(AutomationJob),
      });
      for (const ep of [10, 11, 12]) {
        const name = 'Ranma ½ (2024) S3 - ' + ep + ' [Shiori].';
        const sub = await db.manager.save(SubtitleSubmission, {
          originalFileName: name + (ep === 11 ? 'ass' : 'zip'),
          telegramChatId: 'test-chat', telegramFileId: 'first', extractedMeta: {},
        });
        const job = await db.manager.save(AutomationJob, {
          animeId: aid, episodeNumber: ep, subtitleSubmissionId: sub.id,
          archiveFileKey: '', downloadLink: '',
          state: 'ELIGIBLE', progress: {}, idempotencyKey: 'test:' + sub.id,
        });
        const repeat = { ...sub, id: jobId, animeId: aid, episodeNumber: ep,
          telegramFileId: 'rotated', extractedMeta: { test_mode: true, file_unique_id: 'stable' } };
        const find = (overrides = {}) => svc.findPairedJob({ ...repeat, ...overrides });
        expect((await find())?.id).toBe(job.id);
        expect((await find({ originalFileName: name + (ep === 11 ? 'ZIP' : 'ASS') }))?.id).toBe(job.id);
        expect(await find({ telegramChatId: 'other' })).toBeNull();
        expect(await find({ extractedMeta: { test_mode: false } })).toBeNull();
        await db.manager.update(SubtitleSubmission, sub.id, { extractedMeta: { file_unique_id: 'stable' } });
        await db.manager.update(AutomationJob, job.id, { state: 'TEST_COMPLETED' });
        expect((await find())?.id).toBe(job.id);
        expect(await find({ extractedMeta: { test_mode: true, file_unique_id: 'correction' } })).toBeNull();
        await db.manager.update(AutomationJob, job.id, { state: 'CANCELLED' });
        expect(await find()).toBeNull();
        await db.manager.update(AutomationJob, job.id, {
          idempotencyKey: 'prod:' + sub.id, state: 'ELIGIBLE',
        });
        expect(await find()).toBeNull();
        expect(await find({ extractedMeta: { file_unique_id: 'correction' } })).toBeNull();
        expect((await find({ extractedMeta: { file_unique_id: 'stable' } }))?.id).toBe(job.id);
      }
    });
    it('locks selected retry jobs, skips stale or cross-mode entries, and never retries twice', async () => {
      const empty = {} as never;
      const svc = new AutomationService(
        empty,
        empty,
        empty,
        db.getRepository(AutomationJob),
        empty,
        empty,
        empty,
        empty,
      );
      const create = async (key: string) => {
        const job = await db.manager.save(AutomationJob, {
          animeId: aid,
          episodeNumber: 44,
          idempotencyKey: key,
          state: 'NEEDS_REVIEW',
          progress: {},
          archiveFileKey: 'file',
          downloadLink: 'test',
        });
        return { id: job.id, updated_at: job.updatedAt.toISOString() };
      };
      const test = await create('test:44'),
        real = await create('real:44');
      await expect(svc.bulkRetryJobs({})).rejects.toThrow();
      await expect(
        svc.bulkRetryJobs({ test_mode: true, jobs: [test, test] }),
      ).rejects.toThrow();
      const mixed = await svc.bulkRetryJobs({
        test_mode: true,
        jobs: [real, { ...test, updated_at: new Date(0).toISOString() }],
      });
      expect(mixed.succeeded).toBe(0);
      const run = () => svc.bulkRetryJobs({ test_mode: true, jobs: [test] });
      const result = await Promise.all([run(), run()]);
      expect(result.map((r) => r.succeeded).sort()).toEqual([0, 1]);
      expect(
        (await db.manager.findOneByOrFail(AutomationJob, { id: real.id }))
          .state,
      ).toBe('NEEDS_REVIEW');
      expect(
        (await db.manager.findOneByOrFail(AutomationJob, { id: test.id }))
          .state,
      ).toBe('ELIGIBLE');
      expect(
        await db.manager.countBy(AutomationJobEvent, { jobId: test.id }),
      ).toBe(1);
      await db.manager.delete(AutomationJobEvent, { jobId: test.id });
      await db.manager.delete(AutomationJob, [test.id, real.id]);
    });
    it('records manual Juukishi E25 twice without promoting test files or notifying', async () => {
      await db.manager.insert(AutomationJob, {
        id: jobId,
        animeId: aid,
        episodeNumber: 25,
        idempotencyKey: 'test:25',
        state: 'TEST_COMPLETED',
        progress: { test_preview: 'saved' },
        archiveFileKey: 'test',
        downloadLink: 'test',
      });
      await db.manager.insert(AnimeEpisode, {
        animeId: aid,
        episodeNumber: 25,
        videoFileType: 'free',
        downloadLink: 'original',
      });
      await expect(s.decide(jobId, jobId, 'approve', '123')).rejects.toThrow();
      await Promise.all(
        [1, 2].map(() => s.decide(jobId, jobId, 'manual', '123')),
      );
      expect(
        await db.manager.findOneBy(AutomationJob, { id: jobId }),
      ).toMatchObject({
        state: 'TEST_COMPLETED',
        progress: { publication: { phase: 'manual' }, test_preview: 'saved' },
      });
      expect(await db.manager.count(AutomationJobEvent)).toBe(1);
      expect(await db.manager.count(AnimeEpisode)).toBe(1);
      expect(
        await db.manager.findOneBy(AnimeEpisode, { animeId: aid }),
      ).toMatchObject({ videoFileType: 'free', downloadLink: 'original' });
      expect(await s.claim('worker')).toEqual({ item: null });
      expect(notify.notifyEpisodeRelease).not.toHaveBeenCalled();
    });
    it.each(['softsub', 'hardsub', 'free'])(
      'manual preserves %s links in both modes',
      async (videoFileType) => {
        for (const testMode of [true, false]) {
          const episodeNumber =
            40 +
            ['softsub', 'hardsub', 'free'].indexOf(videoFileType) +
            (testMode ? 0 : 5);
          const id = crypto.randomUUID();
          const state = testMode ? 'TEST_COMPLETED' : 'AWAITING_APPROVAL';
          const where = { animeId: aid, episodeNumber };
          await db.manager.insert(AutomationJob, {
            ...where,
            id,
            state,
            idempotencyKey: (testMode ? 'test:' : 'live:') + episodeNumber,
            progress: testMode ? {} : { publication: { id, phase: 'ready' } },
            archiveFileKey: 'new',
            downloadLink: 'https://t.me/example?start=get_new',
          });
          const decide = () => s.decide(id, id, 'manual', '123');
          if (testMode)
            await expect(decide()).rejects.toThrow(
              'Register the real episode first',
            );
          if (videoFileType !== 'softsub') {
            await db.manager.insert(AnimeEpisode, {
              ...where,
              videoFileType: 'softsub',
              downloadLink: null,
            });
            if (testMode)
              await expect(decide()).rejects.toThrow(
                'Register the real episode first',
              );
          }
          await db.manager.insert(AnimeEpisode, {
            ...where,
            videoFileType,
            downloadLink: 'original',
          });
          const rows = () =>
            db.manager.find(AnimeEpisode, { where, order: { id: 'ASC' } });
          const before = await rows();
          await expect(decide()).resolves.toMatchObject({ phase: 'manual' });
          expect(await rows()).toEqual(before);
          expect(
            (await db.manager.findOneByOrFail(AutomationJob, { id })).state,
          ).toBe(testMode ? 'TEST_COMPLETED' : 'PUBLISHED');
          expect(await s.claim('worker')).toEqual({ item: null });
          expect(notify.notifyEpisodeRelease).not.toHaveBeenCalled();
        }
      },
    );
    it.each(['reject', 'approve', 'manual'] as const)(
      'private receipt then %s',
      async (action) => {
        const episode = 30 + ['reject', 'approve', 'manual'].indexOf(action);
        const review = crypto.randomUUID();
        const job = await db.manager.save(
          AutomationJob,
          db.manager.create(AutomationJob, {
            animeId: aid,
            episodeNumber: episode,
            idempotencyKey: 'live:' + episode,
            state: 'DRAFT_QUEUED',
            progress: { publication: { phase: 'preview', id: review } },
            archiveFileKey: 'key',
            downloadLink: 'https://t.me/example?start=get_key',
          }),
        );
        expect((await s.claim('worker')).item?.phase).toBe('preview');
        await expect(
          s.decide(job.id, review, 'approve', '123'),
        ).rejects.toThrow();
        const receipt = {
          worker: 'worker',
          review_id: review,
          phase: 'preview',
          message_id: 4,
          photo_id: '33',
          channel_id: '-100111',
        };
        await s.delivered(job.id, receipt);
        expect((await s.claim('worker')).item).toBeNull();
        expect((await s.inbox('123')).items).toHaveLength(1);
        await s.received(job.id, review, '123');
        expect((await s.inbox('123')).items).toHaveLength(0);
        const results = await Promise.allSettled([
          s.decide(job.id, review, action, '123'),
          s.botDecision(review, action, '123'),
        ]);
        expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect(
          await db.manager.countBy(AnimeEpisode, { episodeNumber: episode }),
        ).toBe(action === 'reject' ? 0 : 1);
        const task = await s.claim('worker');
        if (action !== 'approve') {
          expect(task.item).toBeNull();
          return;
        }
        expect(task.item?.preview_id).toBe(4);
        expect(notify.notifyEpisodeRelease).not.toHaveBeenCalled();
        const final = {
          ...receipt,
          phase: 'approved',
          channel_id: '-100222',
          message_id: 8,
        };
        await expect(
          s.delivered(job.id, { ...final, photo_id: '99' }),
        ).rejects.toThrow();
        await s.delivered(job.id, final);
        await expect(s.delivered(job.id, final)).rejects.toThrow();
        expect(notify.notifyEpisodeRelease).toHaveBeenCalledTimes(1);
      },
    );
    it('reads the latest 100 progress events and the actual transition from PostgreSQL', async () => {
      const jobRepo = db.getRepository(AutomationJob);
      const eventRepo = db.getRepository(AutomationJobEvent);
      const svc = Object.assign(Object.create(AutomationService.prototype), {
        jobRepo, eventRepo, profileRepo: { findOne: async () => null },
      }) as AutomationService;
      const job = await jobRepo.save({
        animeId: aid, episodeNumber: 50, archiveFileKey: '', downloadLink: '',
        state: 'DOWNLOADING', progress: { qb_progress: 0.42 }, idempotencyKey: 'test:history',
      });
      const start = Date.parse('2026-12-21T10:00:00Z');
      await eventRepo.insert(Array.from({length: 110}, (_, i) => ({
        jobId: job.id, fromState: i ? 'DOWNLOADING' : 'DOWNLOAD_QUEUED',
        toState: 'DOWNLOADING', message: String(i), meta: {}, createdAt: new Date(start + i * 1000),
      })));
      const result = await svc.getJob(job.id);
      expect(result.events).toHaveLength(100);
      expect(result.events[0].message).toBe('10');
      expect(result.events[99].message).toBe('109');
      expect(result.state_changed_at).toBe(new Date(start).toISOString());
      expect(result.job.progress).toMatchObject({ qb_progress: 0.42 });
      expect(await eventRepo.countBy({jobId: job.id})).toBe(110);
    });
  },
);
