// Run against the disposable localhost PostgreSQL instance documented in HANDOFF.md.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { hash } = require('bcryptjs');
const { Test } = require('@nestjs/testing');
const { ValidationPipe } = require('@nestjs/common');
const { getRepositoryToken } = require('@nestjs/typeorm');
const { DataSource } = require('typeorm');
const entities = require('../dist/entities');
const {
  AnimeAdminController,
} = require('../dist/modules/anime-admin/anime-admin.controller');
const {
  AnimeAdminService,
} = require('../dist/modules/anime-admin/anime-admin.service');
const {
  ChannelDraftsService,
} = require('../dist/modules/bot/channel-drafts.service');
const {
  PortalAuthController,
} = require('../dist/modules/portal-auth/portal-auth.controller');
const {
  PortalAuthService,
} = require('../dist/modules/portal-auth/portal-auth.service');
const {
  PortalAuthGuard,
} = require('../dist/modules/portal-auth/portal-auth.guard');
const {
  PortalFullAdminGuard,
} = require('../dist/modules/portal-auth/portal-full-admin.guard');

const db = new DataSource({
  type: 'postgres',
  host: '127.0.0.1',
  port: 55374,
  username: 'postgres',
  database: 'shiori_anime_edit_test',
  uuidExtension: 'pgcrypto',
  entities: Object.values(entities),
});
const savePath = '/anime-admin/anime/save-edit';
let app;
let baseUrl;

async function request(
  path,
  {
    session,
    data,
    method = data === undefined ? 'GET' : 'POST',
    status = method === 'POST' ? 201 : 200,
  } = {},
) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(session && { 'x-portal-token': session }),
      ...(data !== undefined && { 'content-type': 'application/json' }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json();
  assert.equal(
    response.status,
    status,
    path +
      ' → ' +
      response.status +
      ' ' +
      (response.ok ? '' : JSON.stringify(result)),
  );
  return result;
}

const save = (session, data, status) =>
  request(savePath, { session, data, status });
const load = (session, id) =>
  request('/anime-admin/anime/' + id + '/edit-bundle?include=core', {
    session,
  });
const repo = (name) => db.getRepository(entities[name]);

async function login(index) {
  const email = 'admin' + index + '@example.test';
  const password = randomUUID();
  await repo('TelegramUser').save({
    telegramUserId: String(1000 + index),
    email,
    passwordHash: await hash(password, 4),
    appRole: 'admin',
  });
  const session = await request('/portal-auth/login', {
    data: { email, password },
  });
  assert.equal(session.role, 'admin');
  assert.equal(String(session.user_id), String(1000 + index));
  return session.token;
}

async function persisted(id) {
  const { updatedAt, lastEditedAt, lastEditedById, ...anime } = await repo(
    'Anime',
  ).findOneByOrFail({ id });
  return anime;
}

