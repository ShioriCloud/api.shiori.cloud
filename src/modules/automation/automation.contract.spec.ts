import { randomUUID } from 'node:crypto';
import { FindOperator } from 'typeorm';
import type { AutomationJob, SubtitleSubmission } from '../../entities';
import type { AutomationJobState } from '../../entities/automation-job.entity';
import { AutomationBotController } from './automation-bot.controller';
import { AutomationService } from './automation.service';
import { ProductionReviewService } from './production-review.service';

// Wire shapes from tel-bot/subtitleIntakeService and softsub-worker/jobRunner.
// No credentials, filesystem uploads, network, real clock waits or database.
const post = {
  telegram_chat_id: '-100111',
  telegram_message_id: 17,
  telegram_file_id: 'file-17',
  original_file_name: 'Series - 03.ass',
  filename_title: 'Series',
  episode_number: 3,
  extracted_meta: {
    extension: '.ass',
    file_size: 128,
    mime_type: 'text/plain',
  },
};
const link = 'https://archive.invalid/?start=get_fixture';
const settings = {
  PREMIUM_PUBLISH_WORKER: 'reviewer',
  PREMIUM_PUBLISH_CHANNEL: '-100222',
  PREMIUM_TEST_CHANNEL: '-100333',
};

function matches(value: unknown, filter: unknown): boolean {
  if (!(filter instanceof FindOperator)) return value === filter;
  switch (filter.type) {
    case 'in':
      return filter.value.includes(value);
    case 'like':
      return String(value).startsWith(filter.value.slice(0, -1));
    case 'not':
      return !matches(value, filter.child ?? filter.value);
    default:
      throw new Error('Unsupported fixture filter ' + filter.type);
  }
}

// Snapshot reads ensure a failed save cannot mutate persisted state by reference.
function table<T extends { id: string }>(prefix: string) {
  const rows = new Map<string, T>();
  type Where = Partial<Record<keyof T, unknown>>;
  const find = ({ where }: { where: Where | Where[] }) =>
    [...rows.values()]
      .filter((row) =>
        (Array.isArray(where) ? where : [where]).some((part) =>
          Object.entries(part).every(([key, filter]) =>
            matches(row[key as keyof T], filter),
          ),
        ),
      )
      .map((row) => structuredClone(row));
  return {
    rows,
    find,
    findOne: (q: { where: Where }) => find(q)[0] ?? null,
    create: (data: Partial<T>) => ({
      id: prefix === 'job' ? randomUUID() : prefix + (rows.size + 1),
      ...data,
    }),
    save: (row: T) => {
      rows.set(row.id, structuredClone(row));
      return row;
    },
  };
}

