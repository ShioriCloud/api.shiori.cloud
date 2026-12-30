// npx ts-node --transpile-only scripts/test-automation-pg.ts
// Always use a new cluster. Never use application database credentials.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { DataSource, QueryRunner, Table } from 'typeorm';
import { AutomationJob, AutomationJobEvent } from '../src/entities';
import { AutomationService } from '../src/modules/automation/automation.service';

const host = '127.0.0.1';
async function freePort() {
  const socket = createServer();
  await new Promise<void>((resolve, reject) =>
    socket.once('error', reject).listen(0, host, resolve),
  );
  const address = socket.address();
  assert(address && typeof address !== 'string');
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  return address.port;
}

async function exercise(a: QueryRunner, b: QueryRunner) {
  const pid = async (q: QueryRunner) =>
    (await q.query('SELECT pg_backend_pid() AS pid'))[0].pid;
  const first = await pid(a),
    second = await pid(b);
  assert.notEqual(first, second);
  console.log('Independent backends', first, second);
  for (const entity of [AutomationJob, AutomationJobEvent]) {
    const table = Table.create(
      a.connection.getMetadata(entity),
      a.connection.driver,
    );
    await a.createTable(table, false, false, false);
  }
  const animeId = randomUUID();
  const jobs = a.manager.getRepository(AutomationJob);
  const events = a.manager.getRepository(AutomationJobEvent);
  const seed = (key: string, state: AutomationJob['state']) =>
    jobs.save(
      jobs.create({
        animeId,
        episodeNumber: 2,
        idempotencyKey: key,
        state,
        progress: {},
        archiveFileKey: 'fixture',
        downloadLink: 'https://archive.invalid/get_fixture',
      }),
    );
  let renders = 0;
  const service = (q: QueryRunner): AutomationService =>
    Object.assign(Object.create(AutomationService.prototype), {
      jobRepo: q.manager.getRepository(AutomationJob),
      animeRepo: { findOne: async () => ({ id: animeId, title: 'Fixture' }) },
      profileRepo: { findOne: async () => null },
      channelDrafts: {
        createFromEpisode: async () => {
          renders++;
          return { preview: 'Fixture', poster: { media_id: randomUUID() } };
        },
      },
    });
  const one = service(a),
    two = service(b);
  const real = await seed('real:one', 'ELIGIBLE');
  const next = await seed('real:two', 'ELIGIBLE');
  const test = await seed('test:isolated', 'ELIGIBLE');
  await jobs.update(real.id, { updatedAt: new Date(0) });
  // The service commits a savepoint. Keep its actual row lock until B returns.
  await a.startTransaction();
  assert.deepEqual(
    (await one.claimJobs('A', 1)).items.map((j) => j.id),
    [real.id],
  );
  assert.deepEqual(
    (await two.claimJobs('B', 1)).items.map((j) => j.id),
    [next.id],
  );
  await a.commitTransaction();
  assert.equal((await two.claimJobs('C', 1)).items.length, 0);
  assert.equal((await two.claimJobs('B', 1, true)).items[0].id, test.id);
  await jobs.update(real.id, { claimedAt: new Date(0) });
  assert.equal((await two.claimJobs('C', 1)).items[0].id, real.id);
  assert.equal((await jobs.findOneByOrFail({ id: real.id })).claimedBy, 'C');
  console.log('PASS skip locked, lease, expiry, test isolation');

  for (const mode of ['real', 'test']) {
    const job = await seed(mode + ':linked', 'LINKED');
    const expected = mode === 'test' ? 'TEST_COMPLETED' : 'DRAFT_QUEUED';
    const before = renders;
    await a.startTransaction();
    assert.equal((await one.retryJob(job.id)).state, expected);
    const competing = two.retryJob(job.id);
    // Observe the actual lock wait, not just two successful sequential retries.
    const observed = (async () => {
      try {
        for (let i = 0; i < 100; i++) {
          const [row] = await a.query(
            'SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked',
            [first, second],
          );
          if (row.blocked) return;
          await pause(10);
        }
        assert.fail('Second backend did not wait for the LINKED row');
      } finally {
        await a.commitTransaction();
      }
    })();
    const [result, lock] = await Promise.allSettled([competing, observed]);
    if (result.status === 'rejected') throw result.reason;
    if (lock.status === 'rejected') throw lock.reason;
    assert.equal(result.value.state, expected);
    assert.equal(renders - before, 1);
    assert.equal(await events.countBy({ jobId: job.id }), 1);
    const saved = await jobs.findOneByOrFail({ id: job.id });
    assert.equal(saved.state, expected);
    assert.equal(saved.downloadLink, job.downloadLink);
    assert.equal(Boolean(saved.progress.publication), mode === 'real');
    console.log(
      'PASS',
      mode,
      'LINKED blocked concurrent retry, one render and event',
      expected,
    );
  }
}

export async function withIsolatedPostgres(
  runTest: (db: DataSource) => Promise<void>,
  connections = 2,
) {
  const root = mkdtempSync(join(tmpdir(), 'shiori-locks-'));
  const dir = join(root, 'data'),
    pw = join(root, 'init.pw');
  const port = await freePort();
  const password = randomBytes(32).toString('hex');
  const bin =
    process.env.PG_BIN ??
    (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/17/bin' : '');
  const run = (tool: string, ...args: string[]) =>
    execFileSync(join(bin, tool), args, { windowsHide: true, stdio: 'ignore' });
  writeFileSync(pw, password + '\n', { mode: 0o600, flag: 'wx' });
  try {
    run(
      'initdb',
      '-D',
      dir,
      '--no-clean',
      '--auth=scram-sha-256',
      '-U',
      'postgres',
      '--pwfile=' + pw,
      '-E',
      'UTF8',
      '--locale=C',
    );
  } finally {
    writeFileSync(pw, '');
  }
  const db = new DataSource({
    type: 'postgres',
    host,
    port,
    username: 'postgres',
    password,
    database: 'postgres',
    entities: [
      join(__dirname, '../src/entities/*.entity.ts').replace(/\\/g, '/'),
    ],
    uuidExtension: 'pgcrypto',
    extra: {
      max: connections,
      statement_timeout: 5000,
      connectionTimeoutMillis: 4000,
    },
  });
  const ctl = (...args: string[]) => run('pg_ctl', '-D', dir, '-w', ...args);
  ctl(
    'start',
    '-l',
    join(root, 'postgres.log'),
    '-o',
    '-h ' + host + ' -p ' + port,
  );
  try {
    await db.initialize();
    await runTest(db);
  } finally {
    try {
      if (db.isInitialized) await db.destroy();
    } finally {
      ctl('stop', '-m', 'fast');
      console.log('Stopped isolated PostgreSQL', port);
    }
  }
}

if (require.main === module)
  withIsolatedPostgres(async (db) => {
    const a = db.createQueryRunner(),
      b = db.createQueryRunner();
    try {
      await exercise(a, b);
    } finally {
      for (const q of [a, b]) {
        if (q.isTransactionActive) await q.rollbackTransaction();
        await q.release();
      }
    }
  }).catch((error) => {
    console.error(
      error.name,
      error.code,
      error.message.split('\n')[0].slice(0, 180),
    );
    process.exitCode = 1;
  });
