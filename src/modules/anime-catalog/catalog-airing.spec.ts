import { AnimeCatalogService } from './anime-catalog.service';

it('uses Tehran live slots, honors delayed finales over cached data and falls back offline', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-09-20T06:30Z'));
  const anime = {
    id: 'a',
    title: 'Synthetic',
    format: 'TV',
    anilistId: 42,
    airingStatus: 'RELEASING',
    airingTime: '22:00',
    airingWeekday: 'شنبه',
    startDate: '2026-09-12',
    episodesCount: 2,
    nextAiringDate: null as string | null,
  };
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: async () => [
      anime,
      { ...anime, id: 'b', anilistId: 43, format: 'TV' },
    ],
  };
  const empty = { find: async () => [] };
  const repo = { findOne: async () => anime, createQueryBuilder: () => qb };
  const service: AnimeCatalogService = Object.assign(
    Object.create(AnimeCatalogService.prototype),
    {
      animeRepo: repo,
      catalogCache: new Map(),
      subtitleRepo: empty,
      subtitlePackRepo: empty,
      translatorLinkRepo: empty,
      studioLinkRepo: empty,
      seriesMemberRepo: { findOne: async () => null },
      getAverageEpisodeSizeBytes: async () => null,
      toCard: () => ({}),
      episodeRepo: {
        ...empty,
        createQueryBuilder: () => {
          throw new Error('Schedule must not query uploads');
        },
      },
      loadGenresForAnimeIds: async () => new Map(),
      logger: { warn: jest.fn() },
    },
  );
  const airingAt = Date.parse('2026-09-20T21:00Z') / 1000;
  const network = jest.spyOn(global, 'fetch').mockResolvedValue(
    Response.json({
      data: {
        Page: {
          media: [{ id: 42, nextAiringEpisode: { episode: 2, airingAt } }],
        },
      },
    }),
  );
  const read = async () => (await service.listShioriAiringSchedule()).schedule;
  const checkDetail = async (day: string) => {
    const item = (await read())[day][0];
    expect((await service.getById('synthetic')).next_airing).toEqual({
      episode: Number(item.episode),
      airing_at: item.airing_at,
    });
  };
  try {
    expect((await read())['دوشنبه'][0]).toMatchObject({
      episode: '2',
      time: '۰۰:۳۰',
      airing_at: airingAt,
    });
    await checkDetail('دوشنبه');
    anime.nextAiringDate = '2026-09-26';
    expect((await read())['شنبه'][0]).toMatchObject({
      episode: '2',
      airing_at: Date.parse('2026-09-26T18:30Z') / 1000,
    });
    await checkDetail('شنبه');
    expect(network).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(61000);
    network.mockRejectedValue(new Error('offline'));
    anime.nextAiringDate = null;
    anime.episodesCount = 12;
    expect((await read())['شنبه'][0]).toMatchObject({ episode: '3' });
    await checkDetail('شنبه');
    expect(network).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(61000);
    network.mockImplementation(async (_url, init) => {
      const {
        variables: { ids },
      } = JSON.parse(String(init?.body));
      return Response.json({
        data: {
          Page: {
            media: ids.includes(42)
              ? [{ id: 42, nextAiringEpisode: { episode: 2, airingAt } }]
              : [],
          },
        },
      });
    });
    expect((await service.getById('synthetic')).next_airing).toEqual({
      episode: 2,
      airing_at: airingAt,
    });
    await checkDetail('دوشنبه');
    expect(
      network.mock.calls
        .slice(2)
        .map(([, init]) => JSON.parse(String(init?.body)).variables.ids),
    ).toEqual([[42], [43]]);
  } finally {
    network.mockRestore();
    jest.useRealTimers();
  }
});
