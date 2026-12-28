import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { isUuid } from '../../common/uuid.util';
import { Anime } from '../../entities/anime.entity';
import { BotSetting } from '../../entities/bot-setting.entity';
import {
  computeOrderedFeatured,
  dedupeIds,
  FEATURED_SLIDER_SETTING_KEY,
  FeaturedSliderAdminItem,
  FeaturedSliderAdminResponse,
  FeaturedSliderConfig,
  FeaturedSliderSortMode,
  FeaturedSliderWindow,
  getFeaturedSliderTab,
  isHiddenByWindow,
  isPlainObject,
  isValidSortMode,
  parseIsoTimestamp,
  parseStoredFeaturedSliderConfig,
} from './featured-slider.util';

export type UpdateFeaturedSliderInput = {
  sort_mode?: FeaturedSliderSortMode;
  ordered_ids?: string[];
  pinned_ids?: string[];
  windows?: Record<string, unknown>;
  featured_ids?: string[];
};

@Injectable()
export class FeaturedSliderService {
  constructor(
    @InjectRepository(BotSetting)
    private readonly settingsRepo: Repository<BotSetting>,
    @InjectRepository(Anime)
    private readonly animeRepo: Repository<Anime>,
  ) {}

  async loadConfig(): Promise<FeaturedSliderConfig> {
    const row = await this.settingsRepo.findOne({
      where: { key: FEATURED_SLIDER_SETTING_KEY },
    });
    return parseStoredFeaturedSliderConfig(row?.value);
  }

  async getAdminState(
    now: Date = new Date(),
  ): Promise<FeaturedSliderAdminResponse> {
    const [config, featuredRows] = await Promise.all([
      this.loadConfig(),
      this.animeRepo.find({
        where: { isFeatured: true },
        order: { createdAt: 'DESC' },
      }),
    ]);

    const featuredIdSet = new Set(featuredRows.map((row) => row.id));
    const ordered = computeOrderedFeatured(featuredRows, config);
    const pinnedSet = new Set(
      dedupeIds(config.pinned_ids).filter((id) => featuredIdSet.has(id)),
    );

    let publicPosition = 0;
    const items: FeaturedSliderAdminItem[] = ordered.map((anime) => {
      const window = config.windows[anime.id];
      const hidden = isHiddenByWindow(window, now);
      const position = hidden ? null : ++publicPosition;
      return {
        id: anime.id,
        slug: anime.slug ?? null,
        title: anime.title,
        title_romaji: anime.titleRomaji ?? null,
        image: anime.coverImage ?? '',
        featured_image: anime.featuredImage ?? null,
        format: anime.format ?? null,
        airing_status: anime.airingStatus ?? null,
        start_date: anime.startDate ?? null,
        created_at:
          anime.createdAt instanceof Date
            ? anime.createdAt.toISOString()
            : anime.createdAt
              ? String(anime.createdAt)
              : null,
        view_count: Number(anime.viewCount) || 0,
        is_featured: Boolean(anime.isFeatured),
        pinned: pinnedSet.has(anime.id),
        position,
        starts_at: window?.starts_at ?? null,
        ends_at: window?.ends_at ?? null,
        hidden_by_window: hidden,
        tab: getFeaturedSliderTab(anime.format),
      };
    });

    const activePinnedIds = dedupeIds(config.pinned_ids).filter((id) =>
      featuredIdSet.has(id),
    );

    return {
      sort_mode: config.sort_mode,
      pinned_ids: activePinnedIds,
      items,
    };
  }

