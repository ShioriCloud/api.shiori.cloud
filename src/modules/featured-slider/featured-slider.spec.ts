import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { Anime } from '../../entities/anime.entity';
import type { BotSetting } from '../../entities/bot-setting.entity';
import { AnimeCatalogService } from '../anime-catalog/anime-catalog.service';
import { UpdateFeaturedSliderDto } from '../home-admin/home-admin.dto';
import { FeaturedSliderService } from './featured-slider.service';
import {
  computeOrderedFeatured,
  computePublicFeatured,
  FEATURED_SLIDER_SETTING_KEY,
  FeaturedSliderConfig,
  getFeaturedSliderTab,
  parseStoredFeaturedSliderConfig,
} from './featured-slider.util';

const ID_1 = '11111111-1111-4111-8111-111111111101';
const ID_2 = '11111111-1111-4111-8111-111111111102';
const ID_3 = '11111111-1111-4111-8111-111111111103';
const ID_4 = '11111111-1111-4111-8111-111111111104';
const ID_NON_FEATURED = '11111111-1111-4111-8111-111111111105';
const ID_UNKNOWN = '99999999-9999-4999-8999-999999999999';

function makeAnime(overrides: Partial<Anime> & { id: string }): Anime {
  return {
    slug: `slug-${overrides.id.slice(-2)}`,
    title: `Title ${overrides.id.slice(-2)}`,
    titleRomaji: `Romaji ${overrides.id.slice(-2)}`,
    coverImage: `https://example.com/cover-${overrides.id.slice(-2)}.jpg`,
    featuredImage: `https://example.com/feat-${overrides.id.slice(-2)}.jpg`,
    synopsis: 'desc',
    format: 'TV',
    airingStatus: 'RELEASING',
    startDate: null,
    endDate: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    viewCount: 0,
    isFeatured: true,
    hardsubLanguage: 'fa',
    videoFileType: 'softsub',
    videoResolution: '1080p',
    videoEncode: 'x265_10bit',
    ...overrides,
  } as Anime;
}