async function runCases(a, b, provider, caseIndex) {
  const externalField = provider === 'AniList' ? 'anilist_id' : 'mal_id';
  const otherField = externalField === 'anilist_id' ? 'mal_id' : 'anilist_id';
  const externalId = 700000 + caseIndex;
  const creationId = randomUUID();
  const created = await save(a, {
    creation_id: creationId,
    changes: {
      title: provider + ' Selected',
      slug: 'test-' + provider.toLowerCase(),
      [externalField]: externalId,
      genre_slugs: ['comedy'],
      studio_slugs: ['new-studio'],
    },
  });
  const id = created.anime_id;
  assert.equal(id, creationId);
  assert.equal(Number(created.anime[externalField]), externalId);
  for (const field of [
    otherField,
    'synopsis',
    'year',
    'average_score',
    'mal_score',
    'episodes_count',
  ]) {
    assert.equal(created.anime[field], null, field);
  }
  assert.deepEqual(created.genre_slugs, ['comedy']);
  assert.deepEqual(created.studio_slugs, ['new-studio']);
  console.log('PASS', provider, 'selective registration');

  const { id: seriesId } = await repo('AnimeSeries').save({
    title: 'Original collection',
  });
  await repo('AnimeSeriesMember').save({ animeId: id, seriesId, sortOrder: 1 });
  await repo('Anime').update(id, {
    synopsis: 'Original synopsis',
    videoResolution: '720p',
    videoEncode: 'x264',
    coverImage: 'original-cover.jpg',
    featuredImage: 'original-banner.jpg',
    airingTime: '19:25',
    year: 2000,
    episodesCount: 12,
  });

  async function editSynopsis(name, newSynopsis, prepare = async () => {}) {
    const baseline = await load(a, id);
    await prepare(baseline);
    const before = await persisted(id);
    const result = await save(a, {
      id,
      changes: { synopsis: newSynopsis },
      expected: { synopsis: baseline.anime.synopsis },
    });
    assert.equal(result.anime.synopsis, newSynopsis);
    assert.deepEqual(await persisted(id), { ...before, synopsis: newSynopsis });
    assert.deepEqual(result.series.series_id, seriesId);
    console.log('PASS', provider, name);
  }

  await editSynopsis('synopsis only', 'Selected synopsis');
  let baseline = await load(a, id);
  const oldAnime = await persisted(id);
  const linked = await save(a, {
    id,
    changes: {
      genre_slugs: ['action', 'comedy'],
      studio_slugs: ['old-studio', 'new-studio'],
    },
    expected: {
      genre_slugs: baseline.genre_slugs.sort(),
      studio_slugs: baseline.studio_slugs.sort(),
    },
  });
  assert.deepEqual(linked.genre_slugs.sort(), ['action', 'comedy']);
  assert.deepEqual(linked.studio_slugs.sort(), ['new-studio', 'old-studio']);
  assert.deepEqual(await persisted(id), oldAnime);
  console.log('PASS', provider, 'add relationships and preserve existing ones');

  // The mapped PostgreSQL columns are NOT NULL. Legacy empty strings
  // must still survive an unrelated edit without being normalized.
  await repo('Anime').update(id, { videoResolution: '', videoEncode: '' });
  await editSynopsis(
    'legacy empty video settings',
    'Synopsis with blank video settings',
  );
  await repo('Anime').update(id, { airingTime: '19:25:00' });
  await editSynopsis('legacy time with seconds', 'Synopsis with legacy time');
  await editSynopsis(
    'two sessions editing different fields',
    'Concurrent synopsis',
    async () => {
      const other = await load(b, id);
      await save(b, {
        id,
        changes: { title: 'Changed by admin 2' },
        expected: { title: other.anime.title },
      });
      assert.equal(
        (await repo('Anime').findOneByOrFail({ id })).lastEditedById,
        '1002',
      );
    },
  );
  assert.equal((await persisted(id)).title, 'Changed by admin 2');

  baseline = await load(a, id);
  await save(b, {
    id,
    changes: { synopsis: 'Admin 2 synopsis' },
    expected: { synopsis: baseline.anime.synopsis },
  });
  await save(
    a,
    {
      id,
      changes: { synopsis: 'Stale synopsis' },
      expected: { synopsis: baseline.anime.synopsis },
    },
    409,
  );
  assert.equal((await persisted(id)).synopsis, 'Admin 2 synopsis');

  const before = await persisted(id);
  const relations = await load(a, id);
  const payload = {
    id,
    changes: { synopsis: null, studio_slugs: ['old-studio'] },
    expected: {
      synopsis: before.synopsis,
      studio_slugs: relations.studio_slugs.sort(),
      series: {
        series_id: seriesId,
        title: relations.series.title,
        members: relations.series.members.map(
          ({ anime_id, sort_order, label_fa }) => [
            anime_id,
            sort_order,
            label_fa,
          ],
        ),
      },
    },
    series: {
      series_id: seriesId,
      title: 'Changed collection',
      members: [{ anime_id: randomUUID(), sort_order: 1 }],
    },
  };
  await save(a, payload, 500); // Real foreign-key failure after earlier writes.
  assert.deepEqual(await persisted(id), before);
  const afterFailure = await load(a, id);
  assert.deepEqual(afterFailure.studio_slugs.sort(), relations.studio_slugs);
  assert.deepEqual(afterFailure.series, relations.series);
  payload.series.members = [{ anime_id: id, sort_order: 1 }];
  const retry = await save(a, payload);
  assert.equal(retry.anime.synopsis, null);
  assert.deepEqual(retry.studio_slugs, ['old-studio']);
  assert.equal(retry.series.title, 'Changed collection');
  const animeCount = await repo('Anime').count();
  await save(
    a,
    { creation_id: creationId, changes: { title: 'Repeat registration' } },
    409,
  );
  assert.equal(await repo('Anime').count(), animeCount);
  console.log(
    'PASS',
    provider,
    'same-field conflict, foreign-key rollback, retry, clear and duplicate protection',
  );
}