function fixture() {
  const jobs = table<AutomationJob>('job');
  const subs = table<SubtitleSubmission>('sub');
  const anime = { id: 'series', title: 'Series' };
  const render = jest.fn().mockResolvedValue({
    preview: 'Series 03',
    poster: { media_id: randomUUID() },
  });
  const events = jest.fn();
  // Model transaction boundaries and SKIP LOCKED across snapshot reads.
  const locked = new Set<string>();
  let tail = Promise.resolve();
  const jobManager = {
    async transaction(run: (manager: unknown) => Promise<unknown>) {
      const held: string[] = [];
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      const repo = {
        find(opts: {
          where: Record<string, any>[];
          take: number;
          lock: unknown;
        }) {
          expect(opts.lock).toEqual({
            mode: 'pessimistic_write',
            onLocked: 'skip_locked',
          });
          const { worker, staleBefore } =
            opts.where[0].claimedAt.objectLiteralParameters;
          const rows = jobs
            .find({ where: opts.where.map(({ claimedAt, ...rest }) => rest) })
            .filter(
              (j) =>
                !locked.has(j.id) &&
                (!j.claimedAt ||
                  j.claimedAt < staleBefore ||
                  !j.claimedBy ||
                  j.claimedBy === worker),
            )
            .slice(0, opts.take);
          for (const row of rows) {
            locked.add(row.id);
            held.push(row.id);
          }
          return rows;
        },
        save: (rows: AutomationJob[]) => rows.map(jobs.save),
      };
      try {
        return await run({ getRepository: () => repo, previous });
      } finally {
        held.forEach((id) => locked.delete(id));
        release();
      }
    },
  };
  // Only model replay of the exact submission here, not SQL pairing of ASS/ZIP.
  const paired = () => {
    let submission: string | undefined;
    let excluded = '';
    const query = {
      innerJoin: () => query,
      where: () => query,
      orderBy: () => query,
      andWhere(sql: string, args?: { id?: string }) {
        if (args?.id) submission = args.id;
        if (sql.includes('NOT IN')) excluded = sql;
        return query;
      },
      getOne: () =>
        [...jobs.rows.values()].find(
          (j) =>
            j.subtitleSubmissionId === submission &&
            !excluded.includes("'" + j.state + "'"),
        ),
    };
    return query;
  };
  const api: AutomationService = Object.assign(
    Object.create(AutomationService.prototype),
    {
      serializeIntake: (fn: (service: AutomationService) => unknown) => fn(api),
      resolveAnimeByTitle: async (title: string, ep: number) =>
        title === anime.title && ep === 3 ? { anime } : { anime: null },
      checkEligibility: async () => ({ ok: true, mode: 'active' }),
      touchConfigJob: jest.fn(),
      animeRepo: { findOne: () => anime },
      profileRepo: { findOne: () => null },
      subRepo: subs,
      scoped: ({ previous }: { previous: Promise<void> }) =>
        Object.assign(Object.create(api), {
          jobRepo: {
            ...jobs,
            findOne: async (q: Parameters<typeof jobs.findOne>[0]) => {
              await previous;
              return jobs.findOne(q);
            },
          },
        }),
      jobRepo: { ...jobs, manager: jobManager, createQueryBuilder: paired },
      eventRepo: { create: (e: unknown) => e, save: events },
      channelDrafts: { createFromEpisode: render },
      logger: { warn: jest.fn() },
    },
  );
  const bot = new AutomationBotController(api);
  const reviewQuery = {
    where: () => reviewQuery,
    andWhere: () => reviewQuery,
    orderBy: () => reviewQuery,
    setLock: () => reviewQuery,
    setOnLocked: () => reviewQuery,
    getOne: () =>
      jobs
        .find({ where: { state: 'DRAFT_QUEUED' } })
        .find(
          (j) =>
            !j.idempotencyKey.startsWith('test:') &&
            !(j.progress?.publication as { lease?: number })?.lease,
        ),
  };
  const manager = {
    createQueryBuilder: () => reviewQuery,
    findOne: (_: unknown, q: Parameters<typeof jobs.findOne>[0]) =>
      jobs.findOne(q),
    create: (_: unknown, e: unknown) => e,
    save: (row: AutomationJob) => (row.id ? jobs.save(row) : events(row)),
  };
  const notify = jest.fn();
  const review = Object.assign(
    Object.create(ProductionReviewService.prototype),
    {
      db: { transaction: (fn: (m: typeof manager) => unknown) => fn(manager) },
      config: { get: (key: keyof typeof settings) => settings[key] },
      notify: { notifyEpisodeRelease: notify },
    },
  ) as ProductionReviewService;
  const claim = (test = false, worker = 'local') =>
    bot.claim(worker, undefined, '3', String(test));
  const upload = jest.fn(() => ({
    archive_file_key: 'fixture',
    download_link: link,
  }));
  async function archive(id: string, test = false) {
    const steps: AutomationJobState[] = [
      'SEARCHING',
      'DOWNLOAD_QUEUED',
      'DOWNLOADING',
      'DOWNLOADED',
      'MUXING',
      'VALIDATING',
      'READY_FOR_ARCHIVE',
      'ARCHIVING',
    ];
    for (const state of steps)
      await bot.progress(id, { state, test_mode: test });
    const receipt = upload();
    return () =>
      bot.progress(id, {
        state: 'LINKED',
        ...receipt,
        test_mode: test,
        create_draft: !test,
      });
  }
  return {
    api,
    bot,
    review,
    claim,
    archive,
    jobs,
    subs,
    render,
    upload,
    events,
    notify,
  };
}