  async updateAdminState(
    input: UpdateFeaturedSliderInput,
    now: Date = new Date(),
  ): Promise<FeaturedSliderAdminResponse> {
    const current = await this.loadConfig();

    let nextSortMode = current.sort_mode;
    if (input.sort_mode !== undefined) {
      if (!isValidSortMode(input.sort_mode)) {
        throw new BadRequestException('sort_mode نامعتبر است');
      }
      nextSortMode = input.sort_mode;
    }

    const referencedIds = new Set<string>();

    let nextOrderedIds = current.ordered_ids;
    if (input.ordered_ids !== undefined) {
      nextOrderedIds = dedupeIds(input.ordered_ids);
      nextOrderedIds.forEach((id) => referencedIds.add(id));
    }

    let nextPinnedIds = current.pinned_ids;
    if (input.pinned_ids !== undefined) {
      nextPinnedIds = dedupeIds(input.pinned_ids);
      nextPinnedIds.forEach((id) => referencedIds.add(id));
    }

    let nextWindows = current.windows;
    if (input.windows !== undefined) {
      nextWindows = this.validateAndNormalizeWindows(input.windows);
      Object.keys(nextWindows).forEach((id) => referencedIds.add(id));
      Object.keys(input.windows).forEach((id) => {
        const trimmed = id.trim();
        if (trimmed) referencedIds.add(trimmed);
      });
    }

    let nextFeaturedIds: string[] | undefined;
    if (input.featured_ids !== undefined) {
      nextFeaturedIds = dedupeIds(input.featured_ids);
      nextFeaturedIds.forEach((id) => referencedIds.add(id));
    }

    await this.assertKnownAnimeIds([...referencedIds]);

    const nextConfig: FeaturedSliderConfig = {
      sort_mode: nextSortMode,
      ordered_ids: nextOrderedIds,
      pinned_ids: nextPinnedIds,
      windows: nextWindows,
    };

    const serialized = JSON.stringify(nextConfig);

    if (nextFeaturedIds !== undefined) {
      const targetSet = new Set(nextFeaturedIds);
      await this.animeRepo.manager.transaction(async (manager) => {
        const currentFeatured = await manager.find(Anime, {
          where: { isFeatured: true },
          select: { id: true },
        });
        const currentFeaturedSet = new Set(currentFeatured.map((a) => a.id));

        const toEnable = nextFeaturedIds.filter(
          (id) => !currentFeaturedSet.has(id),
        );
        const toDisable = currentFeatured
          .map((a) => a.id)
          .filter((id) => !targetSet.has(id));

        if (toEnable.length > 0) {
          await manager.update(
            Anime,
            { id: In(toEnable) },
            { isFeatured: true },
          );
        }
        if (toDisable.length > 0) {
          await manager.update(
            Anime,
            { id: In(toDisable) },
            { isFeatured: false },
          );
        }

        await manager.save(BotSetting, {
          key: FEATURED_SLIDER_SETTING_KEY,
          value: serialized,
          updatedAt: now,
        });
      });
    } else {
      await this.settingsRepo.save({
        key: FEATURED_SLIDER_SETTING_KEY,
        value: serialized,
        updatedAt: now,
      });
    }

    return this.getAdminState(now);
  }

  private validateAndNormalizeWindows(
    raw: Record<string, unknown>,
  ): Record<string, FeaturedSliderWindow> {
    if (!isPlainObject(raw)) {
      throw new BadRequestException('windows باید یک آبجکت باشد');
    }

    const normalized: Record<string, FeaturedSliderWindow> = {};
    for (const [rawId, rawWindow] of Object.entries(raw)) {
      const id = rawId.trim();
      if (!id || !isUuid(id)) {
        throw new BadRequestException(`شناسه انیمه نامعتبر است: ${rawId}`);
      }
      if (!isPlainObject(rawWindow)) {
        throw new BadRequestException(
          `بازه زمانی برای انیمه ${id} باید یک آبجکت باشد`,
        );
      }

      const starts_at = this.parseWindowBound(
        rawWindow.starts_at,
        'starts_at',
        id,
      );
      const ends_at = this.parseWindowBound(rawWindow.ends_at, 'ends_at', id);

      if (
        starts_at &&
        ends_at &&
        Date.parse(starts_at) >= Date.parse(ends_at)
      ) {
        throw new BadRequestException(
          `بازه زمانی نامعتبر برای انیمه ${id}: starts_at باید قبل از ends_at باشد`,
        );
      }

      if (starts_at || ends_at) {
        normalized[id] = { starts_at, ends_at };
      }
    }

    return normalized;
  }

  private parseWindowBound(
    raw: unknown,
    field: 'starts_at' | 'ends_at',
    animeId: string,
  ): string | null {
    if (raw === null || raw === undefined || raw === '') {
      return null;
    }
    const parsed = parseIsoTimestamp(raw);
    if (!parsed) {
      throw new BadRequestException(
        `مقدار ${field} برای انیمه ${animeId} باید تاریخ ISO معتبر باشد`,
      );
    }
    return parsed;
  }

  private async assertKnownAnimeIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    const invalid = ids.filter((id) => !isUuid(id));
    if (invalid.length > 0) {
      throw new BadRequestException(
        `شناسه انیمه نامعتبر است: ${invalid.join(', ')}`,
      );
    }

    const found = await this.animeRepo.find({
      where: { id: In(ids) },
      select: { id: true },
    });
    const foundSet = new Set(found.map((a) => a.id));
    const missing = ids.filter((id) => !foundSet.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        `انیمه با شناسه زیر یافت نشد: ${missing.join(', ')}`,
      );
    }
  }
}
