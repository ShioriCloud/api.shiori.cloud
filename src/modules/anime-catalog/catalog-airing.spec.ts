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
    getMany: async () => [anime],
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: async () => [{ animeId: 'a', maxEpisode: '1' }],
  };
  const repo = { createQueryBuilder: () => qb };
  const service: AnimeCatalogService = Object.assign(
    Object.create(AnimeCatalogService.prototype),
    {
      animeRepo: repo,
      episodeRepo: repo,
      loadGenresForAnimeIds: async () => new Map(),
      logger: { warn: jest.fn() },
    },
  );
  const airingAt = Date.parse('2026-09-20T21:00Z') / 1000;
  const network = jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(
      Response.json({
        data: {
          Page: {
            media: [{ id: 42, nextAiringEpisode: { episode: 2, airingAt } }],
          },
        },
      }),
    );
  const read = async () => (await service.listShioriAiringSchedule()).schedule;
  try {
    expect((await read())['دوشنبه'][0]).toMatchObject({
      episode: '2',
      time: '۰۰:۳۰',
      airing_at: airingAt,
    });
    anime.nextAiringDate = '2026-09-26';
    expect((await read())['شنبه'][0]).toMatchObject({
      episode: '2',
      airing_at: Date.parse('2026-09-26T18:30Z') / 1000,
    });
    expect(network).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(61000);
    network.mockRejectedValue(new Error('offline'));
    anime.nextAiringDate = null;
    anime.episodesCount = 12;
    expect((await read())['شنبه'][0]).toMatchObject({ episode: '3' });
    expect(network).toHaveBeenCalledTimes(2);
  } finally {
    network.mockRestore();
    jest.useRealTimers();
  }
});