async function checkEpisodeFileSaves(session) {
  const animeRepo = repo('Anime');
  const target = await animeRepo.save({ title: 'Target season' });
  const other = await animeRepo.save({ title: 'Other season' });
  const endpoint = '/anime-admin/episodes';
  const original = 'https://t.me/ShioriUploadBot?start=get_10001';
  const replacement = 'https://t.me/ShioriUploadBot?start=get_10002';
  const add = (animeId) =>
    request(endpoint, {
      session,
      data: {
        anime_id: animeId,
        episode_number: 2,
        download_link: original,
        video_file_type: 'softsub',
      },
    });
  const counters = async () =>
    Promise.all(
      ['UserNotification', 'TelegramDmOutbox', 'ChannelPostDraft'].map((name) =>
        repo(name).count(),
      ),
    );
  const before = await counters();
  const unrelated = await add(other.id);
  const added = await add(target.id);
  assert.notEqual(added.id, unrelated.id);
  const episodeRepo = repo('AnimeEpisode');
  const empty = await episodeRepo.save({
    animeId: target.id,
    episodeNumber: 3,
    videoFileType: 'softsub',
  });
  await request(endpoint + '/' + empty.id, {
    session,
    method: 'PUT',
    data: { download_link: original },
  });
  const linked = await episodeRepo.findOneByOrFail({ id: empty.id });
  assert.equal(linked.animeId, target.id);
  assert.equal(Number(linked.episodeNumber), 3);
  assert.equal(linked.downloadLink, original);
  const previous = await episodeRepo.findOneByOrFail({ id: unrelated.id });
  assert.equal(
    (await episodeRepo.findOneByOrFail({ id: added.id })).animeId,
    target.id,
  );
  await request(endpoint + '/' + added.id, {
    session,
    method: 'PUT',
    data: { download_link: replacement },
  });
  const after = await episodeRepo.findOneByOrFail({ id: added.id });
  assert.equal(after.animeId, target.id);
  assert.equal(Number(after.episodeNumber), 2);
  assert.equal(after.downloadLink, replacement);
  assert.deepEqual(
    await episodeRepo.findOneByOrFail({ id: unrelated.id }),
    previous,
  );
  assert.deepEqual(await counters(), before);
  await db.query(
    "CREATE UNIQUE INDEX episodes_unique_per_anime_episode ON episodes (anime_id, episode_number, COALESCE(video_file_type, 'softsub'))",
  );
  const batch = await request(
    '/anime-admin/anime/' + target.id + '/episodes/batch',
    {
      session,
      data: {
        episodes: [
          {
            episode_number: 2,
            download_link: original,
            video_file_type: 'softsub',
          },
          {
            episode_number: 4,
            download_link: original,
            video_file_type: 'softsub',
          },
        ],
      },
    },
  );
  assert.equal(batch.skipped, 1);
  assert.equal(batch.inserted, 1);
  assert.equal(batch.items[0].episode_number, 4);
  assert.equal(batch.items[0].anime_id, target.id);
  assert.equal(
    (await episodeRepo.findOneByOrFail({ id: added.id })).downloadLink,
    replacement,
  );
  assert.deepEqual(await counters(), before);
  console.log(
    'PASS batch skips an occupied episode, registers the next and sends no notifications',
  );
  console.log(
    'PASS authenticated episode add/attach/replace, same-number decoy unchanged, no notifications, DMs or drafts',
  );
}

async function main() {
  await db.initialize();
  const existing = await db.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
  );
  assert.equal(existing.length, 0, 'Use a fresh disposable test database');
  await db.synchronize();
  const testingModule = await Test.createTestingModule({
    controllers: [AnimeAdminController, PortalAuthController],
    providers: [
      AnimeAdminService,
      PortalAuthService,
      PortalAuthGuard,
      PortalFullAdminGuard,
      { provide: DataSource, useValue: db },
      { provide: ChannelDraftsService, useValue: {} },
      ...Object.values(entities).map((entity) => ({
        provide: getRepositoryToken(entity),
        useValue: db.getRepository(entity),
      })),
    ],
  }).compile();

  app = testingModule.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.listen(0, '127.0.0.1');
  baseUrl = (await app.getUrl()) + '/api/v1';
  const a = await login(1);
  const b = await login(2);
  assert.notEqual(a, b);
  await save(undefined, { changes: { title: 'Unauthorized' } }, 401);
  assert.equal(await repo('Anime').count(), 0);

  await repo('AnimeGenre').save([{ slug: 'action' }, { slug: 'comedy' }]);
  await repo('AnimeStudio').save([
    { slug: 'old-studio', name: 'Old' },
    { slug: 'new-studio', name: 'New' },
  ]);
  await runCases(a, b, 'AniList', 1);
  await runCases(a, b, 'MAL', 2);
  await checkEpisodeFileSaves(a);
  console.log(
    'PASS 12 authenticated HTTP scenarios, with two distinct admin sessions',
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
    if (db.isInitialized) await db.destroy();
  });
