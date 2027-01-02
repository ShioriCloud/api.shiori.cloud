import { currentScope } from './season-policy';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PortalAuthGuard } from '../portal-auth/portal-auth.guard';
import { ProductionReviewController } from './production-review.controller';
import { DataSource, FindOperator, Table } from 'typeorm';
import {
  Anime,
  AnimeAutomationConfig,
  AnimeSourceProfile,
  AutomationJob,
  AutomationJobEvent,
  SubtitleSubmission,
} from '../../entities';
import { AutomationAdminController } from './automation-admin.controller';
import { setTimeout as pause } from 'node:timers/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tap } from 'rxjs';
import type { AutomationJobState } from '../../entities/automation-job.entity';
import { AutomationBotController } from './automation-bot.controller';
import { AutomationService } from './automation.service';
import { ProductionReviewService } from './production-review.service';

// Wire shapes from tel-bot/subtitleIntakeService and softsub-worker/jobRunner.
// In-memory services. Only the opt-in tel-bot test opens a loopback listener.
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
    poster: { media_id: randomUUID() },
  });
  const events = jest.fn();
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
  async function archive(
    id: string,
    test = false,
    progress: AutomationBotController['progress'] = bot.progress.bind(bot),
  ) {
    const lease = { worker_id: 'local', claim_id: jobs.rows.get(id)?.claimId ?? undefined };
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
      await progress(id, { ...lease, state, test_mode: test });
    const receipt = upload();
    return () =>
      progress(id, {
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

// Opt in with SHIORI_TEL_BOT_ROOT pointing at the local tel-bot checkout.
// No application bootstrap, dotenv, Telegram client, worker, or scheduler.
(process.env.SHIORI_TEL_BOT_ROOT ? it : it.skip)(
  'accepts tel-bot channel posts over loopback HTTP through private preview delivery',
  () => exerciseHttp(),
  20000,
);

(process.env.SHIORI_HTTP_PG_TEST === '1' ? it : it.skip)(
  'recovers disconnected LINKED over HTTP with concurrent PostgreSQL retries',
  async () => {
    if (!process.env.SHIORI_TEL_BOT_ROOT)
      throw new Error('Set SHIORI_TEL_BOT_ROOT');
    const { withIsolatedPostgres } =
      await import('../../../scripts/test-automation-pg');
    await withIsolatedPostgres(exerciseHttp, 4);
  },
  60000,
);

// A fresh Node process for every phase. Only the receipt module is loaded.
// The temporary API credential crosses stdin, never the command line or journal.
async function receiptProcess(cfg: object, job: object, body?: object) {
  const script = `
    const {submitLinked,recoverLinked}=require('./src/linkedRecovery');
    const {cfg,job,body}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    if(body)cfg.jobLease=require('./src/automationApi').openJobLease(cfg,job);
    const send=global.fetch;
    global.fetch=async (url,options)=>{
      if(url.origin!==cfg.apiBaseUrl || url.hostname!=='127.0.0.1') process.exit(2);
      try { return await send(url,{...options,redirect:'error'}); }
      catch(err) {
        if(body && err.cause?.code==='UND_ERR_SOCKET') process.exit(71);
        throw err;
      }
    };
    (async()=>{
      if(body) await submitLinked(cfg,job,body);
      else console.log((await recoverLinked(cfg)).size);
    })().catch(()=>process.exit(3));
  `;
  const child = spawn(process.execPath, ['-e', script], {
    cwd: resolve(process.env.SHIORI_WORKER_ROOT!),
    windowsHide: true,
    timeout: 12000,
    env: { SystemRoot: process.env.SystemRoot },
  });
  let output = '';
  child.stdout.on('data', (data) => {
    output += data;
  });
  const done = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  child.stdin.end(JSON.stringify({ cfg, job, body }));
  expect(await done).toBe(body ? 71 : 0);
  return output.trim();
}

async function exerciseHttp(db?: DataSource) {
  let queue: {drain():Promise<void>;close():Promise<void>} | undefined;
  const root = resolve(process.env.SHIORI_TEL_BOT_ROOT!);
  const configPath = require.resolve(resolve(root, 'config.js'));
  const statusPath = require.resolve(
    resolve(root, 'src/services/automationStatusService.js'),
  );
  const f = fixture();
  const auth = randomUUID();
  const secret = randomUUID();
  const config = {
    get: (name: string) =>
      (
        ({
          ...settings,
          'bot.apiToken': auth,
          SHIORI_WORKER_REVIEW_SECRET: secret,
        }) as Record<string, string>
      )[name],
  };
  Object.assign(f.review, { config });
  const portal = randomUUID();
  let api = f.api;
  if (db) {
    const runner = db.createQueryRunner();
    try {
      for (const entity of [
        Anime,
        AnimeAutomationConfig,
        AnimeSourceProfile,
        SubtitleSubmission,
        AutomationJob,
        AutomationJobEvent,
      ]) {
        await runner.createTable(
          Table.create(db.getMetadata(entity), db.driver),
          false,
          false,
          false,
        );
      }
    } finally {
      await runner.release();
    }
    const [year, season] = currentScope().split('-');
    const anime = await db.getRepository(Anime).save({ title: 'Series', year: +year, season, airingStatus: 'RELEASING' });
    await db.getRepository(AnimeSourceProfile).save({ animeId: anime.id, canonicalTitle: 'Series', extra: { automation_scope: currentScope() } });
    await db
      .getRepository(AnimeAutomationConfig)
      .save({ animeId: anime.id, status: 'active' });
    api = new AutomationService(
      db.getRepository(Anime),
      db.getRepository(AnimeAutomationConfig),
      db.getRepository(AnimeSourceProfile),
      db.getRepository(AutomationJob),
      db.getRepository(AutomationJobEvent),
      db.getRepository(SubtitleSubmission),
      { createFromEpisode: f.render } as unknown as ConstructorParameters<
        typeof AutomationService
      >[6],
      config as unknown as ConfigService,
    );
    Object.assign(f.review, { db });
  }
  const state = async (id: string) =>
    db
      ? (await db.getRepository(AutomationJob).findOneByOrFail({ id })).state
      : f.jobs.rows.get(id)?.state;
  const moduleRef = await Test.createTestingModule({
    controllers: [
      AutomationBotController,
      ProductionReviewController,
      AutomationAdminController,
    ],
    providers: [
      { provide: AutomationService, useValue: api },
      { provide: ProductionReviewService, useValue: f.review },
      { provide: ConfigService, useValue: config },
    ],
  })
    .overrideGuard(PortalAuthGuard)
    .useValue({
      canActivate: (context: import('@nestjs/common').ExecutionContext) =>
        context.switchToHttp().getRequest().headers['x-portal-token'] ===
        portal,
    })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1');
  let disconnect: (() => void) | undefined;
  let dropAck = false;
  let committedState: string | undefined;
  if (db)
    app.useGlobalInterceptors({
      intercept(context, next) {
        const http = context.switchToHttp();
        return next.handle().pipe(
          tap((result) => {
            if (dropAck && http.getRequest().body?.state === 'LINKED') {
              dropAck = false;
              committedState = result.job.state;
              http.getResponse<ServerResponse>().destroy();
            }
          }),
        );
      },
    });
  if (db)
    app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
      if (req.url?.endsWith('/progress') || req.url?.endsWith('/recover-linked')) disconnect = () => res.destroy();
      next();
    });
  const env = process.env;
  const nativeFetch = global.fetch;
  const status = jest.fn();
  const sent = jest.fn();
  try {
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const base = origin + '/api/v1/bot/automation/';
    const admin = origin + '/api/v1/automation/jobs/';
    // Load only the HTTP adapter. Never start the worker or load its config.
    const adapter =
      db && process.env.SHIORI_WORKER_ROOT
        ? require(
            resolve(process.env.SHIORI_WORKER_ROOT, 'src/automationApi.js'),
          )
        : null;
    const responses: [string, number][] = [];
    global.fetch = async (input, init) => {
      const url = String(input);
      if (
        !(url.startsWith(base) || url.startsWith(admin)) ||
        new URL(url).origin !== origin
      )
        throw new Error('Only the local automation controller is allowed');
      const response = await nativeFetch(url, { ...init, redirect: 'error' });
      responses.push([url.slice(base.length), response.status]);
      return response;
    };
    process.env = {
      ...env,
      SHIORI_API_URL: origin,
      BOT_API_TOKEN: auth,
      AUTOMATION_TEST_MODE: 'false',
    };
    jest.doMock(configPath, () => ({
      SUBTITLE_CHANNEL_ID: post.telegram_chat_id,
    }));
    jest.doMock(statusPath, () => ({ syncJobLiveStatusFromDto: status }));
    let routeSubtitleChannel!: (ctx: object) => Promise<boolean>;
    const directory = await mkdtemp(resolve(tmpdir(),'shiori-intake-'));
    jest.isolateModules(() => {
      const intakeService = require(
        resolve(root, 'src/services/subtitleIntakeService.js'),
      );
      routeSubtitleChannel = intakeService.routeSubtitleChannel;
      queue = intakeService.installSubtitleIntake({telegram:{callApi: async()=>[],sendMessage: sent}},directory);
    });
    await queue!.drain();
    const intake = async (
      id: number,
      caption: string,
      fileName = 'Series - 03 [Shiori].ass',
      fileIdentity = id,
    ) => {
      await routeSubtitleChannel({
        chat: { id: Number(post.telegram_chat_id) },
        telegram: { sendMessage: sent },
        channelPost: {
          message_id: id,
          caption,
          document: {
            file_name: fileName,
            file_id: 'file-' + fileIdentity,
            file_unique_id: 'unique-' + fileIdentity,
            file_size: 128,
            mime_type: 'text/plain',
          },
        },
      });
      await queue!.drain();
    };
    expect((await fetch(base + 'jobs/claim')).status).toBe(401);
    await intake(17, '#test');
    expect(status).not.toHaveBeenCalled();
    await intake(18, '');
    await intake(18, '');
    expect(responses.slice(1)).toEqual([
      ['test-submissions', 201],
      ['subtitle-submissions', 201],
    ]);
    const subs = db
      ? await db.getRepository(SubtitleSubmission).find()
      : [...f.subs.rows.values()];
    expect(
      db ? await db.getRepository(AutomationJob).count() : f.jobs.rows.size,
    ).toBe(2);
    expect(subs.map((s) => s.extractedMeta?.file_unique_id).sort()).toEqual([
      'unique-17',
      'unique-18',
    ]);
    expect(status).toHaveBeenCalledTimes(1);
    const request = async (
      path: string,
      body?: object,
      code = body ? 201 : 200,
    ) => {
      const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'x-bot-token': auth,
          ...(path.startsWith('reviews/') ? { 'x-review-secret': secret } : {}),
          'content-type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(response.status).toBe(code);
      return response.json();
    };
    for (const test of [true, false]) {
      const { items } = await request(
        'jobs/claim?lease_version=1&workerId=local&test_mode=' + test,
      );
      expect(items).toMatchObject([
        {
          test_mode: test,
          episode_number: 3,
          subtitle: { telegram_file_id: test ? 'file-17' : 'file-18' },
        },
      ]);
      const id = items[0].id;
      const restartCfg = adapter
        ? {
            apiBaseUrl: origin,
            botApiToken: auth,
            workerId: 'local',
            testMode: test,
            apiRetryBaseMs: 1,
            paths: {
              state: await mkdtemp(resolve(tmpdir(), 'shiori-receipt-')),
            },
          }
        : null;
      let interrupt = Boolean(restartCfg);
      let progressStatus = 201;
      let useAdapter = false;
      const linked = await f.archive(id, test, (job: string, raw: object) => {
        const body = {...raw, worker_id: 'local', claim_id: items[0].claim_id};
        return interrupt && 'state' in body && body.state === 'LINKED'
          ? receiptProcess(restartCfg!, items[0], body)
          : useAdapter
            ? adapter.progressJobWithRetry(
                {
                  apiBaseUrl: origin,
                  botApiToken: auth,
                  testMode: test,
                  apiRetryBaseMs: 1,
                },
                job,
                body,
              )
            : request('jobs/' + job + '/progress', body, progressStatus);
      });
      const expected = test ? 'TEST_COMPLETED' : 'DRAFT_QUEUED';
      if (!db) expect((await linked()).job.state).toBe(expected);
      else {
        // Simulate process interruption after persistence but before rendering.
        const before = f.render.mock.calls.length;
        const boundary = AutomationService.prototype as unknown as {
          queueLinkedDraft: () => Promise<never>;
        };
        const fault = jest
          .spyOn(boundary, 'queueLinkedDraft')
          .mockImplementationOnce(async () => {
            disconnect!();
            throw new Error('Injected interruption after LINKED');
          });
        try {
          if (restartCfg) await linked();
          else await expect(linked()).rejects.toThrow(/fetch failed/i);
        } finally {
          interrupt = false;
          fault.mockRestore();
        }
        expect(await state(id)).toBe('LINKED');
        const checkRecovery = async (persisted: string) => {
          expect((await request('jobs/' + id)).job).toMatchObject({
            id,
            state: persisted,
            download_link: link,
            test_mode: test,
          });
          if (persisted === 'LINKED') return;
          const poll = await request(
            'jobs/claim?lease_version=1&workerId=local&test_mode=' + test,
          );
          expect(poll.items).toHaveLength(0);
        };
        await checkRecovery('LINKED');
        expect(f.render).toHaveBeenCalledTimes(before);
        let blocked = false;
        f.render.mockImplementationOnce(async () => {
          // Third connection observes the losing request blocked on the winner.
          for (let attempt = 0; attempt < 100; attempt++) {
            const [row] = await db.query(`SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity waiting
                JOIN pg_stat_activity holder ON holder.pid = ANY(pg_blocking_pids(waiting.pid))
                WHERE waiting.datname=current_database() AND waiting.wait_event_type='Lock'
                AND waiting.query ILIKE '%AutomationJob%' AND holder.query ILIKE '%AutomationJob%'
              ) AS blocked`);
            if (row.blocked) {
              blocked = true;
              break;
            }
            await pause(10);
          }
          return { preview: 'Series 03', poster: { media_id: randomUUID() } };
        });
        const retry = async () => {
          const response = await fetch(admin + id + '/retry', {
            method: 'POST',
            headers: { 'x-portal-token': portal },
          });
          expect(response.status).toBe(201);
          return response.json();
        };
        // Lose the worker ACK after the transaction commits. The admin
        // response must still report the single persisted result.
        dropAck = true;
        committedState = undefined;
        useAdapter = Boolean(adapter);
        const [worker, manager] = await Promise.all([
          restartCfg
            ? receiptProcess(restartCfg, items[0])
            : expect(request('jobs/'+id+'/recover-linked', {
                ...f.upload(), state:'LINKED',test_mode:test,
              })).rejects.toThrow(/fetch failed/i),
          retry(),
        ]);
        if (restartCfg) {
          expect(worker).toBe('1');
          expect(await receiptProcess(restartCfg, items[0])).toBe('0');
          // A delayed progress write must be rejected even with the original lease.
          useAdapter = false;
        }
        expect(blocked).toBe(true);
        expect([committedState, manager.state]).toEqual([expected, expected]);
        await checkRecovery(expected);
        progressStatus = 409;
        expect(await linked()).toMatchObject({ message: 'Worker lease lost' });
        const saved = await db
          .getRepository(AutomationJob)
          .findOneByOrFail({ id });
        expect(saved).toMatchObject({
          state: expected,
          downloadLink: link,
          archiveFileKey: 'fixture',
        });
        expect(Boolean(saved.progress.publication)).toBe(!test);
        const events = db.getRepository(AutomationJobEvent);
        expect(await events.countBy({ jobId: id, toState: 'LINKED' })).toBe(1);
        expect(
          await events.countBy({
            jobId: id,
            fromState: 'LINKED',
            toState: expected,
          }),
        ).toBe(1);
        expect(f.render).toHaveBeenCalledTimes(before + 1);
      }
      const { item } = await request('reviews/claim', { worker: 'reviewer' });
      if (test) {
        expect(item).toBeNull();
        continue;
      }
      expect(item).toMatchObject({
        job_id: id,
        phase: 'preview',
        test_channel: settings.PREMIUM_TEST_CHANNEL,
      });
      const receipt = {
        worker: 'reviewer',
        review_id: item.review_id,
        phase: 'preview',
        channel_id: item.test_channel,
        message_id: 42,
        photo_id: '123',
      };
      const delivered = 'reviews/' + id + '/delivered';
      await request(
        delivered,
        { ...receipt, channel_id: settings.PREMIUM_PUBLISH_CHANNEL },
        409,
      );
      expect(await state(id)).toBe('DRAFT_QUEUED');
      await request(delivered, receipt);
      await request(delivered, receipt, 409);
      expect(await state(id)).toBe('AWAITING_APPROVAL');
      expect(
        (await request('reviews/claim', { worker: 'reviewer' })).item,
      ).toBeNull();
    }
    expect(f.render).toHaveBeenCalledTimes(2);
    expect(f.upload).toHaveBeenCalledTimes(2);
    if (db && adapter) {
      const { runSingleTest } = require(
        resolve(process.env.SHIORI_WORKER_ROOT!, 'src/singleTestJob.js'),
      );
      const add = async (
        title: string,
        episode: number,
        msg: number,
        extension: string,
      ) => {
        const [year, season] = currentScope().split('-');
    const anime = await db.getRepository(Anime).save({ title: title, year: +year, season, airingStatus: 'RELEASING' });
    await db.getRepository(AnimeSourceProfile).save({ animeId: anime.id, canonicalTitle: title, extra: { automation_scope: currentScope() } });
        await db
          .getRepository(AnimeAutomationConfig)
          .save({ animeId: anime.id, status: 'active' });
        await intake(
          msg,
          '#test',
          title +
            ' - ' +
            String(episode).padStart(2, '0') +
            ' [Shiori].' +
            extension,
        );
        return db
          .getRepository(AutomationJob)
          .findOneByOrFail({ animeId: anime.id });
      };
      // The non-target is first in queue, so a general claim with limit=1 is wrong.
      const other = await add(
        'The Detective Is Already Dead Season 2',
        13,
        19,
        'ass',
      );
      const title =
        'Disney Twisted-Wonderland: The Animation - Episode of Savanaclaw';
      // Recreate a deleted test job from fresh Telegram posts. Keep the old
      // matched ZIP/ASS rows, including the original Telegram file identities.
      const previous = await add(title, 2, 20, 'zip');
      const pair = (id: number, ext: 'ass' | 'zip') =>
        intake(id, '#test', title + ' - 02 [Shiori].' + ext, ext === 'zip' ? 20 : 21);
      await pair(21, 'ass');
      const jobs = db.getRepository(AutomationJob);
      const scope = { animeId: previous.animeId };
      expect(await jobs.countBy(scope)).toBe(1);
      const history = () =>
        db.query(
          `SELECT xmin::text AS version, * FROM subtitle_submissions
           WHERE anime_id=$1 AND telegram_message_id IN (20,21) ORDER BY id`,
          [previous.animeId],
        );
      const original = await history();
      expect(original).toHaveLength(2);
      await jobs.delete(previous.id);
      await pair(22, 'zip');
      await pair(23, 'ass');
      expect(await history()).toEqual(original);
      expect(await jobs.countBy(scope)).toBe(1);
      const disney = await jobs.findOneByOrFail(scope);
      expect(disney.id).not.toBe(previous.id);
      expect(disney.idempotencyKey).toBe('test:' + disney.subtitleSubmissionId);
      expect(
        await db.query(
          `SELECT match_note FROM subtitle_submissions
           WHERE anime_id=$1 AND telegram_message_id=23`,
          [previous.animeId],
        ),
      ).toEqual([{ match_note: 'paired:' + disney.id }]);
      const snapshot = () =>
        db.query(
          `SELECT j.xmin::text AS version,j.*,to_jsonb(s) AS sub,
        (SELECT jsonb_agg(e ORDER BY e.id) FROM automation_job_events e WHERE e.job_id=j.id) AS events
        FROM automation_jobs j JOIN subtitle_submissions s ON s.id=j.subtitle_submission_id WHERE j.id=$1`,
          [other.id],
        );
      const before = await snapshot();
      expect(before).toMatchObject([
        { state: 'ELIGIBLE', claimed_at: null, claimed_by: null },
      ]);
      const path = 'jobs/' + disney.id + '/claim-test';
      const args = {
        lease_version: '1', workerId: 'single',
        test_mode: true,
        anime_id: disney.animeId,
        episode_number: 2,
      };
      await request(path, { ...args, test_mode: false }, 400);
      await request('jobs/invalid/claim-test', args, 400);
      expect(
        (await request(path, { ...args, episode_number: 13 })).items,
      ).toEqual([]);
      expect(
        (await request('jobs/' + randomUUID() + '/claim-test', args)).items,
      ).toEqual([]);
      const cfg = {
        apiBaseUrl: origin,
        botApiToken: auth,
        testMode: true,
        workerId: 'single',
        paths: { state: await mkdtemp(resolve(tmpdir(), 'shiori-single-')) },
        pollIntervalMs: 1,
      };
      const target = { id: disney.id, title, episode: 2 };
      const preview = title + ' - 02';
      f.render.mockResolvedValueOnce({ preview });
      let releaseDue = 0;
      const step = jest.fn(
        async (_cfg: unknown, job: { id: string; state: string; claim_id: string }) => {
          expect(job.id).toBe(disney.id);
          const states = [
            'ELIGIBLE',
            'SEARCHING',
            'WAITING_FOR_RELEASE',
            'SEARCHING',
            'DOWNLOAD_QUEUED',
            'DOWNLOADING',
            'DOWNLOADED',
            'MUXING',
            'VALIDATING',
            'READY_FOR_ARCHIVE',
            'ARCHIVING',
            'LINKED',
          ];
          const index = step.mock.calls.length - 1;
          expect(job.state).toBe(states[index]);
          if (job.state === 'WAITING_FOR_RELEASE') {
            expect(releaseDue).toBeGreaterThan(0);
            expect(Date.now()).toBeGreaterThanOrEqual(releaseDue);
          }
          const state = states[index + 1];
          const now = Date.now();
          if (state === 'WAITING_FOR_RELEASE') releaseDue = now + 1500;
          await request('jobs/' + job.id + '/progress', {
            worker_id: 'single', claim_id: job.claim_id, state,
            test_mode: true,
            ...(state === 'WAITING_FOR_RELEASE'
              ? { progress: { nyaa_wait_started_at: now, nyaa_next_at: releaseDue } }
              : {}),
            ...(state === 'LINKED'
              ? { ...f.upload(), create_draft: false }
              : {}),
          });
        },
      );
      const start = responses.length;
      await expect(
        runSingleTest(cfg, { ...target, id: other.id }, step),
      ).rejects.toThrow('Unexpected single test job');
      expect(step).not.toHaveBeenCalled();
      await expect(runSingleTest(cfg, target, step)).resolves.toBe(
        'TEST_COMPLETED',
      );
      await expect(runSingleTest(cfg, target, step)).resolves.toBe(
        'TEST_COMPLETED',
      );
      expect(step).toHaveBeenCalledTimes(11);
      expect(
        responses.slice(start).some(([p]) => p.startsWith('jobs/claim')),
      ).toBe(false);
      expect((await request(path, args)).items).toEqual([]);
      expect(await snapshot()).toEqual(before);
      const completed = await db
        .getRepository(AutomationJob)
        .findOneByOrFail({ id: disney.id });
      expect(completed.state).toBe('TEST_COMPLETED');
      expect(completed.progress.test_preview).toBe(preview);
      expect(f.render).toHaveBeenLastCalledWith(disney.animeId, 2, {
        testLink: link,
      });
      expect(completed.progress.publication).toBeUndefined();
      expect(f.upload).toHaveBeenCalledTimes(3);
      expect(f.render).toHaveBeenCalledTimes(3);
      // Optional local media fixture. Only the encoder, muxer and probe run as subprocesses.
      if (env.SHIORI_ENCODE_FIXTURE) {
        const { readFile, writeFile } = await import('node:fs/promises');
        const { execFileSync } = await import('node:child_process');
        const root = resolve(env.SHIORI_ENCODE_FIXTURE);
        const worker = (name: string) =>
          resolve(env.SHIORI_WORKER_ROOT!, 'src', name + '.js');
        const animeTitle = 'Mission Yozakura Family Season 2 Part 2';
        const y = await add(animeTitle, 24, 44, 'ass');
        const preset = JSON.parse(
          await readFile(env.SHIORI_ENCODE_PRESET!, 'utf8'),
        );
        const plan = {
          mode: 'encode',
          group: 'ToonsHub',
          waitMinutes: 60,
          preset,
          rules: [
            {
              source: 'encode',
              title: 'Mission Yozakura Family',
              from: 13,
              to: 24,
              first: 13,
              season: 2,
              part: 0,
            },
          ],
        };
        await api.upsertSourceProfile(y.animeId, {
          extra: { processing: plan },
        });
        const work = await mkdtemp(resolve(tmpdir(), 'shiori-encode-'));
        const sub = resolve(work, 'sample.srt');
        await writeFile(
          sub,
          '1\n00:00:00,100 --> 00:00:02,000\nآزمایش قسمت ۲۴\n',
          { flag: 'wx' },
        );
        const options = {
          ...cfg,
          paths: { ...cfg.paths, work, out: work },
          archiveUpload: { mtprotoEnabled: true },
          handbrakePath: resolve(root, 'HandBrakeCLI.exe'),
          mkvmergePath: env.SHIORI_MKVMERGE,
        };
        const name =
          '[ToonsHub] Mission Yozakura Family S02E24 1080p DSNP WEB-DL AAC2.0 H.264 (Yozakura-san Chi no Daisakusen, Multi-Subs)';
        const search = require(worker('nyaaSearch'));
        const lookup = jest
          .spyOn(search, 'searchReleasesForJob')
          .mockImplementation(async (...args: unknown[]) => {
            expect(search.buildSearchQueries(args[0], args[1])[0]).toBe(
              'Mission Yozakura Family S02E24',
            );
            return [{ name, seeders: 1, magnet: 'mock-local-only' }];
          });
        // Keep the entire fixture directory, including mux scratch.
        const preserve = jest
          .spyOn(require(worker('fsUtil')), 'rmrf')
          .mockImplementation(async () => {});
        const { processJobStep } = require(worker('jobRunner'));
        const seen: string[] = [];
        const preview24 = animeTitle + ' - E24';
        f.render.mockResolvedValueOnce({ preview: preview24 });
        try {
          await expect(
            runSingleTest(
              options,
              { id: y.id, title: animeTitle, episode: 24 },
              async (
                local: unknown,
                j: {
                  id: string;
                  state: string;
                  claim_id: string;
                  selected_release_name: string;
                  output_path: string;
                  source_profile: { extra: { processing: unknown } };
                },
              ) => {
                expect(j.id).toBe(y.id);
                expect(j.source_profile.extra.processing).toEqual(plan);
                expect(seen).not.toContain(j.state);
                seen.push(j.state);
                const advance = (state: string, patch = {}) =>
                  request('jobs/' + j.id + '/progress', {
                    test_mode: true, worker_id:'single',claim_id:j.claim_id,
                    state,
                    ...patch,
                  });
                switch (j.state) {
                  case 'DOWNLOAD_QUEUED':
                    expect(j.selected_release_name).toBe(name);
                    return advance('DOWNLOADING');
                  case 'DOWNLOADING':
                    return advance('DOWNLOADED', {
                      download_path: resolve(root, 'yoza-test.mkv'),
                    });
                  case 'READY_FOR_ARCHIVE': {
                    const probe = JSON.parse(
                      execFileSync(
                        'ffprobe',
                        [
                          '-v',
                          'error',
                          '-show_entries',
                          'stream=codec_name:stream_tags=language',
                          '-of',
                          'json',
                          j.output_path,
                        ],
                        { encoding: 'utf8' },
                      ),
                    );
                    expect(probe.streams).toEqual(
                      expect.arrayContaining([
                        expect.objectContaining({ codec_name: 'h264' }),
                        expect.objectContaining({ codec_name: 'aac' }),
                        expect.objectContaining({
                          codec_name: 'subrip',
                          tags: expect.objectContaining({ language: 'per' }),
                        }),
                      ]),
                    );
                    return advance('ARCHIVING');
                  }
                  case 'ARCHIVING':
                    return advance('LINKED', {
                      ...f.upload(),
                      create_draft: false,
                    });
                  default:
                    expect([
                      'ELIGIBLE',
                      'DOWNLOADED',
                      'ENCODING',
                      'MUXING',
                      'VALIDATING',
                    ]).toContain(j.state);
                    return processJobStep(
                      local,
                      { ...j, subtitle: { stored_path: sub } },
                      () => {},
                      async () => {},
                    );
                }
              },
            ),
          ).resolves.toBe('TEST_COMPLETED');
          expect(seen).toContain('ENCODING');
          const done = await db
            .getRepository(AutomationJob)
            .findOneByOrFail({ id: y.id });
          expect(done.progress.test_preview).toBe(preview24);
          expect(done.progress.publication).toBeUndefined();
          expect(await snapshot()).toEqual(before);
        } finally {
          lookup.mockRestore();
          preserve.mockRestore();
        }
      }
    }
    expect(f.notify).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
  } finally {
    await queue?.close();
    process.env = env;
    global.fetch = nativeFetch;
    jest.dontMock(configPath);
    jest.dontMock(statusPath);
    await app.close();
  }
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