function createInMemoryHarness(
  initialAnime: Anime[],
  initialSetting?: string | null,
) {
  const animeRows = initialAnime.map((row) => ({ ...row }));
  const settings = new Map<string, BotSetting>();
  if (initialSetting !== undefined && initialSetting !== null) {
    settings.set(FEATURED_SLIDER_SETTING_KEY, {
      key: FEATURED_SLIDER_SETTING_KEY,
      value: initialSetting,
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
  }

  const extractIdsFromIn = (where: unknown): string[] | null => {
    const cond = (where as { id?: { _value?: string[]; value?: string[] } })
      ?.id;
    if (!cond) return null;
    if (Array.isArray(cond._value)) return cond._value;
    if (Array.isArray(cond.value)) return cond.value;
    return null;
  };

  const settingsRepo = {
    findOne: jest.fn(async ({ where }: { where: { key: string } }) => {
      return settings.get(where.key) ?? null;
    }),
    save: jest.fn(async (row: BotSetting) => {
      settings.set(row.key, { ...row });
      return row;
    }),
  };

  const manager = {
    find: jest.fn(
      async (
        _entity: unknown,
        options: { where?: { isFeatured?: boolean } },
      ) => {
        if (options?.where?.isFeatured === true) {
          return animeRows.filter((a) => a.isFeatured);
        }
        return [...animeRows];
      },
    ),
    update: jest.fn(
      async (
        _entity: unknown,
        where: { id?: unknown },
        patch: Partial<Anime>,
      ) => {
        const ids = extractIdsFromIn(where);
        if (!ids) return;
        const set = new Set(ids);
        for (const row of animeRows) {
          if (set.has(row.id)) {
            Object.assign(row, patch);
          }
        }
      },
    ),
    save: jest.fn(async (_entity: unknown, row: BotSetting) => {
      settings.set(row.key, { ...row });
      return row;
    }),
  };

  const animeRepo = {
    find: jest.fn(
      async (options?: {
        where?: { isFeatured?: boolean; id?: unknown };
        order?: { createdAt?: 'ASC' | 'DESC' };
        take?: number;
      }) => {
        let rows = [...animeRows];
        if (options?.where?.isFeatured === true) {
          rows = rows.filter((a) => a.isFeatured);
        }
        const ids = extractIdsFromIn(options?.where);
        if (ids) {
          const set = new Set(ids);
          rows = rows.filter((a) => set.has(a.id));
        }
        if (options?.order?.createdAt === 'DESC') {
          rows.sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          );
        }
        if (options?.take && options.take > 0) {
          rows = rows.slice(0, options.take);
        }
        return rows;
      },
    ),
    manager: {
      transaction: jest.fn(
        async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      ),
    },
  };

  const featuredService = new FeaturedSliderService(
    settingsRepo as never,
    animeRepo as never,
  );

  const catalogService: AnimeCatalogService = Object.assign(
    Object.create(AnimeCatalogService.prototype),
    {
      animeRepo,
      featuredSliderService: featuredService,
      loadGenresForAnimeIds: jest.fn(async () => new Map()),
    },
  );

  return {
    animeRows,
    settings,
    settingsRepo,
    animeRepo,
    featuredService,
    catalogService,
  };
}

describe('featured-slider util', () => {
  const sample = [
    makeAnime({
      id: ID_1,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      startDate: '2025-10-01',
      viewCount: 50,
    }),
    makeAnime({
      id: ID_2,
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      startDate: null,
      viewCount: 200,
    }),
    makeAnime({
      id: ID_3,
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      startDate: '2026-04-01',
      viewCount: 200,
    }),
    makeAnime({
      id: ID_4,
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
      startDate: '2026-01-15',
      viewCount: 10,
    }),
  ];

  it('defensively falls back to default config on missing or malformed JSON', () => {
    expect(parseStoredFeaturedSliderConfig(null)).toEqual({
      sort_mode: 'newest',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    });
    expect(parseStoredFeaturedSliderConfig('{bad json')).toEqual({
      sort_mode: 'newest',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    });
    expect(parseStoredFeaturedSliderConfig('[]')).toEqual({
      sort_mode: 'newest',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    });
    expect(
      parseStoredFeaturedSliderConfig(
        JSON.stringify({
          sort_mode: 'invalid_mode',
          ordered_ids: [ID_1, '', ID_1, 123],
          pinned_ids: 'not-an-array',
          windows: {
            [ID_2]: { starts_at: 'not-a-date', ends_at: null },
            [ID_3]: { starts_at: '2026-12-01T00:00:00Z', ends_at: null },
          },
        }),
      ),
    ).toEqual({
      sort_mode: 'newest',
      ordered_ids: [ID_1],
      pinned_ids: [],
      windows: {
        [ID_3]: { starts_at: '2026-12-01T00:00:00.000Z', ends_at: null },
      },
    });
  });

  it('sorts by newest (createdAt DESC)', () => {
    const config: FeaturedSliderConfig = {
      sort_mode: 'newest',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    };
    expect(computeOrderedFeatured(sample, config).map((a) => a.id)).toEqual([
      ID_4,
      ID_2,
      ID_3,
      ID_1,
    ]);
  });

  it('sorts by popularity (viewCount DESC, tie createdAt DESC)', () => {
    const config: FeaturedSliderConfig = {
      sort_mode: 'popularity',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    };
    expect(computeOrderedFeatured(sample, config).map((a) => a.id)).toEqual([
      ID_2,
      ID_3,
      ID_1,
      ID_4,
    ]);
  });

  it('sorts by start_date DESC with nulls last', () => {
    const config: FeaturedSliderConfig = {
      sort_mode: 'start_date',
      ordered_ids: [],
      pinned_ids: [],
      windows: {},
    };
    expect(computeOrderedFeatured(sample, config).map((a) => a.id)).toEqual([
      ID_3,
      ID_4,
      ID_1,
      ID_2,
    ]);
  });

  it('applies manual order, ignores non-featured ids, and appends new featured by createdAt DESC', () => {
    const config: FeaturedSliderConfig = {
      sort_mode: 'manual',
      ordered_ids: [ID_1, ID_NON_FEATURED, ID_3],
      pinned_ids: [],
      windows: {},
    };
    const rows = [
      ...sample,
      makeAnime({ id: ID_NON_FEATURED, isFeatured: false }),
    ];
    expect(computeOrderedFeatured(rows, config).map((a) => a.id)).toEqual([
      ID_1,
      ID_3,
      ID_4,
      ID_2,
    ]);
  });

  it('keeps pinned anime first in listed order across all sort modes', () => {
    for (const sort_mode of [
      'newest',
      'popularity',
      'start_date',
      'manual',
    ] as const) {
      const config: FeaturedSliderConfig = {
        sort_mode,
        ordered_ids: [ID_2, ID_3, ID_1, ID_4],
        pinned_ids: [ID_4, ID_NON_FEATURED, ID_1],
        windows: {},
      };
      const result = computeOrderedFeatured(sample, config).map((a) => a.id);
      expect(result.slice(0, 2)).toEqual([ID_4, ID_1]);
    }
  });

  it('hides items outside their active window from public order', () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const config: FeaturedSliderConfig = {
      sort_mode: 'newest',
      ordered_ids: [],
      pinned_ids: [],
      windows: {
        [ID_4]: { starts_at: '2026-12-29T00:00:00.000Z', ends_at: null }, // future
        [ID_2]: { starts_at: null, ends_at: '2026-12-28T12:00:00.000Z' }, // ended (boundary)
        [ID_3]: {
          starts_at: '2026-12-01T00:00:00.000Z',
          ends_at: '2027-01-01T00:00:00.000Z',
        }, // active
      },
    };
    expect(computePublicFeatured(sample, config, now).map((a) => a.id)).toEqual(
      [ID_3, ID_1],
    );
  });

  it('classifies tabs matching mini-app rules', () => {
    expect(getFeaturedSliderTab('MOVIE')).toBe('movie');
    expect(getFeaturedSliderTab('movie')).toBe('movie');
    expect(getFeaturedSliderTab('ONA (CHINESE)')).toBe('donghua');
    expect(getFeaturedSliderTab('ona (chinese)')).toBe('donghua');
    expect(getFeaturedSliderTab('TV')).toBe('anime');
    expect(getFeaturedSliderTab('ONA')).toBe('anime');
    expect(getFeaturedSliderTab(null)).toBe('anime');
  });
});

