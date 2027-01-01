import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, EntitySchema } from 'typeorm';
import type { Anime, AnimeGenre, AnimeStudio } from '../../entities';
import { previewAniListAnime } from './anilist-preview';
import { anilistGraphqlRequest } from '../../common/external-score.util';
import { fetchMalScoreById } from '../../common/jikan.client';
import { PortalAuthService } from '../portal-auth/portal-auth.service';
import { ChannelDraftsService } from '../bot/channel-drafts.service';
import { AnimeAdminController } from './anime-admin.controller';
import { AnimeAdminService } from './anime-admin.service';

jest.mock('../../common/external-score.util', () => ({
  ...jest.requireActual('../../common/external-score.util'),
  anilistGraphqlRequest: jest.fn(),
}));
jest.mock('../../common/jikan.client', () => ({
  fetchMalScoreById: jest.fn(),
}));

const graph = jest.mocked(anilistGraphqlRequest);
const mal = jest.mocked(fetchMalScoreById);

// Mirrors the existing opt-in, loopback-only integration test environment.
(process.env.SHIORI_REVIEW_PG_TEST === '1' ? it : it.skip)(
  'executes both previews in a PostgreSQL read-only transaction',
  async () => {
    const { withIsolatedPostgres } = await import('../../../scripts/test-automation-pg');
    await withIsolatedPostgres(async ({ options }) => {
      if (options.type !== 'postgres' || options.host !== '127.0.0.1') throw Error('Expected isolated database');
      const { host, port, username, password, database } = options;
      const db = new DataSource({
        type: 'postgres',
        host, port, username, password, database,
        entities: [
          new EntitySchema({
            name: 'PreviewAnime',
            tableName: 'preview_anime',
            columns: {
              id: { type: String, primary: true },
              title: { type: String },
              slug: { type: String },
              anilistId: { type: Number },
              malId: { type: Number },
            },
          }),
          new EntitySchema({
            name: 'PreviewGenre',
            tableName: 'preview_genre',
            columns: {
              slug: { type: String, primary: true },
              nameFa: { type: String },
              nameEn: { type: String },
            },
          }),
          new EntitySchema({
            name: 'PreviewStudio',
            tableName: 'preview_studio',
            columns: {
              slug: { type: String, primary: true },
              name: { type: String },
            },
          }),
        ],
      });
      await db.initialize();
      const runner = db.createQueryRunner();
      try {
        await runner.connect();
        // Session-local views only. No real tables, migrations or catalog inserts.
        await runner.query(
          `CREATE TEMP VIEW preview_anime AS SELECT 'local' AS id, 'Custom' AS title, 'my-slug' AS slug, 209872 AS "anilistId", 63801 AS "malId"`,
        );
        await runner.query(
          `CREATE TEMP VIEW preview_genre AS SELECT 'action' AS slug, 'اکشن' AS "nameFa", 'Action' AS "nameEn"`,
        );
        await runner.query(
          `CREATE TEMP VIEW preview_studio AS SELECT 'mappa' AS slug, 'MAPPA' AS name`,
        );
        await runner.startTransaction();
        await runner.query('SET TRANSACTION READ ONLY');
        const catalog = {
          anime: runner.manager.getRepository<Anime>('PreviewAnime'),
          genres: runner.manager.getRepository<AnimeGenre>('PreviewGenre'),
          studios: runner.manager.getRepository<AnimeStudio>('PreviewStudio'),
        };
        graph.mockResolvedValue(
          data({ ...fixture, status: 'FINISHED', nextAiringEpisode: null }),
        );
        mal.mockResolvedValue(null);
        const result = await previewAniListAnime(209872, catalog);
        expect(
          await previewAniListAnime('https://anilist.co/anime/209872/', catalog),
        ).toEqual(result);
        expect(result.fields).toMatchObject({
          slug: 'my-slug',
          studio_slugs: ['mappa'],
          genre_slugs: ['action'],
        });
        expect(result.genres.unmatched).toEqual(['Comedy', 'Romance']);
        expect(result.existing).toEqual([
          { id: 'local', title: 'Custom', slug: 'my-slug' },
        ]);
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
        await db.destroy();
      }
    });
  },
  60000,
);
const fixture = {
  id: 209872,
  idMal: 63801,
  type: 'ANIME',
  title: { english: 'Ranma1/2 Season 3', romaji: 'Ranma 1/2 3rd Season' },
  description: 'Story<br>Text',
  format: 'TV',
  status: 'RELEASING',
  season: 'FALL',
  seasonYear: 2026,
  startDate: { year: 2026, month: 10, day: 4 },
  endDate: { year: 2026, month: 12, day: 20 },
  episodes: 12,
  averageScore: 79,
  genres: ['Action', 'Comedy', 'Romance'],
  studios: { nodes: [{ name: 'MAPPA' }, null] },
  nextAiringEpisode: {
    episode: 10,
    airingAt: Date.parse('2032-01-02T21:15:00Z') / 1000,
  },
};
const data = (Media: unknown) => ({
  ok: true,
  status: 200,
  json: { data: { Media } },
});
const path = '/api/v1/anime-admin/anilist/preview';