it('replays a lost intake response and delivers exactly one private preview', async () => {
  const f = fixture();
  await f.bot.ingestSubtitle(post);
  const [job] = (await f.claim()).items;
  expect(job.subtitle).toMatchObject({
    telegram_file_id: post.telegram_file_id,
    original_file_name: post.original_file_name,
  });
  await expect(f.bot.ingestSubtitle(post)).resolves.toMatchObject({
    duplicate: true,
    job: { id: job.id, claimed_by: 'local' },
  });
  expect(f.subs.rows.size).toBe(1);
  expect(f.jobs.rows.size).toBe(1);
  const linked = await f.archive(job.id);
  await expect(linked()).resolves.toMatchObject({
    job: { state: 'DRAFT_QUEUED', draft_id: null },
  });
  // Simulate a lost LINKED acknowledgement, then replay the same worker request.
  await expect(linked()).rejects.toThrow('Publication is server managed');
  const { item } = await f.review.claim('reviewer');
  expect(item).toMatchObject({
    phase: 'preview',
    job_id: job.id,
    test_mode: false,
    caption: 'Series 03',
    test_channel: '-100333',
  });
  const receipt = {
    worker: 'reviewer',
    review_id: item!.review_id,
    phase: 'preview',
    channel_id: item!.test_channel,
    message_id: 42,
    photo_id: '123',
  };
  await expect(
    f.review.delivered(job.id, { ...receipt, channel_id: item!.channel_id }),
  ).rejects.toThrow();
  await f.review.delivered(job.id, receipt);
  await expect(f.review.delivered(job.id, receipt)).rejects.toThrow(
    'Stale receipt',
  );
  expect(f.jobs.rows.get(job.id)).toMatchObject({
    state: 'AWAITING_APPROVAL',
    progress: {
      publication: { phase: 'ready', previewId: 42, testChannel: '-100333' },
    },
  });
  expect(f.upload).toHaveBeenCalledTimes(1);
  expect(f.render).toHaveBeenCalledTimes(1);
  expect(f.notify).not.toHaveBeenCalled();
});

it('isolates same-episode test intake, claims, progress, preview and publication', async () => {
  const f = fixture();
  await f.bot.ingestTest(post);
  await expect(f.bot.ingestTest(post)).rejects.toThrow('Duplicate test');
  await expect(f.bot.ingestSubtitle(post)).rejects.toThrow('Duplicate test');
  await f.bot.ingestSubtitle({
    ...post,
    telegram_message_id: 18,
    telegram_file_id: 'file-18',
  });
  const real = (await f.claim()).items;
  const test = (await f.claim(true)).items;
  expect(real).toMatchObject([
    { test_mode: false, subtitle: { telegram_file_id: 'file-18' } },
  ]);
  expect(test).toMatchObject([
    { test_mode: true, subtitle: { telegram_file_id: 'file-17' } },
  ]);
  const id = test[0].id;
  await expect(
    f.bot.progress(id, { state: 'SEARCHING', test_mode: false }),
  ).rejects.toThrow('mode mismatch');
  await expect(
    f.bot.progress(real[0].id, { state: 'SEARCHING', test_mode: true }),
  ).rejects.toThrow('mode mismatch');
  const linked = await f.archive(id, true);
  await expect(linked()).resolves.toMatchObject({
    job: {
      state: 'TEST_COMPLETED',
      draft_id: null,
      progress: { test_preview: 'Series 03' },
    },
  });
  await expect(f.api.requestPublish(id)).rejects.toThrow(
    'Test jobs cannot publish',
  );
  expect(f.jobs.rows.get(id)?.progress).not.toHaveProperty('publication');
  expect(f.jobs.rows.get(id)?.progress).not.toHaveProperty('tg_live');
  expect(f.jobs.rows.get(real[0].id)?.state).toBe('ELIGIBLE');
  expect(f.render).toHaveBeenCalledWith('series', 3, { testLink: link });
});

it.each([true, false])(
  'retries a renderer outage using the persisted link (test=%s)',
  async (test) => {
    const f = fixture();
    if (test) await f.bot.ingestTest(post);
    else await f.bot.ingestSubtitle(post);
    const [job] = (await f.claim(test)).items;
    const linked = await f.archive(job.id, test);
    f.render.mockRejectedValueOnce(new Error('renderer offline'));
    await expect(linked()).resolves.toMatchObject({
      job: {
        state: 'NEEDS_REVIEW',
        error_code: 'draft_failed',
        download_link: link,
      },
    });
    if (!test) {
      await expect(f.bot.ingestSubtitle(post)).resolves.toMatchObject({
        duplicate: true,
        job: { id: job.id, state: 'NEEDS_REVIEW', download_link: link },
      });
    }
    await expect(f.api.retryJob(job.id)).resolves.toMatchObject({
      state: test ? 'TEST_COMPLETED' : 'DRAFT_QUEUED',
      error_code: null,
      download_link: link,
    });
    expect(f.render.mock.calls).toEqual(
      Array(2).fill(['series', 3, { testLink: link }]),
    );
    expect(f.upload).toHaveBeenCalledTimes(1);
    expect((await f.claim(test)).items).toHaveLength(0);
  },
);