describe('FeaturedSliderService & AnimeCatalogService.listFeatured', () => {
  const baseRows = () => [
    makeAnime({
      id: ID_1,
      format: 'TV',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      startDate: '2025-07-01',
      viewCount: 30,
    }),
    makeAnime({
      id: ID_2,
      format: 'MOVIE',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      startDate: '2026-02-01',
      viewCount: 300,
    }),
    makeAnime({
      id: ID_3,
      format: 'ONA (CHINESE)',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      startDate: null,
      viewCount: 150,
    }),
    makeAnime({
      id: ID_NON_FEATURED,
      format: 'TV',
      isFeatured: false,
      createdAt: new Date('2026-01-10T00:00:00.000Z'),
      viewCount: 999,
    }),
  ];

  it('keeps default listFeatured behavior unchanged when no config row exists', async () => {
    const { animeRepo, catalogService } = createInMemoryHarness(baseRows());
    const cards = await catalogService.listFeatured(2);
    expect(cards.map((c) => c.id)).toEqual([ID_2, ID_3]);
    expect(animeRepo.find).toHaveBeenCalledWith({
      where: { isFeatured: true },
      order: { createdAt: 'DESC' },
      take: 2,
    });
    expect(cards[0]).toMatchObject({
      id: ID_2,
      slug: 'slug-02',
      title: 'Title 02',
      isFeatured: true,
      format: 'MOVIE',
    });
  });

  it('applies config order, pins, windows, and limit=0 semantics in listFeatured', async () => {
    const now = Date.now();
    const futureIso = new Date(now + 86_400_000).toISOString();
    const config = JSON.stringify({
      sort_mode: 'manual',
      ordered_ids: [ID_1, ID_3, ID_2],
      pinned_ids: [ID_2],
      windows: {
        [ID_1]: { starts_at: futureIso, ends_at: null },
      },
    });
    const { catalogService } = createInMemoryHarness(baseRows(), config);

    const allCards = await catalogService.listFeatured(0);
    expect(allCards.map((c) => c.id)).toEqual([ID_2, ID_3]);

    const limited = await catalogService.listFeatured(1);
    expect(limited.map((c) => c.id)).toEqual([ID_2]);
  });

  it('returns full admin GET payload with hidden items included and null position', async () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const config = JSON.stringify({
      sort_mode: 'manual',
      ordered_ids: [ID_1, ID_3, ID_2],
      pinned_ids: [ID_2, ID_NON_FEATURED],
      windows: {
        [ID_1]: {
          starts_at: '2026-12-29T00:00:00.000Z',
          ends_at: null,
        },
      },
    });
    const { featuredService } = createInMemoryHarness(baseRows(), config);

    const state = await featuredService.getAdminState(now);
    expect(state.sort_mode).toBe('manual');
    expect(state.pinned_ids).toEqual([ID_2]);
    expect(state.items.map((i) => i.id)).toEqual([ID_2, ID_1, ID_3]);

    expect(state.items[0]).toEqual({
      id: ID_2,
      slug: 'slug-02',
      title: 'Title 02',
      title_romaji: 'Romaji 02',
      image: 'https://example.com/cover-02.jpg',
      featured_image: 'https://example.com/feat-02.jpg',
      format: 'MOVIE',
      airing_status: 'RELEASING',
      start_date: '2026-02-01',
      created_at: '2026-01-03T00:00:00.000Z',
      view_count: 300,
      is_featured: true,
      pinned: true,
      position: 1,
      starts_at: null,
      ends_at: null,
      hidden_by_window: false,
      tab: 'movie',
    });

    expect(state.items[1]).toMatchObject({
      id: ID_1,
      pinned: false,
      position: null,
      starts_at: '2026-12-29T00:00:00.000Z',
      ends_at: null,
      hidden_by_window: true,
      tab: 'anime',
    });

    expect(state.items[2]).toMatchObject({
      id: ID_3,
      pinned: false,
      position: 2,
      hidden_by_window: false,
      tab: 'donghua',
    });
  });

  it('updates membership via featured_ids in PUT and returns updated GET shape', async () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const { featuredService, animeRows } = createInMemoryHarness(baseRows());

    const result = await featuredService.updateAdminState(
      {
        sort_mode: 'manual',
        ordered_ids: [ID_NON_FEATURED, ID_2],
        pinned_ids: [ID_NON_FEATURED],
        featured_ids: [ID_NON_FEATURED, ID_2],
      },
      now,
    );

    expect(result.sort_mode).toBe('manual');
    expect(result.pinned_ids).toEqual([ID_NON_FEATURED]);
    expect(result.items.map((i) => i.id)).toEqual([ID_NON_FEATURED, ID_2]);
    expect(animeRows.find((a) => a.id === ID_NON_FEATURED)?.isFeatured).toBe(
      true,
    );
    expect(animeRows.find((a) => a.id === ID_1)?.isFeatured).toBe(false);
    expect(animeRows.find((a) => a.id === ID_3)?.isFeatured).toBe(false);
  });

  it('rejects unknown ids and invalid windows with BadRequestException', async () => {
    const { featuredService } = createInMemoryHarness(baseRows());

    await expect(
      featuredService.updateAdminState({ featured_ids: [ID_UNKNOWN] }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      featuredService.updateAdminState({ ordered_ids: ['not-a-uuid'] }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      featuredService.updateAdminState({
        windows: {
          [ID_1]: {
            starts_at: '2026-12-30T00:00:00Z',
            ends_at: '2026-12-29T00:00:00Z',
          },
        },
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      featuredService.updateAdminState({
        windows: {
          [ID_UNKNOWN]: {
            starts_at: '2026-12-29T00:00:00Z',
            ends_at: null,
          },
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('preserves windows keys under Nest ValidationPipe with whitelist=true', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const transformed = await pipe.transform(
      {
        sort_mode: 'popularity',
        ordered_ids: [ID_1, ID_2],
        pinned_ids: [ID_2],
        windows: {
          [ID_1]: { starts_at: '2026-12-29T00:00:00Z', ends_at: null },
        },
        featured_ids: [ID_1, ID_2],
        extra_unknown_field: 'should-be-stripped',
      },
      { type: 'body', metatype: UpdateFeaturedSliderDto },
    );

    expect(transformed).toEqual({
      sort_mode: 'popularity',
      ordered_ids: [ID_1, ID_2],
      pinned_ids: [ID_2],
      windows: {
        [ID_1]: { starts_at: '2026-12-29T00:00:00Z', ends_at: null },
      },
      featured_ids: [ID_1, ID_2],
    });
  });
});