describe('AniList admin preview (read only)', () => {
  let app: INestApplication;
  const animeRepo = { find: jest.fn() };
  const genreRepo = { find: jest.fn() };
  const studioRepo = { find: jest.fn() };
  const preview = (input: unknown) =>
    request(app.getHttpServer())
      .post(path)
      .set('x-portal-token', 'staff')
      .send({ input });
  beforeAll(async () => {
    // Only find is provided. Calls to a write operation or a different repository must fail.
    const svc = Object.assign(Object.create(AnimeAdminService.prototype), {
      animeRepo,
      genreRepo,
      studioRepo,
    });
    const mod = await Test.createTestingModule({
      controllers: [AnimeAdminController],
      providers: [
        { provide: AnimeAdminService, useValue: svc },
        { provide: ChannelDraftsService, useValue: {} },
        {
          provide: PortalAuthService,
          useValue: {
            verifySession: async (token: string) =>
              token === 'staff' ? { role: 'admin', user_id: 1 } : null,
          },
        },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    graph.mockResolvedValue(data(fixture));
    mal.mockResolvedValue(7.9);
    animeRepo.find.mockResolvedValue([]);
    genreRepo.find.mockResolvedValue([
      { slug: 'action', nameFa: 'اکشن' },
      { slug: 'fun', nameEn: 'Comedy' },
    ]);
    studioRepo.find.mockResolvedValue([{ slug: 'mappa', name: 'Mappa' }]);
  });

  it('protects the endpoint and rejects non-anime URLs before any lookup', async () => {
    await request(app.getHttpServer())
      .post(path)
      .send({ input: 209872 })
      .expect(401);
    for (const input of [
      0,
      -1,
      1.5,
      2147483648,
      {},
      null,
      '',
      '123abc',
      'https://anilist.co/manga/1',
      'https://anilist.co.evil.org/anime/1',
      'https://anilist.co@evil.org/anime/1',
    ]) {
      await preview(input).expect(400);
    }
    expect(graph).not.toHaveBeenCalled();
    expect(animeRepo.find).not.toHaveBeenCalled();
  });
  it('returns the same suggestions for an ID or URL and only reads the catalog', async () => {
    const { body } = await preview(209872).expect(200);
    for (const input of [
      '۲۰۹۸۷۲',
      'https://anilist.co/anime/209872/Ranma-12/?x=1#info',
      'anilist.co/anime/209872',
    ]) {
      expect((await preview(input).expect(200)).body).toEqual(body);
    }
    expect(graph).toHaveBeenCalledWith(
      expect.stringContaining('type: ANIME'),
      { id: 209872 },
      expect.objectContaining({ singleAttempt: true }),
    );
    expect(mal).toHaveBeenCalledWith(63801, expect.anything());
    expect(body.fields).toEqual({
      anilist_id: 209872,
      mal_id: 63801,
      title: 'Ranma1/2 Season 3',
      title_romaji: 'Ranma 1/2 3rd Season',
      slug: 'ranma-1-2-3rd-season',
      synopsis: 'Story\nText',
      format: 'TV',
      season: 'FALL',
      year: 2026,
      airing_status: 'RELEASING',
      episodes_count: 12,
      start_date: '2026-10-04',
      end_date: '2026-12-20',
      airing_weekday: 'شنبه',
      airing_time: '00:45',
      average_score: 79,
      mal_score: 7.9,
      genre_slugs: ['action', 'fun'],
      studio_slugs: ['mappa'],
    });
    expect(body.genres.unmatched).toEqual(['Romance']);
    expect(body.existing).toEqual([]);
    for (const repo of [animeRepo, genreRepo, studioRepo])
      expect(repo.find).toHaveBeenCalledTimes(4);
  });
  it('keeps custom slugs and does not guess ambiguous catalog links', async () => {
    animeRepo.find.mockResolvedValue([
      { id: 'a', title: 'Local', slug: 'local', anilistId: 209872 },
    ]);
    studioRepo.find.mockResolvedValue([
      { name: 'Mappa', slug: 'one' },
      { name: 'MAPPA', slug: 'two' },
    ]);
    const { body } = await preview(209872).expect(200);
    expect(body.existing).toEqual([{ id: 'a', slug: 'local', title: 'Local' }]);
    expect(body.fields.slug).toBe('local');
    expect(body.fields.studio_slugs).toEqual([]);
    expect(body.studios.ambiguous).toEqual(['MAPPA']);
  });
  it.each([[209872, '63801'], ['209872', 63801], ['209872', '63801']])(
    'returns the same record for creation and editing with IDs %p and %p',
    async (anilistId, malId) => {
      animeRepo.find.mockResolvedValue([{ id: 'a', slug: 'ranma-12-s3', anilistId, malId }]);
      const { body } = await preview(209872).expect(200);
      expect(body.existing).toEqual([{ id: 'a', slug: 'ranma-12-s3' }]);
      expect(body.identity_conflict).toBe(false);
      expect(body.fields.slug).toBe('ranma-12-s3');
    },
  );
  it('keeps a genuine mismatch on a single record blocked', async () => {
    animeRepo.find.mockResolvedValue([{ id: 'a', anilistId: '209872', malId: '111' }]);
    const { body } = await preview(209872).expect(200);
    expect(body.identity_conflict).toBe(true);
    expect(body.fields.slug).toBeNull();
  });
  it('flags conflicting external identities and slug collisions', async () => {
    animeRepo.find.mockResolvedValueOnce([{ slug: 'ranma-1-2-3rd-season' }]);
    expect((await preview(209872)).body.fields.slug).toBe(
      'ranma-1-2-3rd-season-209872',
    );
    animeRepo.find.mockResolvedValue([
      { id: 'a', anilistId: 209872 },
      { id: 'b', malId: 63801 },
    ]);
    const { body } = await preview(209872).expect(200);
    expect(body.identity_conflict).toBe(true);
    expect(body.fields.slug).toBeNull();
  });
  it('never fabricates missing dates, episode count or MAL score', async () => {
    graph.mockResolvedValue(
      data({
        ...fixture,
        idMal: null,
        title: { romaji: 'Test' },
        episodes: null,
        startDate: { year: 2026 },
        endDate: { year: 2026, month: 2, day: 29 },
        status: 'FINISHED',
        format: 'TV_SHORT',
      }),
    );
    const { body } = await preview(209872).expect(200);
    expect(body.fields).toMatchObject({
      title: 'Test',
      mal_id: null,
      mal_score: null,
      start_date: null,
      end_date: null,
      airing_time: null,
      episodes_count: null,
      format: 'TV',
    });
    expect(mal).not.toHaveBeenCalled();
  });
  it('tolerates a MAL outage and a missing next airing', async () => {
    mal.mockRejectedValueOnce(Error('timeout'));
    graph.mockResolvedValue(data({ ...fixture, nextAiringEpisode: null }));
    const { body } = await preview(209872).expect(200);
    expect(body.fields.mal_score).toBeNull();
    expect(body.warnings).toEqual(
      expect.arrayContaining(['mal_score_unavailable', 'airing_unavailable']),
    );
  });
  it('handles provider errors without local changes or leaking upstream messages', async () => {
    for (const status of [429, 404, 503]) {
      graph.mockResolvedValueOnce({
        ok: false,
        status,
        json: null,
        error: 'private upstream details',
      });
      const res = await preview(209872).expect(status);
      expect(res.text).not.toContain('private upstream');
    }
    graph.mockResolvedValueOnce(data(null));
    await preview(209872).expect(404);
    graph.mockResolvedValueOnce(data({ ...fixture, type: 'MANGA' }));
    await preview(209872).expect(503);
    expect(animeRepo.find).not.toHaveBeenCalled();
  });
});
