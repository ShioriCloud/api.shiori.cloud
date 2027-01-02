// node scripts/test-season-local.cjs from the API checkout.
// PG_BIN: PostgreSQL binaries. PLAYWRIGHT_CORE: optional Playwright package path.
// SHIORI_DASH_ROOT: sibling panel checkout. SHIORI_DASH_ASSETS: its built assets.
// Only a fresh loopback cluster, isolated browser and synthetic staff accounts.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
delete process.env.DATABASE_URL;
require('ts-node/register/transpile-only');
const { withIsolatedPostgres } = require('./test-automation-pg.ts');
const { Table } = require('typeorm');
const { Test } = require('@nestjs/testing');
const { ConfigService } = require('@nestjs/config');
const entities = require('../src/entities');
const {
  PortalAuthService,
} = require('../src/modules/portal-auth/portal-auth.service');
const {
  PortalAuthController,
} = require('../src/modules/portal-auth/portal-auth.controller');
const {
  ProductionReviewService,
} = require('../src/modules/automation/production-review.service');
const {
  AutomationService,
} = require('../src/modules/automation/automation.service');
const {
  AutomationAdminController,
} = require('../src/modules/automation/automation-admin.controller');
const { currentScope } = require('../src/modules/automation/season-policy');
const dash = path.resolve(
  process.env.SHIORI_DASH_ROOT || '../dash.shiori.cloud',
);
const ui = createRequire(path.join(dash, 'package.json'));
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const host = '127.0.0.1';
async function run(db) {
  assert.equal(db.options.host, host);
  assert.notEqual(db.options.port, 15432);
  assert.equal(db.options.database, 'postgres');
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'",
      )
    )[0].n,
    0,
  );
  const repo = (name) => db.getRepository(entities[name]);
  const models = [
    'Anime',
    'AnimeAutomationConfig',
    'AnimeSourceProfile',
    'AutomationJob',
    'AutomationJobEvent',
    'SubtitleSubmission',
  ];
  const runner = db.createQueryRunner();
  try {
    for (const n of [...models, 'TelegramUser', 'UserPortalSession']) {
      await runner.createTable(
        Table.create(repo(n).metadata, db.driver),
        false,
        false,
        false,
      );
    }
  } finally {
    await runner.release();
  }
  const [anime, configs, profiles, jobs] = models.map(repo);
  const scope = currentScope();
  const [year, season] = scope.split('-');
  const add = (title, offset, status = 'RELEASING') =>
    anime.save({
      title,
      season,
      year: Number(year) + offset,
      format: 'TV',
      airingWeekday: 'SATURDAY',
      airingStatus: status,
    });
  const carry = await add('Northern Sky', -1);
  const paused = await add('Silent Lake', -1);
  const ended = await add('Last Winter', -1, 'FINISHED');
  const next = await add('Next Week', 0, 'NOT_YET_RELEASED');
  const fresh = await add('First Light', 0);
  const future = await add('Far Future', 1);
  const oldScope = String(Number(year) - 1) + '-' + season;
  for (const a of [carry, paused, ended]) {
    await configs.save({
      animeId: a.id,
      status: a === paused ? 'paused' : 'active',
    });
    await profiles.save({
      animeId: a.id,
      canonicalTitle: a.title,
      altTitles: ['Alias', 'Second alias'],
      preferredGroups: ['Group1', 'Group2'],
      fallbackGroups: ['Backup'],
      preferredResolution: '720p',
      preferredCodec: 'hevc',
      selectionMode: 'prefer_group',
      subtitleDefault: false,
      extra: {
        search_season: 2,
        episode_search_offset: 12,
        output_title: 'Original Title',
        processing: { mode: 'direct' },
        automation_scope: oldScope,
      },
    });
  }
  const snapshot = (id) => profiles.findOneByOrFail({ animeId: id });
  const original = await snapshot(carry.id);
  const config = new ConfigService({ AUTOMATION_SEASON_OWNER_ID: '101' });
  const service = new AutomationService(...models.map(repo), {}, config);
  const sessions = repo('UserPortalSession'),
    users = repo('TelegramUser');
  const expiresAt = new Date(Date.now() + 300000);
  const auth = new PortalAuthService(users, sessions);
  const credentials = {};
  for (const role of ['admin', 'moderator']) {
    const telegramUserId = role === 'admin' ? '101' : '202';
    await users.save({
      telegramUserId,
      appRole: role,
      portalLoginEnabled: true,
    });
    credentials[role] = randomUUID();
    await sessions.save({
      telegramUserId,
      token: credentials[role],
      expiresAt,
    });
  }
  const mod = await Test.createTestingModule({
    controllers: [AutomationAdminController, PortalAuthController],
    providers: [
      { provide: AutomationService, useValue: service },
      { provide: ConfigService, useValue: config },
      { provide: PortalAuthService, useValue: auth },
      {
        provide: ProductionReviewService,
        useValue: { isReviewer: () => false },
      },
    ],
  }).compile();
  const app = mod.createNestApplication({ logger: false });
  let browser;
  try {
    app.setGlobalPrefix('api/v1');
    await app.listen(0, host);
    const origin = await app.getUrl();
    assert.equal(new URL(origin).hostname, host);
    const call = async (
      route,
      body,
      role = 'admin',
      expected = body ? 201 : 200,
    ) => {
      const r = await fetch(origin + '/api/v1/automation/' + route, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-portal-token': credentials[role] || '',
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
      });
      assert.equal(
        r.status,
        expected,
        route + ' HTTP ' + r.status + ' expected ' + expected,
      );
      return r.json();
    };
    const board = () => call('season');
    const get = async (a) => (await board()).items.find((i) => i.id === a.id);
    assert.equal((await get(carry)).stage, 'continuing');
    console.log(
      'PASS isolated empty PostgreSQL, NestJS admin API and synthetic portal session',
    );
    const act = (action, a) => ({
      scope,
      action,
      ids: [a.id],
      confirmed: true,
    });
    const request = act('carry', carry);
    for (const [body, role, status] of [
      [request, 'anonymous', 401],
      [request, 'moderator', 403],
      [{ ...request, confirmed: false }, 'admin', 400],
      [{ ...request, confirmed: undefined }, 'admin', 400],
      [{ ...request, scope: oldScope }, 'admin', 400],
      [{ ...request, ids: [carry.id, paused.id] }, 'admin', 400],
      [act('approve', carry), 'admin', 400],
    ])
      await call('season', body, role, status);
    await call('sync-from-schedule', {});
    await call('sync-from-schedule', {});
    assert.equal((await get(next)).stage, 'waiting');
    assert.equal((await get(fresh)).status, 'disabled');
    assert.equal(await get(future), undefined);
    assert.equal((await get(carry)).stage, 'continuing');
    assert.equal((await get(paused)).status, 'paused');
    assert.equal((await call('overview')).active, 0);
    assert.equal((await call('configs?status=active')).total, 0);
    await call('season', act('approve', next), 'admin', 400);
    await call('season', act('approve', fresh), 'admin', 400);
    await call(
      'jobs/manual',
      { anime_id: carry.id, episode_number: 14 },
      'admin',
      400,
    );
    assert.equal((await service.checkEligibility(carry.id, 14)).ok, false);
    assert.equal(await jobs.count(), 0);
    assert.deepEqual(await snapshot(carry.id), original);
    console.log(
      'PASS rejected missing approval, stale scope, wrong action, bulk carry, anonymous and moderator; two syncs left profile unchanged',
    );
    const bundle = await ui('esbuild').build({
      stdin: {
        contents: `
        import {createRoot} from 'react-dom/client'
        import {RouterProvider,createBrowserRouter} from 'react-router-dom'
        import Page from './src/pages/AdminAutomation'
        import Detail from './src/pages/AdminAutomationAnime'
        import {AdminToastProvider} from './src/contexts/AdminToastContext'
        import {AdminAccessProvider} from './src/contexts/AdminAccessContext'
        const router=createBrowserRouter([{path:'/admin/automation',element:<Page/>},{path:'/admin/automation/:animeId',element:<Detail/>}])
        createRoot(document.querySelector('main')).render(<AdminToastProvider><AdminAccessProvider><RouterProvider router={router}/></AdminAccessProvider></AdminToastProvider>)
      `,
        resolveDir: dash,
        loader: 'tsx',
      },
      write: false,
      bundle: true,
      jsx: 'automatic',
      alias: { '@': path.join(dash, 'src') },
      define: {
        'process.env.NODE_ENV': '"production"',
        'import.meta.env': JSON.stringify({ VITE_SHIORI_API_URL: origin }),
      },
    });
    browser = await chromium.launch({ headless: true });
    const errors = [],
      posts = [];
    const cssDir = path.resolve(
      process.env.SHIORI_DASH_ASSETS || path.join(dash, 'dist', 'assets'),
    );
    const css = fs.readFileSync(
      path.join(
        cssDir,
        fs.readdirSync(cssDir).find((x) => x.endsWith('.css')),
      ),
      'utf8',
    );
    const open = async (role, width) => {
      const p = await browser.newPage({
        viewport: { width, height: 900 },
        serviceWorkers: 'block',
      });
      p.setDefaultTimeout(5000);
      p.on('pageerror', (e) => errors.push(e.message.slice(0, 100)));
      p.on('response', (r) => {
        if (r.status() >= 400)
          errors.push(new URL(r.url()).pathname + ' ' + r.status());
      });
      await p.route('**/*', (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/v1/')) {
          if (req.method() === 'POST' && url.pathname.endsWith('/season'))
            posts.push(req.postDataJSON());
          return route.continue();
        }
        if (req.isNavigationRequest())
          return route.fulfill({
            contentType: 'text/html',
            body:
              '<!DOCTYPE html><html dir="rtl"><meta charset="utf-8"><style>' +
              css +
              '</style><main></main><script src="/app.js"></script></html>',
          });
        if (url.pathname === '/app.js')
          return route.fulfill({
            contentType: 'application/javascript',
            body: bundle.outputFiles[0].text,
          });
        return route.abort();
      });
      await p.addInitScript(
        (data) =>
          localStorage.setItem('admin_portal_session', JSON.stringify(data)),
        {
          role: role === 'otherAdmin' ? 'admin' : role,
          token: credentials[role],
          expiresAt: expiresAt.toISOString(),
        },
      );
      await p.goto(origin + '/admin/automation?season=1');
      try {
        await p.getByLabel('فصل شروع پخش').waitFor();
      } catch (e) {
        console.log(
          errors,
          (await p.locator('body').innerText()).slice(0, 200),
        );
        throw e;
      }
      return p;
    };
    const label = 'انتقال با حفظ پروفایل';
    const modPage = await open('moderator', 375);
    assert.equal(await modPage.getByRole('button', { name: label }).count(), 0);
    await modPage.close();
    const p = await open('admin', 1280);
    const click = (name) =>
      p.getByRole('button', { name, exact: true }).click();
    const select = async (name) => {
      const q = p.getByLabel('جستجوی فصل');
      await q.fill(name);
      await p.getByText(name, { exact: true }).first().waitFor();
    };
    await select(carry.title);
    await click(label);
    await click('انصراف');
    assert.equal(posts.length, 0);
    assert.deepEqual(await snapshot(carry.id), original);
    await p.reload();
    await select(carry.title);
    assert.equal((await get(carry)).stage, 'continuing');
    await click(label);
    const result = p.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/season'),
    );
    await click('تأیید');
    assert.equal((await result).status(), 201);
    assert.deepEqual(posts, [request]);
    assert.equal((await get(carry)).stage, 'approved');
    console.log(
      'PASS actual panel pages to local API, moderator controls hidden, cancel and reload unchanged, one explicit carry',
    );
    assert.deepEqual(errors, []);
    const kept = async (a, before) => {
      const after = await snapshot(a.id);
      assert.equal(after.extra.automation_scope, scope);
      const expected = {
        ...before,
        updatedAt: after.updatedAt,
        extra: { ...before.extra, automation_scope: scope },
      };
      const differences = Object.keys(after).filter(
        (k) => !require('node:util').isDeepStrictEqual(after[k], expected[k]),
      );
      if (differences.length) console.log('changed fields', differences);
      assert.deepEqual({ ...after }, expected);
      return after;
    };
    const transferred = await kept(carry, original);
    assert.equal((await service.checkEligibility(carry.id, 14)).ok, true);
    assert.equal((await call('overview')).active, 1);
    assert.equal((await call('configs?status=active')).total, 1);
    await call('season', request, 'admin', 400);
    await call('season', act('archive', carry), 'admin', 400);
    await call('sync-from-schedule', {});
    await p.reload();
    await select(carry.title);
    assert.equal(await p.getByRole('button', { name: label }).count(), 0);
    assert.deepEqual(await snapshot(carry.id), transferred);
    const previousPaused = await snapshot(paused.id);
    await select(paused.title);
    await click(label);
    const waitSeason = () =>
      p.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().endsWith('/season'),
      );
    const approve = async () => {
      const res = waitSeason();
      await click('تأیید');
      assert.equal((await res).status(), 201);
      await p.getByLabel('فصل شروع پخش').waitFor();
    };
    await approve();
    await kept(paused, previousPaused);
    assert.equal((await get(paused)).status, 'paused');
    assert.equal((await service.checkEligibility(paused.id, 14)).ok, false);
    console.log(
      'PASS profile field comparison, re-sync, approval replay blocked, paused remained paused',
    );
    await select(ended.title);
    await click('انتخاب قبلی‌ها به‌جز ادامه‌دارها');
    await p.getByText(/پیش‌نمایش بایگانی/).click();
    await approve();
    await call('sync-from-schedule', {});
    assert.equal((await get(ended)).stage, 'archived');
    assert.equal((await get(ended)).status, 'disabled');
    await select(fresh.title);
    await p.getByRole('link', { name: 'تنظیم پروفایل', exact: true }).click();
    const saveRes = p.waitForResponse(
      (r) =>
        r.request().method() === 'PUT' && r.url().endsWith('/source-profile'),
    );
    await click('ذخیرهٔ تغییرات');
    assert.equal((await saveRes).status(), 200);
    await p
      .getByText(/پروفایل ذخیره شد/)
      .first()
      .waitFor();
    await p.getByRole('link', { name: 'مدیریت فصل', exact: true }).click();
    await select(fresh.title);
    assert.equal((await get(fresh)).status, 'disabled');
    await click('تأیید قسمت اول و پروفایل');
    await approve();
    assert.equal((await get(fresh)).stage, 'approved');
    assert.equal((await get(fresh)).status, 'active');
    assert.equal((await get(next)).stage, 'waiting');
    assert.equal(await jobs.count(), 0);
    assert.deepEqual(await snapshot(carry.id), transferred);
    assert.deepEqual(errors, []);
    console.log(
      'PASS archive, fresh profile saved and separately approved, zero jobs created',
    );
    // Characterize whether approval is bound to an individual account.
    await users.save({
      telegramUserId: '303',
      appRole: 'admin',
      portalLoginEnabled: true,
    });
    credentials.otherAdmin = randomUUID();
    await sessions.save({
      telegramUserId: '303',
      token: credentials.otherAdmin,
      expiresAt,
    });
    const other = await add('Second approval probe', -1);
    await configs.save({ animeId: other.id, status: 'active' });
    await profiles.save({
      animeId: other.id,
      canonicalTitle: other.title,
      extra: { automation_scope: oldScope },
    });
    const probe = await fetch(origin + '/api/v1/automation/season', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-portal-token': credentials.otherAdmin,
      },
      body: JSON.stringify(act('carry', other)),
      redirect: 'error',
    });
    assert.equal(probe.status, 403);
    assert.equal((await get(other)).stage, 'continuing');
    assert.equal((await snapshot(other.id)).extra.automation_scope, oldScope);
    assert.equal(
      (await call('season', undefined, 'otherAdmin')).can_carry,
      false,
    );
    const second = await open('otherAdmin', 375);
    assert.equal(await second.getByRole('button', { name: label }).count(), 0);
    await second.close();
    assert.equal(await jobs.count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      'PASS second admin blocked by API and panel, original season retained',
    );
  } finally {
    if (browser) await browser.close();
    await app.close();
  }
}
withIsolatedPostgres(run, 5).catch((e) => {
  console.error(
    e.name,
    String(e.message).split('\n')[0].slice(0, 150),
    e.code || '',
    e.stack
      ?.split('\n')
      .filter((l) => l.includes('test-season-local'))
      .slice(-2),
  );
  process.exitCode = 1;
});
