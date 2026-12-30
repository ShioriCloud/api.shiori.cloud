import { AnimeAdminService } from './anime-admin.service';

type Call = { sql: string; params?: Record<string, unknown> };

function makeQb(calls: Call[], orderCalls: Array<[string, string]>) {
  const qb: Record<string, jest.Mock> = {
    andWhere: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push({ sql, params });
      return qb;
    }),
    where: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push({ sql, params });
      return qb;
    }),
    orderBy: jest.fn((expr: string, dir: string) => {
      orderCalls.push([expr, dir]);
      return qb;
    }),
    addOrderBy: jest.fn(() => qb),
    skip: jest.fn(() => qb),
    take: jest.fn(() => qb),
    getManyAndCount: jest.fn(async () => [[], 0]),
    getMany: jest.fn(async () => []),
  };
  return qb;
}

function makeService(qb: ReturnType<typeof makeQb>) {
  const genreRepo = {
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn(async () => ({ id: 'g-1', slug: 'action' })),
    remove: jest.fn(async () => undefined),
  };
  const studioRepo = {
    findOne: jest.fn(async () => ({ id: 's-1', slug: 'mappa' })),
    remove: jest.fn(async () => undefined),
  };
  const translatorRepo = {
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn(async () => ({ id: 't-1', slug: 'aria' })),
    remove: jest.fn(async () => undefined),
  };
  const genreLinkRepo = { count: jest.fn(async () => 12) };
  const studioLinkRepo = { count: jest.fn(async () => 7) };
  const translatorLinkRepo = { count: jest.fn(async () => 4) };

  const service: AnimeAdminService = Object.assign(
    Object.create(AnimeAdminService.prototype),
    {
      genreRepo,
      studioRepo,
      translatorRepo,
      genreLinkRepo,
      studioLinkRepo,
      translatorLinkRepo,
      genreListSummary: jest.fn(async () => ({
        total: 10,
        withFa: 9,
        withEn: 10,
        withoutImage: 2,
      })),
      translatorListSummary: jest.fn(async () => ({
        total: 5,
        active: 4,
        anime: 20,
        episodes: 200,
      })),
      translatorLinkCounts: jest.fn(async () => ({
        animeCountByTranslator: new Map(),
        episodeCountByTranslator: new Map(),
      })),
    },
  );
  return { service, genreRepo, studioRepo, translatorRepo };
}

describe('AnimeAdminService taxonomy filters, sorting, and delete counts', () => {
  it('filters genres without an image and sorts by anime_count', async () => {
    const calls: Call[] = [];
    const orders: Array<[string, string]> = [];
    const qb = makeQb(calls, orders);
    const { service } = makeService(qb);

    await service.listGenres({
      page: 1,
      limit: 10,
      image: 'missing',
      sortBy: 'anime_count',
      sortOrder: 'DESC',
    });

    expect(calls.some((c) => c.sql.includes('image_url IS NULL'))).toBe(true);
    expect(orders[0][0]).toContain('FROM anime_genres');
    expect(orders[0][1]).toBe('DESC');
  });

  it('filters translators by active and inactive status', async () => {
    const calls: Call[] = [];
    const orders: Array<[string, string]> = [];
    const qb = makeQb(calls, orders);
    const { service } = makeService(qb);

    await service.listTranslators({
      page: 1,
      limit: 10,
      status: 'inactive',
    });

    expect(calls).toContainEqual({
      sql: 't.isActive = :isActive',
      params: { isActive: false },
    });
  });

  it('returns unlinked_anime_count on deleteGenre, deleteStudio, and deleteTranslator', async () => {
    const qb = makeQb([], []);
    const { service } = makeService(qb);

    await expect(service.deleteGenre({ id: 'g-1' })).resolves.toEqual({
      unlinked_anime_count: 12,
    });
    await expect(service.deleteStudio('s-1')).resolves.toEqual({
      unlinked_anime_count: 7,
    });
    await expect(service.deleteTranslator('t-1')).resolves.toEqual({
      unlinked_anime_count: 4,
    });
  });
});
