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
    case 'isNull':
      return value == null;
    case 'raw':
      if (filter.getSql?.('progress').includes('publication'))
        return !(value as AutomationJob['progress'])?.publication;
      throw new Error('Unsupported raw filter');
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
    create: (data: Partial<T>) => ({ id: prefix + (rows.size + 1), ...data }),
    save: (row: T) => {
      rows.set(row.id, structuredClone(row));
      return row;
    },
  };
}

function fixture() {
  const jobs = table<AutomationJob>('job');
  // Model transaction-scoped row locks. The PostgreSQL test exercises the
  // real lease predicate, expiry, LIMIT and lock contention.
  const locked = new Set<string>();
  const jobManager = {
    async transaction(run: (manager: object) => Promise<unknown>) {
      const held: string[] = [];
      const repo = {
        findOne(opts: Parameters<typeof jobs.findOne>[0]) {
          const row = jobs.find(opts).find((j) => !locked.has(j.id));
          if (!row) return null;
          locked.add(row.id);
          held.push(row.id);
          return row;
        },
        findOneBy: (where: { id: string }) => jobs.findOne({ where }),
        find(opts: {
          where: Record<string, unknown>[];
          lock: object;
          take: number;
        }) {
          expect(opts.lock).toEqual({
            mode: 'pessimistic_write',
            onLocked: 'skip_locked',
          });
          const where = opts.where.map(({ state, idempotencyKey }) => ({
            state,
            idempotencyKey,
          }));
          const rows = jobs
            .find({ where })
            .filter((j) => !locked.has(j.id))
            .slice(0, opts.take);
          for (const row of rows) {
            locked.add(row.id);
            held.push(row.id);
          }
          return rows;
        },
        update(where: { id: string }, patch: Partial<AutomationJob>) {
          for (const row of jobs.find({ where })) {
            expect(held).toContain(row.id);
            jobs.save({ ...row, ...patch });
          }
        },
      };
      try {
        return await run({ getRepository: () => repo });
      } finally {
        held.forEach((id) => locked.delete(id));
      }
    },
  };
  const subs = table<SubtitleSubmission>('sub');
  const anime = { id: 'series', title: 'Series' };
  const render = jest.fn().mockResolvedValue({
    preview: 'Series 03',
    poster: { media_id: 'poster' },
  });
  const events = jest.fn();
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
      scoped: (): AutomationService => api,
      jobRepo: {
        ...jobs,
        manager: jobManager,
        createQueryBuilder: paired,
        update(
          where: { id: string; state: string },
          patch: Partial<AutomationJob>,
        ) {
          const job = jobs.findOne({ where });
          if (!job) return { affected: 0 };
          jobs.save({ ...job, ...patch });
          return { affected: 1 };
        },
      },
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
    bot.claim(worker, undefined, '3', String(test), '1');
  const upload = jest.fn(() => ({
    archive_file_key: 'fixture',
    download_link: link,
  }));
  async function archive(id: string, test = false) {
    const lease = { worker_id: 'local', claim_id: jobs.rows.get(id)!.claimId! };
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
      await bot.progress(id, { ...lease, state, test_mode: test });
    const receipt = upload();
    return () =>
      bot.progress(id, {
        ...lease,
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
  await expect(linked()).rejects.toThrow('Worker lease lost');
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

it('returns a contested job to exactly one worker', async () => {
  const f = fixture();
  await f.bot.ingestSubtitle(post);
  const [a, b] = await Promise.all([
    f.claim(false, 'first'),
    f.claim(false, 'second'),
  ]);
  const items = [...a.items, ...b.items];
  expect(items).toHaveLength(1);
  const owner = a.items.length ? 'first' : 'second';
  expect(items[0].claimed_by).toBe(owner);
  expect(f.jobs.rows.get(items[0].id)?.claimedBy).toBe(owner);
});

describe('worker lease contract', () => {
  it('requires the current owner, generation and mode for both routes', async () => {
    const f = fixture();
    await f.bot.ingestSubtitle(post);
    expect(() => f.bot.claim('old')).toThrow('Lease-aware worker required');
    const [job] = (await f.claim()).items;
    const current = {
      worker_id: 'local',
      claim_id: job.claim_id!,
      test_mode: false,
    };
    const before = structuredClone(f.jobs.rows.get(job.id));
    const events = f.events.mock.calls.length;
    for (const bad of [
      {},
      { ...current, worker_id: 'other' },
      { ...current, claim_id: 'old' },
      { ...current, test_mode: true },
    ]) {
      await expect(
        f.bot.heartbeat(job.id, { ...bad, release: true }),
      ).rejects.toThrow();
      await expect(
        f.bot.progress(job.id, { ...bad, state: 'FAILED' }),
      ).rejects.toThrow();
    }
    expect(f.jobs.rows.get(job.id)).toEqual(before);
    expect(f.events).toHaveBeenCalledTimes(events);
    await f.bot.heartbeat(job.id, current);
    const result = await f.bot.progress(job.id, {
      ...current,
      state: 'SEARCHING',
    });
    expect(result.job.state).toBe('SEARCHING');
    expect(result.job).not.toHaveProperty('claim_id');
    await f.bot.heartbeat(job.id, { ...current, release: true });
    await expect(f.bot.progress(job.id, current)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('prevents a delayed upload receipt after cancellation and manual retry', async () => {
    const f = fixture();
    await f.bot.ingestTest(post);
    const [job] = (await f.claim(true)).items;
    const linked = await f.archive(job.id, true);
    await f.api.cancelJob(job.id);
    await f.api.retryJob(job.id);
    const [next] = (await f.claim(true)).items;
    expect(next.claim_id).not.toBe(job.claim_id);
    await expect(linked()).rejects.toMatchObject({ status: 409 });
    expect(f.jobs.rows.get(job.id)?.state).toBe('ELIGIBLE');
    expect(f.render).not.toHaveBeenCalled();
    expect(f.upload).toHaveBeenCalledTimes(1);
  });
});

describe('durable archive receipts', () => {
  it.each([false, true])(
    'recovers once on concurrent polls without re-upload (test=%s)',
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
      await f.claim(!test);
      expect(f.render).not.toHaveBeenCalled();
      const results = await Promise.all([
        f.claim(test, 'first'),
        f.claim(test, 'second'),
      ]);
      expect(results.flatMap((r) => r.items)).toEqual([]);
      expect((await f.claim(test)).items).toEqual([]);
      const saved = f.jobs.rows.get(job.id)!;
      expect(saved).toMatchObject({
        state: test ? 'TEST_COMPLETED' : 'DRAFT_QUEUED',
        downloadLink: link,
        archiveFileKey: 'fixture',
        draftId: null,
      });
      if (test) {
        expect(saved.progress.test_preview).toBe('Series 03');
        expect(saved.progress.publication).toBeUndefined();
      } else {
        expect(saved.progress.publication).toMatchObject({ phase: 'preview' });
      }
      expect(f.render).toHaveBeenCalledWith('series', 3, { testLink: link });
      expect(f.upload).toHaveBeenCalledTimes(1);
      expect(f.render).toHaveBeenCalledTimes(1);
      expect(f.notify).not.toHaveBeenCalled();
    },
  );

  it('rejects a conflicting receipt and allows manual recovery from the stored link', async () => {
    const f = fixture();
    await f.bot.ingestSubtitle(post);
    const [job] = (await f.claim()).items;
    const linked = await f.archive(job.id);
    f.events.mockRejectedValueOnce(new Error('offline'));
    await expect(linked()).rejects.toThrow('offline');
    await expect(
      f.bot.progress(job.id, { state: 'LINKED', download_link: 'different' }),
    ).rejects.toThrow('Worker lease lost');
    await expect(f.api.retryJob(job.id)).resolves.toMatchObject({
      state: 'DRAFT_QUEUED',
      download_link: link,
    });
    expect(f.upload).toHaveBeenCalledTimes(1);
  });

  it('quarantines a mismatched archive key instead of restarting processing', async () => {
    const f = fixture();
    await f.bot.ingestSubtitle(post);
    const [job] = (await f.claim()).items;
    await f.archive(job.id);
    await f.bot.progress(job.id, {
      worker_id: 'local',
      claim_id: job.claim_id!,
      state: 'LINKED',
      download_link: link,
      archive_file_key: 'wrong',
    });
    expect(f.jobs.rows.get(job.id)).toMatchObject({
      state: 'NEEDS_REVIEW',
      errorCode: 'archive_receipt_invalid',
    });
    await expect(f.api.retryJob(job.id)).rejects.toThrow(
      'Verify archive receipt',
    );
    expect(f.render).not.toHaveBeenCalled();
    expect(f.upload).toHaveBeenCalledTimes(1);
  });
});

describe('subtitle redelivery', () => {
  it('acknowledges the same durable test delivery after a lost response only', async () => {
    const f = fixture();
    const body = {
      ...post,
      extracted_meta: {
        file_unique_id: 'stable',
        intake_id: '8fa24abb-63b2-4c33-9dcc-4539d94dae00',
      },
    };
    const result = await f.bot.ingestTest(body);
    await expect(f.bot.ingestTest(body)).resolves.toMatchObject({
      ok: true,
      duplicate: true,
      job: null,
      submission: { id: result.submission.id, test_mode: true },
    });
    await expect(
      f.bot.ingestTest({ ...body, telegram_file_id: 'other' }),
    ).rejects.toThrow('Duplicate test');
    await expect(
      f.bot.ingestTest({
        ...body,
        extracted_meta: { intake_id: '8fa24abb-63b2-4c33-9dcc-4539d94dae01' },
      }),
    ).rejects.toThrow('Duplicate test');
    await expect(f.bot.ingestSubtitle(body)).rejects.toThrow('Duplicate test');
    expect(f.jobs.rows.size).toBe(1);
    expect(f.events).toHaveBeenCalledTimes(1);
  });
  it.each(['CANCELLED', 'FAILED'] as const)(
    'preserves %s until an explicit retry',
    async (state) => {
      const f = fixture();
      await f.bot.ingestSubtitle(post);
      const [job] = (await f.claim()).items;
      if (state === 'CANCELLED') await f.api.cancelJob(job.id);
      else
        await f.bot.progress(job.id, {
          worker_id: 'local',
          claim_id: job.claim_id!,
          state,
          error_code: 'fixture_failure',
          error_message: 'original error',
        });
      const saved = structuredClone(f.jobs.rows.get(job.id));
      const eventCount = f.events.mock.calls.length;
      for (const result of await Promise.all([
        f.bot.ingestSubtitle(post),
        f.bot.ingestSubtitle(post),
      ])) {
        expect(result).toMatchObject({
          duplicate: true,
          job: { id: job.id, state },
        });
        expect(result).not.toHaveProperty('restarted');
      }
      expect(f.jobs.rows.size).toBe(1);
      expect(f.subs.rows.size).toBe(1);
      expect(f.jobs.rows.get(job.id)).toEqual(saved);
      expect(f.events).toHaveBeenCalledTimes(eventCount);
      expect((await f.claim()).items).toHaveLength(0);
      await expect(f.api.retryJob(job.id)).resolves.toMatchObject({
        id: job.id,
        state: 'ELIGIBLE',
      });
      expect((await f.claim()).items).toMatchObject([{ id: job.id }]);
    },
  );

  it('does not reassign an unrelated job when the original job is absent', async () => {
    const f = fixture();
    await f.bot.ingestSubtitle(post);
    const [job] = (await f.claim()).items;
    const other = {
      ...f.jobs.rows.get(job.id)!,
      subtitleSubmissionId: 'different',
      state: 'FAILED' as const,
    };
    f.jobs.save(other);
    await expect(f.bot.ingestSubtitle(post)).resolves.toMatchObject({
      duplicate: true,
      job: null,
    });
    expect([...f.jobs.rows.values()]).toEqual([other]);
  });
});