describe('concurrent claim and recovery', () => {
  it('keeps a single owner until lease expiry', async () => {
    const f = fixture();
    await f.bot.ingestSubtitle(post);
    const [a, b] = await Promise.all([
      f.claim(false, 'first'),
      f.claim(false, 'second'),
    ]);
    expect(a.items).toHaveLength(1);
    expect(b.items).toHaveLength(0);
    expect(a.items[0].claimed_by).toBe('first');
    expect((await f.claim(false, 'second')).items).toHaveLength(0);
    expect((await f.claim(false, 'first')).items).toHaveLength(1);
    f.jobs.rows.get(a.items[0].id)!.claimedAt = new Date(0);
    expect((await f.claim(false, 'second')).items[0].claimed_by).toBe('second');
  });

  it.each([false, true])(
    'recovers interrupted LINKED exactly once (test=%s)',
    async (test) => {
      const f = fixture();
      if (test) await f.bot.ingestTest(post);
      else await f.bot.ingestSubtitle(post);
      const [job] = (await f.claim(test)).items;
      const linked = await f.archive(job.id, test);
      f.events.mockRejectedValueOnce(new Error('event store offline'));
      await expect(linked()).rejects.toThrow('event store offline');
      expect(f.jobs.rows.get(job.id)).toMatchObject({
        state: 'LINKED',
        downloadLink: link,
      });
      expect(f.render).not.toHaveBeenCalled();
      expect((await f.claim(test)).items).toHaveLength(0);
      await expect(
        f.bot.progress(job.id, {
          state: 'LINKED',
          test_mode: test,
          download_link: link + '-changed',
        }),
      ).rejects.toThrow('Archive receipt mismatch');
      const results = await Promise.all([
        f.api.retryJob(job.id),
        f.api.retryJob(job.id),
        linked().then((result) => result.job),
      ]);
      expect(results.map((j) => j.state)).toEqual(
        Array(3).fill(test ? 'TEST_COMPLETED' : 'DRAFT_QUEUED'),
      );
      const { item } = await f.review.claim('reviewer');
      if (test) {
        expect(item).toBeNull();
      } else {
        // Simulate premiumPublish's preview checks without a Telegram client.
        const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
        expect(item).toMatchObject({
          job_id: job.id,
          phase: 'preview',
          worker: 'reviewer',
          test_mode: false,
          channel_id: settings.PREMIUM_PUBLISH_CHANNEL,
          test_channel: settings.PREMIUM_TEST_CHANNEL,
          caption: 'Series 03',
        });
        for (const id of [
          item!.job_id,
          item!.review_id,
          item!.poster?.media_id,
        ])
          expect(id).toMatch(uuid);
        await f.review.delivered(job.id, {
          worker: 'reviewer',
          phase: 'preview',
          review_id: item!.review_id,
          channel_id: item!.test_channel,
          message_id: 42,
          photo_id: '123',
        });
        expect(f.jobs.rows.get(job.id)?.state).toBe('AWAITING_APPROVAL');
        expect((await f.review.claim('reviewer')).item).toBeNull();
      }
      expect(f.upload).toHaveBeenCalledTimes(1);
      expect(f.render).toHaveBeenCalledTimes(1);
    },
  );
});

it('keeps a cancelled test out of both queues after a mode change', async () => {
  const f = fixture();
  await f.bot.ingestTest(post);
  const [job] = (await f.claim(true)).items;
  await f.api.cancelJob(job.id);
  await expect(f.bot.ingestTest(post)).rejects.toThrow('Duplicate test');
  await expect(f.bot.ingestSubtitle(post)).rejects.toThrow('Duplicate test');
  expect(f.jobs.rows.get(job.id)?.state).toBe('CANCELLED');
  expect((await f.claim(true)).items).toHaveLength(0);
  expect((await f.claim(false)).items).toHaveLength(0);
});

it('keeps a cancelled job out of the queue on redelivery', async () => {
  const f = fixture();
  await f.bot.ingestSubtitle(post);
  const [job] = (await f.claim()).items;
  await f.api.cancelJob(job.id);
  expect(f.jobs.rows.get(job.id)?.state).toBe('CANCELLED');
  await expect(f.bot.ingestSubtitle(post)).resolves.toMatchObject({
    duplicate: true,
    job: { id: job.id, state: 'CANCELLED' },
  });
  expect((await f.claim()).items).toHaveLength(0);
  expect(f.jobs.rows.size).toBe(1);
});
