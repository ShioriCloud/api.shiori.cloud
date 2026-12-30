import { AutomationService } from './automation.service';

describe('AutomationService list enrichments', () => {
  const makeService = (overrides: Record<string, unknown> = {}) =>
    Object.assign(
      Object.create(AutomationService.prototype),
      overrides,
    ) as AutomationService;

  it('includes anime_poster_url and title fallback in config and job DTOs', () => {
    const svc = makeService() as unknown as {
      toConfigDto: (c: unknown, a: unknown) => Record<string, unknown>;
      toJobDto: (j: unknown, a: unknown) => Record<string, unknown>;
    };

    const anime = {
      id: 'a-1',
      title: null,
      titleRomaji: 'Sousou no Frieren',
      slug: 'frieren',
      coverImage: '/api/v1/media/serve/frieren.jpg',
      featuredImage: null,
    };

    const cfg = svc.toConfigDto(
      {
        id: 'c-1',
        animeId: 'a-1',
        status: 'active',
        triggerMode: 'subtitle',
        newEpisodeTriggerEnabled: true,
      },
      anime,
    );
    expect(cfg.anime_title).toBe('Sousou no Frieren');
    expect(cfg.anime_poster_url).toBe('/api/v1/media/serve/frieren.jpg');

    const job = svc.toJobDto(
      {
        id: 'j-1',
        animeId: 'a-1',
        episodeNumber: 14,
        state: 'AWAITING_APPROVAL',
        progress: { publication: { id: 'p-1', phase: 'ready' } },
      },
      anime,
    );
    expect(job.anime_title).toBe('Sousou no Frieren');
    expect(job.anime_poster_url).toBe('/api/v1/media/serve/frieren.jpg');
    expect(
      (job.progress as { publication: { target_label: string } }).publication
        .target_label,
    ).toBe('کانال اصلی');
  });

  it('preserves explicit publication.target_label and falls back to channel id when present', () => {
    const svc = makeService() as unknown as {
      toJobDto: (
        j: unknown,
        a: unknown,
      ) => { progress: { publication: { target_label: string } } };
    };

    const withChannel = svc.toJobDto(
      {
        id: 'j-2',
        animeId: 'a-1',
        episodeNumber: 2,
        state: 'AWAITING_APPROVAL',
        progress: {
          publication: { id: 'p-2', phase: 'ready', channel: '-1001234567890' },
        },
      },
      null,
    );
    expect(withChannel.progress.publication.target_label).toBe(
      'کانال اصلی (-1001234567890)',
    );

    const withExplicit = svc.toJobDto(
      {
        id: 'j-3',
        animeId: 'a-1',
        episodeNumber: 3,
        state: 'AWAITING_APPROVAL',
        progress: {
          publication: {
            id: 'p-3',
            phase: 'ready',
            target_label: '@ShioriAnime',
          },
        },
      },
      null,
    );
    expect(withExplicit.progress.publication.target_label).toBe('@ShioriAnime');
  });

  it('returns status counts alongside listJobs items', async () => {
    const listQb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([
        [
          {
            id: 'j-1',
            animeId: 'a-1',
            episodeNumber: 5,
            state: 'AWAITING_APPROVAL',
            progress: { publication: { id: 'p-1', phase: 'ready' } },
            anime: {
              id: 'a-1',
              title: 'فریرن',
              slug: 'frieren',
              coverImage: '/poster.jpg',
            },
          },
        ],
        1,
      ]),
    };

    const countsQb = {
      leftJoin: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({
        all: '12',
        active: '7',
        attention: '4',
        awaiting_approval: '2',
        running: '3',
        failed: '1',
        published: '5',
      }),
    };

    let callIdx = 0;
    const svc = makeService({
      jobRepo: {
        createQueryBuilder: jest.fn(() =>
          callIdx++ === 0 ? listQb : countsQb,
        ),
      },
    });

    const res = await svc.listJobs({ scope: 'active', limit: 10, offset: 0 });
    expect(res.total).toBe(1);
    expect(res.items[0].anime_poster_url).toBe('/poster.jpg');
    expect(res.counts).toEqual({
      all: 12,
      active: 7,
      attention: 4,
      awaiting_approval: 2,
      running: 3,
      failed: 1,
      published: 5,
    });
  });
});
