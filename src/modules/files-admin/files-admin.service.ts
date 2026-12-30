import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import {
  BotFile,
  BotFileDownloadEvent,
  FilePack,
  FilePackItem,
  Anime,
  AnimeEpisode,
  AnimeSubtitle,
  AnimeSubtitlePack,
} from '../../entities';
import { isUuid } from '../../common/uuid.util';
import {
  AddFilePackItemDto,
  CreateFilePackDto,
  FilePickerRecentQueryDto,
  FilePickerSearchBodyDto,
  FilePickerSearchQueryDto,
  DownloadsRangeQueryDto,
  DownloadsTopQueryDto,
  DownloadsTrendQueryDto,
  ListAnimeDownloadStatsQueryDto,
  ListFilesStatsQueryDto,
  ListBotFilesQueryDto,
  ListPackDownloadStatsQueryDto,
  PatchBotFileMetadataDto,
  ReorderFilePackItemsDto,
  UpsertFilePackDto,
} from './files-admin.dto';
import {
  addDaysYmd,
  buildTrendBuckets,
  calcChangePercent,
  normalizeSqlDay,
  pgDowToPersianDay,
  resolveDownloadDateRange,
  tehranDayStartUtc,
  tehranTodayYmd,
  type ResolvedDownloadDateRange,
  type TrendBucket,
} from './download-stats.util';

export type RangeDeltaFields = {
  downloads_in_range?: number;
  prev_downloads?: number;
  change_percent?: number | null;
};

export type AnimeEpisodeDownloadStatRow = {
  episode_id: string;
  episode_number: number | null;
  file_key: string | null;
  file_name: string | null;
  downloads: number;
  last_accessed: string | null;
} & RangeDeltaFields;

export type AnimeSubtitleDownloadStatRow = {
  subtitle_id: string;
  episode_number: number | null;
  file_key: string | null;
  file_name: string | null;
  downloads: number;
  last_accessed: string | null;
} & RangeDeltaFields;

export type AnimeSubtitlePackDownloadStatRow = {
  pack_id: string;
  title: string | null;
  file_key: string | null;
  file_name: string | null;
  downloads: number;
  last_accessed: string | null;
} & RangeDeltaFields;

export type AnimeEpisodePackItemDownloadStatRow = {
  file_key: string;
  file_name: string | null;
  downloads: number;
  last_accessed: string | null;
  sort_order: number;
} & RangeDeltaFields;

export type AnimeEpisodePackDownloadStat = {
  pack_slug: string;
  pack_title: string;
  items: AnimeEpisodePackItemDownloadStatRow[];
};

export type AnimeDownloadStatRow = {
  anime_id: string;
  anime_title: string;
  anime_title_romaji?: string | null;
  anime_slug: string | null;
  anime_year: number | null;
  anime_season: string | null;
  total_downloads: number;
  downloads_last_7d: number;
  downloads_last_30d: number;
  unique_file_keys: number;
  episodes_with_file: number;
  episodes_total: number;
  subtitles_with_file: number;
  subtitles_total: number;
  subtitle_packs_with_file: number;
  last_accessed: string | null;
  sparkline?: number[];
} & RangeDeltaFields;

export type AnimeDownloadStatDetail = AnimeDownloadStatRow & {
  from?: string;
  to?: string;
  share_percent?: number | null;
  rank?: number | null;
  episodes: AnimeEpisodeDownloadStatRow[];
  subtitles: AnimeSubtitleDownloadStatRow[];
  subtitle_packs: AnimeSubtitlePackDownloadStatRow[];
  episode_pack: AnimeEpisodePackDownloadStat | null;
  daily_trend: DownloadDailyTrendPoint[];
};

export type DownloadsSummaryResponse = {
  from: string;
  to: string;
  prevFrom: string | null;
  prevTo: string | null;
  downloadsInRange: number;
  prevDownloads: number | null;
  changePercent: number | null;
  dailyAverage: number;
  peakDay: { date: string; count: number } | null;
  todayDownloads: number;
  yesterdaySameTimeDownloads: number;
  totalDownloadsLifetime: number;
  totalFiles: number;
  activeFiles: number;
  staleFiles: number;
  neverDownloaded: number;
  orphanFiles: number;
  orphanWithDownloads: number;
  referencedZeroDownloads: number;
  inactiveReferencedFiles: number;
  eventTrackingSince: string | null;
};

export type DownloadsTrendResponse = {
  from: string;
  to: string;
  prevFrom: string | null;
  prevTo: string | null;
  bucket: TrendBucket;
  points: DownloadDailyTrendPoint[];
};

export type DownloadsHeatmapResponse = {
  from: string;
  to: string;
  cells: { day: number; hour: number; count: number }[];
  maxCount: number;
  peak: { day: number; hour: number; count: number } | null;
};

export type DownloadsTopItem = {
  id: string;
  label: string;
  sublabel?: string | null;
  slug?: string | null;
  downloads: number;
  prev_downloads: number;
  change_percent: number | null;
};

export type DownloadsTopResponse = {
  kind: 'anime' | 'file' | 'pack';
  from: string;
  to: string;
  items: DownloadsTopItem[];
};

export type PackDownloadStatRow = {
  pack_id: string;
  slug: string;
  title: string;
  is_active: boolean;
  file_count: number;
  downloads_in_range: number;
  prev_downloads: number;
  change_percent: number | null;
  total_downloads: number;
  last_accessed: string | null;
  linked_animes: LinkedAnimeRef[];
};

export type FileDownloadCatalogRef = {
  anime_id: string;
  anime_title: string;
  anime_slug: string | null;
  label: string;
};

export type FileDownloadStatRow = {
  key: string;
  file_name: string | null;
  caption: string | null;
  file_size: number | null;
  downloads: number;
  last_accessed: string | null;
  created_at: string | null;
  is_active: boolean;
  catalog_refs: FileDownloadCatalogRef[];
} & RangeDeltaFields;

export type FilePickerItemRow = {
  key: string;
  file_name: string | null;
  caption: string | null;
  is_active: boolean;
};

export type DownloadDailyTrendPoint = {
  date: string;
  count: number;
  prev_date?: string | null;
  prev_count?: number | null;
};

export type DownloadLeaderboardKey =
  | 'files_lifetime'
  | 'files_7d'
  | 'files_30d'
  | 'animes_7d'
  | 'animes_30d';

export type DownloadLeaderboardEntry = {
  id: string;
  label: string;
  value: number;
  anime_slug?: string | null;
  file_key?: string | null;
  catalog_refs?: FileDownloadCatalogRef[];
};

export type FilesDownloadOverview = {
  totalFiles: number;
  totalDownloads: number;
  activeFiles: number;
  inactiveFiles: number;
  orphanFiles: number;
  inactiveReferencedFiles: number;
  downloadsLast24h: number;
  downloadsLast7d: number;
  downloadsLast30d: number;
  downloadsThisWeek: number;
  downloadsPreviousWeek: number;
  weekOverWeekChangePercent: number | null;
  dailyTrend: DownloadDailyTrendPoint[];
  eventTrackingSince: string | null;
  neverDownloaded: number;
  staleFiles: number;
  mkvFiles: number;
  zipFiles: number;
  mkvDownloads: number;
  zipDownloads: number;
  leaderboards: Record<DownloadLeaderboardKey, DownloadLeaderboardEntry[]>;
};

export type LinkedAnimeRef = {
  id: string;
  title: string | null;
  slug: string | null;
};

export type FilePackRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  is_active: boolean;
  created_at: string | null;
  file_count: number;
  inactive_file_count: number;
  missing_file_count: number;
  linked_animes: LinkedAnimeRef[];
};

/** Lowercase, latin letters/digits/hyphen only (same rules as the dashboard slug input). */
export function normalizeFilePackSlug(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^pack_/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Extract a pack slug from a pasted bot link (?start=pack_slug) or pack_slug. */
export function extractPackSlugFromSearch(value: string): string | null {
  const raw = String(value ?? '').trim();
  const m =
    raw.match(/[?&]start=pack_([^&\s#]+)/i) ?? raw.match(/^pack_([^\s]+)$/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return m[1].toLowerCase();
  }
}

export type FilePackItemRow = {
  pack_id: string;
  file_key: string;
  sort_order: number;
  created_at: string | null;
  file_name?: string | null;
  file_size?: number | null;
  is_active?: boolean | null;
  downloads?: number | null;
  type?: string | null;
  missing?: boolean;
};

export type BotFileListItemRow = FileDownloadStatRow & {
  type: string | null;
  reference_count: number;
};

export type BotFileDetailRow = BotFileListItemRow & {
  message_id: string | null;
  file_id: string | null;
};

export type BotFileReferenceEpisode = {
  episode_id: string;
  episode_number: number | null;
  anime_id: string;
  anime_title: string;
  anime_slug: string | null;
};

export type BotFileReferenceSubtitle = {
  subtitle_id: string;
  episode_number: number;
  anime_id: string;
  anime_title: string;
  anime_slug: string | null;
};

export type BotFileReferenceSubtitlePack = {
  pack_id: string;
  title: string | null;
  anime_id: string;
  anime_title: string;
  anime_slug: string | null;
};

export type BotFileReferenceAnimeEpisodePack = {
  anime_id: string;
  anime_title: string;
  anime_slug: string | null;
  episode_pack_title: string | null;
};

export type BotFileReferenceFilePack = {
  pack_id: string;
  slug: string;
  title: string;
};

export type BotFileReferences = {
  episodes: BotFileReferenceEpisode[];
  subtitles: BotFileReferenceSubtitle[];
  subtitle_packs: BotFileReferenceSubtitlePack[];
  anime_episode_packs: BotFileReferenceAnimeEpisodePack[];
  file_packs: BotFileReferenceFilePack[];
  total: number;
};

const parseTelegramFileKeyFromLink = (
  link: string | null | undefined,
): string | null => {
  const raw = String(link ?? '').trim();
  if (!raw) return null;

  const fromUrl = raw.match(/[?&]start=get_([^&]+)/i)?.[1];
  if (fromUrl) {
    try {
      return decodeURIComponent(fromUrl).trim() || null;
    } catch {
      return fromUrl.trim() || null;
    }
  }

  const bare = raw.match(/^get_(.+)$/i)?.[1];
  if (!bare) return null;
  try {
    return decodeURIComponent(bare).trim() || null;
  } catch {
    return bare.trim() || null;
  }
};

const parseTelegramPackSlugFromLink = (
  link: string | null | undefined,
): string | null => {
  const raw = String(link ?? '').trim();
  if (!raw) return null;

  const fromUrl = raw.match(/[?&]start=pack_([^&]+)/i)?.[1];
  if (fromUrl) {
    try {
      return decodeURIComponent(fromUrl).trim() || null;
    } catch {
      return fromUrl.trim() || null;
    }
  }

  const bare = raw.match(/^pack_(.+)$/i)?.[1];
  if (!bare) return null;
  try {
    return decodeURIComponent(bare).trim() || null;
  } catch {
    return bare.trim() || null;
  }
};

/** Turns a pasted bot link (?start=get_KEY) or bare get_KEY into the file key. */
const normalizeBotFileSearch = (query?: string): string | undefined => {
  const raw = String(query ?? '').trim();
  if (!raw) return query;
  const direct = parseTelegramFileKeyFromLink(raw);
  if (direct) return direct;
  const embedded = raw.match(/[?&]start=get_([^\s&#]+)/i)?.[1];
  if (embedded) {
    try {
      return decodeURIComponent(embedded).trim() || raw;
    } catch {
      return embedded.trim() || raw;
    }
  }
  return raw;
};

const splitFileSearchTokens = (query?: string): string[] =>
  String(query ?? '')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/,/g, ' ').trim())
    .filter((t) => t.length > 0);

const KNOWN_ANIME_SEASONS = new Set(['WINTER', 'SPRING', 'SUMMER', 'FALL']);

const normalizeAnimeSeason = (raw: unknown): string | null => {
  const key = String(raw ?? '')
    .trim()
    .toUpperCase();
  return KNOWN_ANIME_SEASONS.has(key) ? key : null;
};

const normalizeAnimeYear = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1900 || n > 2100) return null;
  return Math.trunc(n);
};

type AnimeDownloadAggInternal = {
  anime_id: string;
  anime_title: string;
  anime_title_romaji: string | null;
  anime_slug: string | null;
  anime_year: number | null;
  anime_season: string | null;
  episodes_total: number;
  episodes_with_file: number;
  subtitles_total: number;
  subtitles_with_file: number;
  subtitle_packs_with_file: number;
  total_downloads: number;
  downloads_last_7d: number;
  downloads_last_30d: number;
  last_accessed: Date | null;
  countedKeys: Set<string>;
  searchBlob: string;
};

type FileKeyEventPeriodCounts = {
  last7d: number;
  last30d: number;
};

type AnimeMetaForDownloadAgg = {
  id: string;
  title: string;
  slug: string | null;
  titleRomaji?: string | null;
  year?: number | null;
  season?: string | null;
};

@Injectable()
export class FilesAdminService {
  constructor(
    @InjectRepository(BotFile)
    private readonly filesRepo: Repository<BotFile>,
    @InjectRepository(BotFileDownloadEvent)
    private readonly downloadEventsRepo: Repository<BotFileDownloadEvent>,
    @InjectRepository(FilePack)
    private readonly packsRepo: Repository<FilePack>,
    @InjectRepository(FilePackItem)
    private readonly packItemsRepo: Repository<FilePackItem>,
    @InjectRepository(AnimeEpisode)
    private readonly episodeRepo: Repository<AnimeEpisode>,
    @InjectRepository(AnimeSubtitle)
    private readonly subtitleRepo: Repository<AnimeSubtitle>,
    @InjectRepository(AnimeSubtitlePack)
    private readonly subtitlePackRepo: Repository<AnimeSubtitlePack>,
    @InjectRepository(Anime)
    private readonly animeRepo: Repository<Anime>,
  ) {}

  private referencedFileKeysCache: {
    keys: Set<string>;
    expiresAt: number;
  } | null = null;

  private animeDownloadIndexCache: {
    baseRows: Omit<
      AnimeDownloadStatRow,
      'downloads_last_7d' | 'downloads_last_30d'
    >[];
    keysByAnimeId: Map<string, string[]>;
    searchBlobByAnimeId: Map<string, string>;
    expiresAt: number;
  } | null = null;

  private async hydrateAnimeDownloadPeriodStats(
    baseRows: Omit<
      AnimeDownloadStatRow,
      'downloads_last_7d' | 'downloads_last_30d'
    >[],
    keysByAnimeId: Map<string, string[]>,
  ): Promise<AnimeDownloadStatRow[]> {
    const eventByKey = await this.loadFileKeyEventPeriodCounts();
    return baseRows.map((row) => {
      const keys = keysByAnimeId.get(row.anime_id) ?? [];
      let downloadsLast7d = 0;
      let downloadsLast30d = 0;
      for (const key of keys) {
        const counts = eventByKey.get(key);
        if (!counts) continue;
        downloadsLast7d += counts.last7d;
        downloadsLast30d += counts.last30d;
      }
      return {
        ...row,
        downloads_last_7d: downloadsLast7d,
        downloads_last_30d: downloadsLast30d,
      };
    });
  }

  private async getReferencedFileKeysSet(): Promise<Set<string>> {
    const now = Date.now();
    if (
      this.referencedFileKeysCache &&
      this.referencedFileKeysCache.expiresAt > now
    ) {
      return this.referencedFileKeysCache.keys;
    }

    const keys = new Set<string>();
    const absorbLink = (link: string | null | undefined) => {
      const parsed = parseTelegramFileKeyFromLink(link);
      if (parsed) keys.add(parsed);
    };

    const [
      episodeRows,
      subtitleRows,
      subtitlePackRows,
      animeRows,
      packItemRows,
    ] = await Promise.all([
      this.episodeRepo
        .createQueryBuilder('e')
        .select('e.downloadLink', 'downloadLink')
        .where('e.downloadLink IS NOT NULL')
        .andWhere("e.downloadLink <> ''")
        .getRawMany<{ downloadLink: string }>(),
      this.subtitleRepo
        .createQueryBuilder('s')
        .select('s.subtitleLink', 'subtitleLink')
        .where('s.subtitleLink IS NOT NULL')
        .andWhere("s.subtitleLink <> ''")
        .getRawMany<{ subtitleLink: string }>(),
      this.subtitlePackRepo
        .createQueryBuilder('sp')
        .select('sp.subtitleLink', 'subtitleLink')
        .where('sp.subtitleLink IS NOT NULL')
        .andWhere("sp.subtitleLink <> ''")
        .getRawMany<{ subtitleLink: string }>(),
      this.animeRepo
        .createQueryBuilder('a')
        .select('a.episodePackLink', 'episodePackLink')
        .where('a.episodePackLink IS NOT NULL')
        .andWhere("a.episodePackLink <> ''")
        .getRawMany<{ episodePackLink: string }>(),
      this.packItemsRepo
        .createQueryBuilder('fpi')
        .select('fpi.fileKey', 'fileKey')
        .where('fpi.fileKey IS NOT NULL')
        .andWhere("fpi.fileKey <> ''")
        .getRawMany<{ fileKey: string }>(),
    ]);

    for (const row of episodeRows) absorbLink(row.downloadLink);
    for (const row of subtitleRows) absorbLink(row.subtitleLink);
    for (const row of subtitlePackRows) absorbLink(row.subtitleLink);
    for (const row of animeRows) absorbLink(row.episodePackLink);
    for (const row of packItemRows) {
      const key = String(row.fileKey ?? '').trim();
      if (key) keys.add(key);
    }

    this.referencedFileKeysCache = { keys, expiresAt: now + 60_000 };
    return keys;
  }

  private applyDownloadListFilters(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
    query: ListFilesStatsQueryDto,
    referencedKeys?: Set<string>,
  ) {
    if (query.activeOnly) {
      qb.andWhere('f.isActive = true');
    }
    if (query.zeroDownloads) {
      qb.andWhere('COALESCE(f.downloads, 0) = 0');
    }
    if (query.staleOnly) {
      this.applyStaleFileFilter(qb);
    }
    if (query.orphanOnly || query.orphanWithDownloads) {
      const keys = referencedKeys ?? new Set<string>();
      if (query.orphanWithDownloads) {
        qb.andWhere('COALESCE(f.downloads, 0) > 0');
      }
      this.applyOrphanOnlyFilter(qb, keys);
    }
    if (query.inactiveReferenced) {
      const keys = referencedKeys ?? new Set<string>();
      qb.andWhere('f.isActive = false');
      if (keys.size === 0) {
        qb.andWhere('1 = 0');
      } else {
        qb.andWhere('f.key IN (:...referencedKeys)', {
          referencedKeys: [...keys],
        });
      }
    }
    if (query.referencedZeroDownloads) {
      const keys = referencedKeys ?? new Set<string>();
      qb.andWhere('COALESCE(f.downloads, 0) = 0');
      if (keys.size === 0) {
        qb.andWhere('1 = 0');
      } else {
        qb.andWhere('f.key IN (:...referencedKeys)', {
          referencedKeys: [...keys],
        });
      }
    }
    this.applyFileSearch(qb, query.search);
  }

  private needsReferencedKeysForDownloadFilters(
    query: ListFilesStatsQueryDto,
  ): boolean {
    return Boolean(
      query.orphanOnly ||
      query.orphanWithDownloads ||
      query.inactiveReferenced ||
      query.referencedZeroDownloads,
    );
  }

  private async loadFileKeyEventPeriodCounts(): Promise<
    Map<string, FileKeyEventPeriodCounts>
  > {
    const rows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select('e.fileKey', 'file_key')
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= NOW() - INTERVAL '7 days')`,
        'last7d',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= NOW() - INTERVAL '30 days')`,
        'last30d',
      )
      .where(`e.downloadedAt >= NOW() - INTERVAL '30 days'`)
      .groupBy('e.fileKey')
      .getRawMany<{ file_key: string; last7d: string; last30d: string }>();

    const map = new Map<string, FileKeyEventPeriodCounts>();
    for (const row of rows) {
      const key = String(row.file_key ?? '').trim();
      if (!key) continue;
      map.set(key, {
        last7d: Number(row.last7d) || 0,
        last30d: Number(row.last30d) || 0,
      });
    }
    return map;
  }

  private applyEventPeriodCountsToAnimeAgg(
    agg: AnimeDownloadAggInternal,
    eventByKey: Map<string, FileKeyEventPeriodCounts>,
  ): void {
    let last7d = 0;
    let last30d = 0;
    for (const key of agg.countedKeys) {
      const counts = eventByKey.get(key);
      if (!counts) continue;
      last7d += counts.last7d;
      last30d += counts.last30d;
    }
    agg.downloads_last_7d = last7d;
    agg.downloads_last_30d = last30d;
  }

  private async buildAnimeDailyTrendForKeys(
    keys: Set<string>,
    days = 30,
  ): Promise<DownloadDailyTrendPoint[]> {
    if (keys.size === 0) return this.buildDailyTrend([], days);

    const trendRows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select(`(e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date`, 'day')
      .addSelect('COUNT(*)', 'count')
      .where('e.fileKey IN (:...keys)', { keys: [...keys] })
      .andWhere(`e.downloadedAt >= NOW() - INTERVAL '29 days'`)
      .groupBy('day')
      .orderBy('day', 'ASC')
      .getRawMany<{ day: string; count: string }>();

    return this.buildDailyTrend(trendRows, days);
  }

  private async getCatalogRefsForKeys(
    keys: string[],
  ): Promise<Map<string, FileDownloadCatalogRef[]>> {
    const result = new Map<string, FileDownloadCatalogRef[]>();
    const uniqueKeys = [
      ...new Set(keys.map((k) => String(k ?? '').trim()).filter(Boolean)),
    ];
    uniqueKeys.forEach((k) => result.set(k, []));
    if (uniqueKeys.length === 0) return result;

    const keySet = new Set(uniqueKeys);
    const patterns = uniqueKeys.map((key) => this.fileLinkPattern(key));

    const [
      episodes,
      subtitles,
      subtitlePacks,
      packItems,
      animesWithEpisodePack,
    ] = await Promise.all([
      this.episodeRepo
        .createQueryBuilder('e')
        .innerJoinAndSelect('e.anime', 'a')
        .where('e.downloadLink ILIKE ANY(:patterns)', { patterns })
        .getMany(),
      this.subtitleRepo
        .createQueryBuilder('s')
        .innerJoinAndSelect('s.anime', 'a')
        .where('s.subtitleLink ILIKE ANY(:patterns)', { patterns })
        .getMany(),
      this.subtitlePackRepo
        .createQueryBuilder('sp')
        .innerJoinAndSelect('sp.anime', 'a')
        .where('sp.subtitleLink ILIKE ANY(:patterns)', { patterns })
        .getMany(),
      this.packItemsRepo
        .createQueryBuilder('i')
        .innerJoinAndSelect('i.pack', 'p')
        .where('i.fileKey IN (:...keys)', { keys: uniqueKeys })
        .getMany(),
      this.animeRepo
        .createQueryBuilder('a')
        .where('a.episodePackLink IS NOT NULL')
        .andWhere("a.episodePackLink <> ''")
        .getMany(),
    ]);

    const packSlugToAnimes = new Map<string, Anime[]>();
    for (const anime of animesWithEpisodePack) {
      const slug = parseTelegramPackSlugFromLink(anime.episodePackLink);
      if (!slug) continue;
      const list = packSlugToAnimes.get(slug) ?? [];
      list.push(anime);
      packSlugToAnimes.set(slug, list);
    }

    const pushRef = (fileKey: string | null, ref: FileDownloadCatalogRef) => {
      const key = String(fileKey ?? '').trim();
      if (!key || !keySet.has(key)) return;
      const list = result.get(key)!;
      const exists = list.some(
        (row) => row.anime_id === ref.anime_id && row.label === ref.label,
      );
      if (exists) return;
      if (list.length >= 4) return;
      list.push(ref);
    };

    for (const row of episodes) {
      const fileKey = parseTelegramFileKeyFromLink(row.downloadLink);
      const anime = row.anime;
      if (!fileKey || !anime) continue;
      pushRef(fileKey, {
        anime_id: anime.id,
        anime_title: anime.title,
        anime_slug: anime.slug,
        label: `قسمت ${row.episodeNumber}`,
      });
    }

    for (const row of subtitles) {
      const fileKey = parseTelegramFileKeyFromLink(row.subtitleLink);
      const anime = row.anime;
      if (!fileKey || !anime) continue;
      pushRef(fileKey, {
        anime_id: anime.id,
        anime_title: anime.title,
        anime_slug: anime.slug,
        label: `زیرنویس ق.${row.episodeNumber}`,
      });
    }

    for (const row of subtitlePacks) {
      const fileKey = parseTelegramFileKeyFromLink(row.subtitleLink);
      const anime = row.anime;
      if (!fileKey || !anime) continue;
      pushRef(fileKey, {
        anime_id: anime.id,
        anime_title: anime.title,
        anime_slug: anime.slug,
        label: row.title?.trim() || 'پک زیرنویس',
      });
    }

    for (const item of packItems) {
      const packSlug = item.pack?.slug;
      if (!packSlug) continue;
      const animes = packSlugToAnimes.get(packSlug) ?? [];
      for (const anime of animes) {
        pushRef(item.fileKey, {
          anime_id: anime.id,
          anime_title: anime.title,
          anime_slug: anime.slug,
          label: 'پک قسمت‌ها',
        });
      }
    }

    return result;
  }

  /** Active files with no recent download activity (30+ days). */
  private applyStaleFileFilter(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
  ) {
    qb.andWhere('f.isActive = true');
    qb.andWhere(`(
      (COALESCE(f.downloads, 0) = 0 AND COALESCE(f.createdAt, f.lastAccessed, NOW()) < NOW() - INTERVAL '30 days')
      OR
      (COALESCE(f.downloads, 0) > 0 AND (f.lastAccessed IS NULL OR f.lastAccessed < NOW() - INTERVAL '30 days'))
    )`);
  }

  private buildDailyTrend(
    rows: { day: string | Date; count: string | number }[],
    days = 30,
  ): DownloadDailyTrendPoint[] {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const day =
        row.day instanceof Date
          ? row.day.toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' })
          : String(row.day).slice(0, 10);
      counts.set(day, Number(row.count) || 0);
    }

    const result: DownloadDailyTrendPoint[] = [];

    for (let offset = days - 1; offset >= 0; offset--) {
      const anchor = new Date(Date.now() - offset * 86_400_000);
      const key = anchor.toLocaleDateString('en-CA', {
        timeZone: 'Asia/Tehran',
      });
      result.push({ date: key, count: counts.get(key) ?? 0 });
    }

    return result;
  }

  private async getEventOverviewStats(): Promise<{
    downloadsLast24h: number;
    downloadsLast7d: number;
    downloadsLast30d: number;
    downloadsThisWeek: number;
    downloadsPreviousWeek: number;
    eventTrackingSince: string | null;
    dailyTrend: DownloadDailyTrendPoint[];
  }> {
    const periodAgg = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= NOW() - INTERVAL '1 day')`,
        'downloadsLast24h',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= NOW() - INTERVAL '7 days')`,
        'downloadsLast7d',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= NOW() - INTERVAL '30 days')`,
        'downloadsLast30d',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= ((date_trunc('week', (NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '2 days') - INTERVAL '2 days') AT TIME ZONE 'Asia/Tehran'))`,
        'downloadsThisWeek',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE e.downloadedAt >= ((date_trunc('week', (NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '2 days') - INTERVAL '9 days') AT TIME ZONE 'Asia/Tehran') AND e.downloadedAt < ((date_trunc('week', (NOW() AT TIME ZONE 'Asia/Tehran') + INTERVAL '2 days') - INTERVAL '2 days') AT TIME ZONE 'Asia/Tehran'))`,
        'downloadsPreviousWeek',
      )
      .addSelect('MIN(e.downloadedAt)', 'eventTrackingSince')
      .getRawOne<{
        downloadsLast24h: string;
        downloadsLast7d: string;
        downloadsLast30d: string;
        downloadsThisWeek: string;
        downloadsPreviousWeek: string;
        eventTrackingSince: Date | string | null;
      }>();

    const trendRows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select(`(e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date`, 'day')
      .addSelect('COUNT(*)', 'count')
      .where(`e.downloadedAt >= NOW() - INTERVAL '29 days'`)
      .groupBy('day')
      .orderBy('day', 'ASC')
      .getRawMany<{ day: string; count: string }>();

    const since = periodAgg?.eventTrackingSince;
    return {
      downloadsLast24h: Number(periodAgg?.downloadsLast24h) || 0,
      downloadsLast7d: Number(periodAgg?.downloadsLast7d) || 0,
      downloadsLast30d: Number(periodAgg?.downloadsLast30d) || 0,
      downloadsThisWeek: Number(periodAgg?.downloadsThisWeek) || 0,
      downloadsPreviousWeek: Number(periodAgg?.downloadsPreviousWeek) || 0,
      eventTrackingSince:
        since instanceof Date
          ? since.toISOString()
          : since
            ? new Date(String(since)).toISOString()
            : null,
      dailyTrend: this.buildDailyTrend(trendRows, 30),
    };
  }

  private escapeCsvCell(
    value: string | number | boolean | null | undefined,
  ): string {
    const raw = value == null ? '' : String(value);
    if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
    return raw;
  }

  private assertFileKey(key: string): string {
    const clean = String(key ?? '').trim();
    if (!clean || clean.length > 128) {
      throw new BadRequestException('invalid file key');
    }
    return clean;
  }

  private fileLinkPattern(key: string): string {
    return `%get_${key.replace(/([%_\\])/g, '\\$1')}%`;
  }

  private mapFileListItem(
    file: BotFile,
    referenceCount = 0,
  ): BotFileListItemRow {
    return {
      ...this.mapFileStat(file),
      type: file.type,
      reference_count: referenceCount,
    };
  }

  private mapFileDetail(file: BotFile, referenceCount = 0): BotFileDetailRow {
    return {
      ...this.mapFileListItem(file, referenceCount),
      message_id: file.messageId,
      file_id: file.fileId,
    };
  }

  private applyStatusFilter(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
    query: { activeOnly?: boolean; status?: 'all' | 'active' | 'inactive' },
  ) {
    const status = query.status ?? (query.activeOnly ? 'active' : 'all');

    if (status === 'active') {
      qb.andWhere('f.isActive = true');
    } else if (status === 'inactive') {
      qb.andWhere('f.isActive = false');
    }
  }

  private applyFileExtensionFilter(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
    fileExtension?: string,
  ) {
    const exts = String(fileExtension ?? '')
      .split(',')
      .map((part) => part.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    if (exts.length === 0) return;
    if (exts.length === 1) {
      qb.andWhere('f.fileName ILIKE :fileExt', { fileExt: `%.${exts[0]}` });
      return;
    }
    qb.andWhere(
      new Brackets((sub) => {
        exts.forEach((ext, index) => {
          const key = `fileExt${index}`;
          if (index === 0)
            sub.where(`f.fileName ILIKE :${key}`, { [key]: `%.${ext}` });
          else sub.orWhere(`f.fileName ILIKE :${key}`, { [key]: `%.${ext}` });
        });
      }),
    );
  }

  private applyOrphanOnlyFilter(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
    usedKeys: Set<string>,
  ) {
    if (usedKeys.size === 0) return;
    qb.andWhere('f.key NOT IN (:...orphanExcludeKeys)', {
      orphanExcludeKeys: [...usedKeys],
    });
  }

  private async countReferencesByKeysBatch(
    keys: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    keys.forEach((key) => map.set(key, 0));
    if (keys.length === 0) return map;

    const bump = (key: string | null | undefined) => {
      const clean = String(key ?? '').trim();
      if (!clean || !map.has(clean)) return;
      map.set(clean, (map.get(clean) ?? 0) + 1);
    };

    const patterns = keys.map((key) => this.fileLinkPattern(key));

    const [episodes, subtitles, subtitlePacks, animePacks, packItems] =
      await Promise.all([
        this.episodeRepo
          .createQueryBuilder('e')
          .select(['e.downloadLink'])
          .where('e.downloadLink ILIKE ANY(:patterns)', { patterns })
          .getMany(),
        this.subtitleRepo
          .createQueryBuilder('s')
          .select(['s.subtitleLink'])
          .where('s.subtitleLink ILIKE ANY(:patterns)', { patterns })
          .getMany(),
        this.subtitlePackRepo
          .createQueryBuilder('sp')
          .select(['sp.subtitleLink'])
          .where('sp.subtitleLink ILIKE ANY(:patterns)', { patterns })
          .getMany(),
        this.animeRepo
          .createQueryBuilder('a')
          .select(['a.episodePackLink'])
          .where('a.episodePackLink ILIKE ANY(:patterns)', { patterns })
          .getMany(),
        this.packItemsRepo.find({ where: { fileKey: In(keys) } }),
      ]);

    for (const row of episodes)
      bump(parseTelegramFileKeyFromLink(row.downloadLink));
    for (const row of subtitles)
      bump(parseTelegramFileKeyFromLink(row.subtitleLink));
    for (const row of subtitlePacks) {
      bump(parseTelegramFileKeyFromLink(row.subtitleLink));
    }
    for (const row of animePacks) {
      bump(parseTelegramFileKeyFromLink(row.episodePackLink));
    }
    for (const row of packItems) bump(row.fileKey);

    return map;
  }

  async listBotFiles(
    query: ListBotFilesQueryDto,
  ): Promise<{ items: BotFileListItemRow[]; total: number }> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';

    const qb = this.filesRepo.createQueryBuilder('f');
    this.applyStatusFilter(qb, query);
    this.applyFileExtensionFilter(qb, query.fileExtension);
    if (query.orphanOnly) {
      const usedKeys = await this.getReferencedFileKeysSet();
      this.applyOrphanOnlyFilter(qb, usedKeys);
    }
    if (query.inactiveReferenced) {
      const usedKeys = await this.getReferencedFileKeysSet();
      qb.andWhere('f.isActive = false');
      if (usedKeys.size === 0) {
        qb.andWhere('1 = 0');
      } else {
        qb.andWhere('f.key IN (:...inactiveReferencedKeys)', {
          inactiveReferencedKeys: [...usedKeys],
        });
      }
    }
    if (query.staleOnly) {
      this.applyStaleFileFilter(qb);
    }
    if (query.zeroDownloads) {
      qb.andWhere('COALESCE(f.downloads, 0) = 0');
    }
    this.applyFileSearch(qb, query.search);

    const total = await qb.clone().getCount();
    const files = await qb
      .orderBy(this.sortColumn(query.sortBy), sortDir, 'NULLS LAST')
      .addOrderBy('f.key', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    const pageKeys = files.map((f) => f.key);
    const [refCounts, catalogRefs] = await Promise.all([
      this.countReferencesByKeysBatch(pageKeys),
      this.getCatalogRefsForKeys(pageKeys),
    ]);
    await this.appendFilePackCatalogRefs(pageKeys, catalogRefs);

    return {
      items: files.map((f) => ({
        ...this.mapFileListItem(f, refCounts.get(f.key) ?? 0),
        catalog_refs: catalogRefs.get(f.key) ?? [],
      })),
      total,
    };
  }

  /** Adds bot file-pack memberships (not tied to an anime) to catalog refs, batched. */
  private async appendFilePackCatalogRefs(
    keys: string[],
    refs: Map<string, FileDownloadCatalogRef[]>,
  ): Promise<void> {
    const uniqueKeys = [
      ...new Set(keys.map((k) => String(k ?? '').trim()).filter(Boolean)),
    ];
    if (uniqueKeys.length === 0) return;
    const items = await this.packItemsRepo
      .createQueryBuilder('i')
      .innerJoinAndSelect('i.pack', 'p')
      .where('i.fileKey IN (:...keys)', { keys: uniqueKeys })
      .orderBy('p.title', 'ASC')
      .getMany();
    for (const item of items) {
      const key = String(item.fileKey ?? '').trim();
      const list = refs.get(key);
      if (!list || !item.pack) continue;
      const title = item.pack.title?.trim() || item.pack.slug || 'پک فایل';
      const label = 'پک فایل: ' + title;
      if (list.some((r) => r.label === label)) continue;
      list.push({
        anime_id: '',
        anime_title: title,
        anime_slug: null,
        label,
      });
    }
  }

  async bulkSetBotFileStatus(
    keys: string[],
    active: boolean,
  ): Promise<{
    updated: string[];
    unchanged: string[];
    missing: string[];
    is_active: boolean;
  }> {
    const clean = [
      ...new Set(
        (keys ?? []).map((k) => String(k ?? '').trim()).filter(Boolean),
      ),
    ];
    if (clean.length === 0) {
      throw new BadRequestException('keys is required');
    }
    if (clean.length > 500) {
      throw new BadRequestException('too many keys (max 500)');
    }
    const files = await this.filesRepo.find({ where: { key: In(clean) } });
    const found = new Map(files.map((f) => [f.key, f]));
    const updated: string[] = [];
    const unchanged: string[] = [];
    for (const key of clean) {
      const file = found.get(key);
      if (!file) continue;
      if ((file.isActive !== false) === active) unchanged.push(key);
      else updated.push(key);
    }
    if (updated.length > 0) {
      await this.filesRepo
        .createQueryBuilder()
        .update(BotFile)
        .set({ isActive: active })
        .where('key IN (:...keys)', { keys: updated })
        .execute();
    }
    return {
      updated,
      unchanged,
      missing: clean.filter((k) => !found.has(k)),
      is_active: active,
    };
  }

  async getBotFileByKey(key: string): Promise<BotFileDetailRow> {
    const fileKey = this.assertFileKey(key);
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('file not found');

    const refCounts = await this.countReferencesByKeysBatch([fileKey]);
    return this.mapFileDetail(file, refCounts.get(fileKey) ?? 0);
  }

  async getFileReferences(key: string): Promise<BotFileReferences> {
    const fileKey = this.assertFileKey(key);
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('file not found');

    const pattern = this.fileLinkPattern(fileKey);

    const [episodes, subtitles, subtitlePacks, animeEpisodePacks, filePacks] =
      await Promise.all([
        this.episodeRepo
          .createQueryBuilder('e')
          .innerJoinAndSelect('e.anime', 'a')
          .where('e.downloadLink ILIKE :pattern', { pattern })
          .orderBy('a.title', 'ASC')
          .addOrderBy('e.episodeNumber', 'ASC')
          .getMany(),
        this.subtitleRepo
          .createQueryBuilder('s')
          .innerJoinAndSelect('s.anime', 'a')
          .where('s.subtitleLink ILIKE :pattern', { pattern })
          .orderBy('a.title', 'ASC')
          .addOrderBy('s.episodeNumber', 'ASC')
          .getMany(),
        this.subtitlePackRepo
          .createQueryBuilder('sp')
          .innerJoinAndSelect('sp.anime', 'a')
          .where('sp.subtitleLink ILIKE :pattern', { pattern })
          .orderBy('a.title', 'ASC')
          .getMany(),
        this.animeRepo
          .createQueryBuilder('a')
          .where('a.episodePackLink ILIKE :pattern', { pattern })
          .orderBy('a.title', 'ASC')
          .getMany(),
        this.packItemsRepo
          .createQueryBuilder('i')
          .innerJoinAndSelect('i.pack', 'p')
          .where('i.fileKey = :fileKey', { fileKey })
          .orderBy('p.title', 'ASC')
          .getMany(),
      ]);

    const episodeRows = episodes
      .filter(
        (row) => parseTelegramFileKeyFromLink(row.downloadLink) === fileKey,
      )
      .map((row) => ({
        episode_id: row.id,
        episode_number: row.episodeNumber,
        anime_id: row.animeId,
        anime_title: row.anime?.title ?? '—',
        anime_slug: row.anime?.slug ?? null,
      }));

    const subtitleRows = subtitles
      .filter(
        (row) => parseTelegramFileKeyFromLink(row.subtitleLink) === fileKey,
      )
      .map((row) => ({
        subtitle_id: row.id,
        episode_number: row.episodeNumber,
        anime_id: row.animeId,
        anime_title: row.anime?.title ?? '—',
        anime_slug: row.anime?.slug ?? null,
      }));

    const subtitlePackRows = subtitlePacks
      .filter(
        (row) => parseTelegramFileKeyFromLink(row.subtitleLink) === fileKey,
      )
      .map((row) => ({
        pack_id: row.id,
        title: row.title,
        anime_id: row.animeId,
        anime_title: row.anime?.title ?? '—',
        anime_slug: row.anime?.slug ?? null,
      }));

    const animeEpisodePackRows = animeEpisodePacks
      .filter(
        (row) => parseTelegramFileKeyFromLink(row.episodePackLink) === fileKey,
      )
      .map((row) => ({
        anime_id: row.id,
        anime_title: row.title ?? '—',
        anime_slug: row.slug ?? null,
        episode_pack_title: row.episodePackTitle,
      }));

    const filePackRows = filePacks.map((row) => ({
      pack_id: row.packId,
      slug: row.pack?.slug ?? '',
      title: row.pack?.title ?? '—',
    }));

    const total =
      episodeRows.length +
      subtitleRows.length +
      subtitlePackRows.length +
      animeEpisodePackRows.length +
      filePackRows.length;

    return {
      episodes: episodeRows,
      subtitles: subtitleRows,
      subtitle_packs: subtitlePackRows,
      anime_episode_packs: animeEpisodePackRows,
      file_packs: filePackRows,
      total,
    };
  }

  async deactivateBotFile(key: string): Promise<BotFileDetailRow> {
    const fileKey = this.assertFileKey(key);
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('file not found');

    file.isActive = false;
    const saved = await this.filesRepo.save(file);

    const refCounts = await this.countReferencesByKeysBatch([fileKey]);
    return this.mapFileDetail(saved, refCounts.get(fileKey) ?? 0);
  }

  async reactivateBotFile(key: string): Promise<BotFileDetailRow> {
    const fileKey = this.assertFileKey(key);
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('file not found');

    file.isActive = true;
    const saved = await this.filesRepo.save(file);

    const refCounts = await this.countReferencesByKeysBatch([fileKey]);
    return this.mapFileDetail(saved, refCounts.get(fileKey) ?? 0);
  }

  async patchBotFileMetadata(
    key: string,
    dto: PatchBotFileMetadataDto,
  ): Promise<BotFileDetailRow> {
    const fileKey = this.assertFileKey(key);
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('file not found');

    if (dto.file_name !== undefined) {
      const name = String(dto.file_name ?? '').trim();
      file.fileName = name || null;
    }
    if (dto.caption !== undefined) {
      const caption = String(dto.caption ?? '').trim();
      file.caption = caption || null;
    }

    const saved = await this.filesRepo.save(file);
    const refCounts = await this.countReferencesByKeysBatch([fileKey]);
    return this.mapFileDetail(saved, refCounts.get(fileKey) ?? 0);
  }

  private assertPackId(packId: string): void {
    if (!isUuid(String(packId ?? '').trim())) {
      throw new BadRequestException('invalid pack id');
    }
  }

  private mapFileStat(
    file: BotFile,
    catalogRefs: FileDownloadCatalogRef[] = [],
  ): FileDownloadStatRow {
    return {
      key: file.key,
      file_name: file.fileName,
      caption: file.caption,
      file_size: file.fileSize != null ? Number(file.fileSize) : null,
      downloads: file.downloads ?? 0,
      last_accessed: file.lastAccessed?.toISOString?.() ?? null,
      created_at: file.createdAt?.toISOString?.() ?? null,
      is_active: file.isActive !== false,
      catalog_refs: catalogRefs,
    };
  }

  private mapPicker(file: BotFile): FilePickerItemRow {
    return {
      key: file.key,
      file_name: file.fileName,
      caption: file.caption,
      is_active: file.isActive !== false,
    };
  }

  private sortColumn(sortBy: ListFilesStatsQueryDto['sortBy']): string {
    switch (sortBy) {
      case 'created_at':
        return 'f.createdAt';
      case 'last_accessed':
        return 'f.lastAccessed';
      case 'file_name':
        return 'f.fileName';
      case 'key':
        return 'f.key';
      case 'downloads':
      default:
        return 'f.downloads';
    }
  }

  /** Newest-first for picker lists (handles missing created_at on legacy/bot rows). */
  private applyPickerOrder(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
  ) {
    qb.orderBy('COALESCE(f.createdAt, f.lastAccessed)', 'DESC', 'NULLS LAST')
      .addOrderBy(
        "CASE WHEN f.key ~ '^[0-9]+$' THEN CAST(f.key AS BIGINT) END",
        'DESC',
        'NULLS LAST',
      )
      .addOrderBy('f.key', 'DESC');
  }

  private applyFileSearch(
    qb: ReturnType<Repository<BotFile>['createQueryBuilder']>,
    query?: string,
    fileNameOnly = false,
  ) {
    const tokens = splitFileSearchTokens(normalizeBotFileSearch(query));
    tokens.forEach((token, index) => {
      const likeKey = `fileLike${index}`;
      const like = `%${token.replace(/([%_\\])/g, '\\$1')}%`;
      if (fileNameOnly) {
        qb.andWhere(`f.fileName ILIKE :${likeKey}`, { [likeKey]: like });
      } else {
        qb.andWhere(
          `(f.key ILIKE :${likeKey} OR f.fileName ILIKE :${likeKey} OR f.caption ILIKE :${likeKey})`,
          { [likeKey]: like },
        );
      }
    });
  }

  private createAnimeDownloadAgg(
    anime: AnimeMetaForDownloadAgg,
  ): AnimeDownloadAggInternal {
    const searchBlob = [anime.title, anime.slug, anime.titleRomaji]
      .map((v) =>
        String(v ?? '')
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean)
      .join(' ');
    return {
      anime_id: anime.id,
      anime_title: anime.title,
      anime_title_romaji: anime.titleRomaji ?? null,
      anime_slug: anime.slug,
      anime_year: normalizeAnimeYear(anime.year),
      anime_season: normalizeAnimeSeason(anime.season),
      episodes_total: 0,
      episodes_with_file: 0,
      subtitles_total: 0,
      subtitles_with_file: 0,
      subtitle_packs_with_file: 0,
      total_downloads: 0,
      downloads_last_7d: 0,
      downloads_last_30d: 0,
      last_accessed: null,
      countedKeys: new Set(),
      searchBlob,
    };
  }

  private getOrCreateAnimeDownloadAgg(
    byAnime: Map<string, AnimeDownloadAggInternal>,
    anime: AnimeMetaForDownloadAgg,
  ): AnimeDownloadAggInternal {
    let agg = byAnime.get(anime.id);
    if (!agg) {
      agg = this.createAnimeDownloadAgg(anime);
      byAnime.set(anime.id, agg);
    }
    return agg;
  }

  private mergeBotFileIntoAnimeAgg(
    agg: AnimeDownloadAggInternal,
    fileKey: string | null | undefined,
    fileMap: Map<string, BotFile>,
  ): void {
    const key = String(fileKey ?? '').trim();
    if (!key) return;
    const file = fileMap.get(key);
    if (!file) return;

    if (!agg.countedKeys.has(key)) {
      agg.countedKeys.add(key);
      agg.total_downloads += file.downloads ?? 0;
    }

    const accessed = file.lastAccessed;
    if (accessed && (!agg.last_accessed || accessed > agg.last_accessed)) {
      agg.last_accessed = accessed;
    }
  }

  private mapAnimeDownloadAggToRow(
    agg: AnimeDownloadAggInternal,
  ): AnimeDownloadStatRow {
    return {
      anime_id: agg.anime_id,
      anime_title: agg.anime_title,
      anime_title_romaji: agg.anime_title_romaji,
      anime_slug: agg.anime_slug,
      anime_year: agg.anime_year,
      anime_season: agg.anime_season,
      total_downloads: agg.total_downloads,
      downloads_last_7d: agg.downloads_last_7d,
      downloads_last_30d: agg.downloads_last_30d,
      unique_file_keys: agg.countedKeys.size,
      episodes_with_file: agg.episodes_with_file,
      episodes_total: agg.episodes_total,
      subtitles_with_file: agg.subtitles_with_file,
      subtitles_total: agg.subtitles_total,
      subtitle_packs_with_file: agg.subtitle_packs_with_file,
      last_accessed: agg.last_accessed?.toISOString?.() ?? null,
    };
  }

  private async loadEpisodePackItemsBySlug(
    packSlugs: string[],
  ): Promise<Map<string, { pack: FilePack; items: FilePackItem[] }>> {
    const uniqueSlugs = [
      ...new Set(packSlugs.map((s) => s.trim()).filter(Boolean)),
    ];
    const result = new Map<string, { pack: FilePack; items: FilePackItem[] }>();
    if (uniqueSlugs.length === 0) return result;

    const packs = await this.packsRepo.find({
      where: { slug: In(uniqueSlugs) },
    });
    if (packs.length === 0) return result;

    const packById = new Map(packs.map((p) => [p.id, p]));
    const items = await this.packItemsRepo.find({
      where: { packId: In(packs.map((p) => p.id)) },
      order: { sortOrder: 'ASC' },
    });

    for (const pack of packs) {
      result.set(pack.slug, { pack, items: [] });
    }
    for (const item of items) {
      const pack = packById.get(item.packId);
      if (!pack) continue;
      const bucket = result.get(pack.slug);
      if (bucket) bucket.items.push(item);
    }

    return result;
  }

  private async getLeanAnimeDownloadBaseIndex(): Promise<{
    baseRows: Omit<
      AnimeDownloadStatRow,
      'downloads_last_7d' | 'downloads_last_30d'
    >[];
    keysByAnimeId: Map<string, string[]>;
    searchBlobByAnimeId: Map<string, string>;
  }> {
    const now = Date.now();
    if (
      this.animeDownloadIndexCache &&
      this.animeDownloadIndexCache.expiresAt > now
    ) {
      return {
        baseRows: this.animeDownloadIndexCache.baseRows,
        keysByAnimeId: this.animeDownloadIndexCache.keysByAnimeId,
        searchBlobByAnimeId: this.animeDownloadIndexCache.searchBlobByAnimeId,
      };
    }

    const [animeRaw, episodesRaw, subtitlesRaw, subtitlePacksRaw] =
      await Promise.all([
        this.animeRepo
          .createQueryBuilder('a')
          .select('a.id', 'id')
          .addSelect('a.title', 'title')
          .addSelect('a.titleRomaji', 'title_romaji')
          .addSelect('a.slug', 'slug')
          .addSelect('a.year', 'year')
          .addSelect('a.season', 'season')
          .addSelect('a.episodePackLink', 'episode_pack_link')
          .getRawMany<{
            id: string;
            title: string;
            title_romaji: string | null;
            slug: string | null;
            year: number | null;
            season: string | null;
            episode_pack_link: string | null;
          }>(),
        this.episodeRepo
          .createQueryBuilder('e')
          .select('e.animeId', 'anime_id')
          .addSelect('e.downloadLink', 'download_link')
          .getRawMany<{ anime_id: string; download_link: string | null }>(),
        this.subtitleRepo
          .createQueryBuilder('s')
          .select('s.animeId', 'anime_id')
          .addSelect('s.subtitleLink', 'subtitle_link')
          .getRawMany<{ anime_id: string; subtitle_link: string | null }>(),
        this.subtitlePackRepo
          .createQueryBuilder('sp')
          .select('sp.animeId', 'anime_id')
          .addSelect('sp.subtitleLink', 'subtitle_link')
          .getRawMany<{ anime_id: string; subtitle_link: string | null }>(),
      ]);

    const animeById = new Map<string, AnimeMetaForDownloadAgg>();
    const packSlugByAnimeId = new Map<string, string>();
    for (const row of animeRaw) {
      animeById.set(row.id, {
        id: row.id,
        title: row.title,
        titleRomaji: row.title_romaji,
        slug: row.slug,
        year: row.year,
        season: row.season,
      });
      if (row.episode_pack_link) {
        const slug = parseTelegramPackSlugFromLink(row.episode_pack_link);
        if (slug) packSlugByAnimeId.set(row.id, slug);
      }
    }

    const episodePackBySlug = await this.loadEpisodePackItemsBySlug([
      ...packSlugByAnimeId.values(),
    ]);

    const allKeys = new Set<string>();
    const absorbKey = (key: string | null | undefined) => {
      const clean = String(key ?? '').trim();
      if (clean) allKeys.add(clean);
    };

    for (const ep of episodesRaw)
      absorbKey(parseTelegramFileKeyFromLink(ep.download_link));
    for (const row of subtitlesRaw)
      absorbKey(parseTelegramFileKeyFromLink(row.subtitle_link));
    for (const row of subtitlePacksRaw)
      absorbKey(parseTelegramFileKeyFromLink(row.subtitle_link));
    for (const { items } of episodePackBySlug.values()) {
      for (const item of items) absorbKey(item.fileKey);
    }

    const filesRaw =
      allKeys.size > 0
        ? await this.filesRepo
            .createQueryBuilder('f')
            .select('f.key', 'key')
            .addSelect('f.downloads', 'downloads')
            .addSelect('f.lastAccessed', 'last_accessed')
            .where('f.key IN (:...keys)', { keys: [...allKeys] })
            .getRawMany<{
              key: string;
              downloads: number | string | null;
              last_accessed: Date | string | null;
            }>()
        : [];
    const fileMap = new Map<string, BotFile>();
    for (const f of filesRaw) {
      fileMap.set(f.key, {
        key: f.key,
        downloads: Number(f.downloads) || 0,
        lastAccessed:
          f.last_accessed instanceof Date
            ? f.last_accessed
            : f.last_accessed
              ? new Date(String(f.last_accessed))
              : null,
      } as BotFile);
    }

    const byAnime = new Map<string, AnimeDownloadAggInternal>();

    for (const ep of episodesRaw) {
      const anime = animeById.get(ep.anime_id);
      if (!anime) continue;
      const agg = this.getOrCreateAnimeDownloadAgg(byAnime, anime);
      agg.episodes_total += 1;
      const fileKey = parseTelegramFileKeyFromLink(ep.download_link);
      if (fileKey && fileMap.has(fileKey)) {
        agg.episodes_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }
    }

    for (const row of subtitlesRaw) {
      const anime = animeById.get(row.anime_id);
      if (!anime) continue;
      const agg = this.getOrCreateAnimeDownloadAgg(byAnime, anime);
      agg.subtitles_total += 1;
      const fileKey = parseTelegramFileKeyFromLink(row.subtitle_link);
      if (fileKey && fileMap.has(fileKey)) {
        agg.subtitles_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }
    }

    for (const row of subtitlePacksRaw) {
      const anime = animeById.get(row.anime_id);
      if (!anime) continue;
      const agg = this.getOrCreateAnimeDownloadAgg(byAnime, anime);
      const fileKey = parseTelegramFileKeyFromLink(row.subtitle_link);
      if (fileKey && fileMap.has(fileKey)) {
        agg.subtitle_packs_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }
    }

    for (const [animeId, packSlug] of packSlugByAnimeId.entries()) {
      const anime = animeById.get(animeId);
      const packBucket = episodePackBySlug.get(packSlug);
      if (!anime || !packBucket) continue;
      const agg = this.getOrCreateAnimeDownloadAgg(byAnime, anime);
      for (const item of packBucket.items) {
        this.mergeBotFileIntoAnimeAgg(agg, item.fileKey, fileMap);
      }
    }

    const baseRows: Omit<
      AnimeDownloadStatRow,
      'downloads_last_7d' | 'downloads_last_30d'
    >[] = [...byAnime.values()].map((agg) => {
      const full = this.mapAnimeDownloadAggToRow(agg);
      const { downloads_last_7d, downloads_last_30d, ...base } = full;
      void downloads_last_7d;
      void downloads_last_30d;
      return base;
    });

    const keysByAnimeId = new Map(
      [...byAnime.values()].map((agg) => [agg.anime_id, [...agg.countedKeys]]),
    );

    const searchBlobByAnimeId = new Map(
      [...byAnime.values()].map((agg) => [agg.anime_id, agg.searchBlob]),
    );

    this.animeDownloadIndexCache = {
      baseRows,
      keysByAnimeId,
      searchBlobByAnimeId,
      expiresAt: now + 120_000,
    };

    return { baseRows, keysByAnimeId, searchBlobByAnimeId };
  }

  private async buildAnimeDownloadIndex(
    range?: ResolvedDownloadDateRange,
  ): Promise<{
    listRows: AnimeDownloadStatRow[];
    keysByAnimeId: Map<string, string[]>;
    searchBlobByAnimeId: Map<string, string>;
  }> {
    const { baseRows, keysByAnimeId, searchBlobByAnimeId } =
      await this.getLeanAnimeDownloadBaseIndex();
    const [periodRows, rangeCounts] = await Promise.all([
      this.hydrateAnimeDownloadPeriodStats(baseRows, keysByAnimeId),
      range
        ? this.loadFileKeyEventRangeCounts(range, true)
        : Promise.resolve(null),
    ]);
    const listRows = rangeCounts
      ? periodRows.map((row) => {
          const keys = keysByAnimeId.get(row.anime_id) ?? [];
          let cur = 0;
          let prev = 0;
          for (const k of keys) {
            const c = rangeCounts.get(k);
            if (!c) continue;
            cur += c.cur;
            prev += c.prev;
          }
          return {
            ...row,
            downloads_in_range: cur,
            prev_downloads: prev,
            change_percent: calcChangePercent(cur, prev),
          };
        })
      : periodRows;
    return { listRows, keysByAnimeId, searchBlobByAnimeId };
  }

  private filterSortAnimeDownloadRows(
    listRows: AnimeDownloadStatRow[],
    searchBlobByAnimeId: Map<string, string>,
    query: ListAnimeDownloadStatsQueryDto,
  ): AnimeDownloadStatRow[] {
    const sortDir = query.sortDir === 'asc' ? 1 : -1;
    const sortBy = query.sortBy ?? 'downloads';
    const search = String(query.search ?? '')
      .trim()
      .toLowerCase();

    let filtered = listRows;

    if (query.year != null) {
      filtered = filtered.filter((row) => row.anime_year === query.year);
    }
    if (query.season?.trim()) {
      const season = query.season.trim().toUpperCase();
      filtered = filtered.filter(
        (row) => (row.anime_season ?? '').toUpperCase() === season,
      );
    }

    if (search) {
      const tokens = splitFileSearchTokens(search);
      filtered = filtered.filter((row) => {
        const blob =
          searchBlobByAnimeId.get(row.anime_id) ??
          [row.anime_title, row.anime_slug]
            .map((v) => String(v ?? '').toLowerCase())
            .join(' ');
        return tokens.every((token) => blob.includes(token.toLowerCase()));
      });
    }

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'title':
          cmp = a.anime_title.localeCompare(b.anime_title, 'fa');
          break;
        case 'last_accessed': {
          const at = a.last_accessed ? Date.parse(a.last_accessed) : 0;
          const bt = b.last_accessed ? Date.parse(b.last_accessed) : 0;
          cmp = at - bt;
          break;
        }
        case 'episodes':
          cmp = a.episodes_with_file - b.episodes_with_file;
          break;
        case 'downloads_7d':
          cmp = a.downloads_last_7d - b.downloads_last_7d;
          break;
        case 'downloads_30d':
          cmp = a.downloads_last_30d - b.downloads_last_30d;
          break;
        case 'downloads_range':
          cmp =
            (a.downloads_in_range ?? a.downloads_last_30d) -
            (b.downloads_in_range ?? b.downloads_last_30d);
          break;
        case 'downloads':
        default:
          cmp = a.total_downloads - b.total_downloads;
          break;
      }
      return cmp * sortDir;
    });

    return filtered;
  }

  private animeDownloadFilterOptions(listRows: AnimeDownloadStatRow[]) {
    const years = new Set<number>();
    const seasons = new Set<string>();
    for (const row of listRows) {
      if (row.anime_year != null) years.add(row.anime_year);
      if (row.anime_season) seasons.add(row.anime_season);
    }
    return {
      years: [...years].sort((a, b) => b - a),
      seasons: ['WINTER', 'SPRING', 'SUMMER', 'FALL'].filter((s) =>
        seasons.has(s),
      ),
    };
  }

  async listAnimeDownloadStats(query: ListAnimeDownloadStatsQueryDto): Promise<{
    items: AnimeDownloadStatRow[];
    total: number;
    filter_options: { years: number[]; seasons: string[] };
  }> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 25;
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });

    const { listRows, keysByAnimeId, searchBlobByAnimeId } =
      await this.buildAnimeDownloadIndex(range);
    const filter_options = this.animeDownloadFilterOptions(listRows);
    const filtered = this.filterSortAnimeDownloadRows(
      listRows,
      searchBlobByAnimeId,
      query,
    );

    const total = filtered.length;
    const pageRows = filtered.slice((page - 1) * limit, page * limit);
    const sparklines = await this.buildAnimeSparklines(
      pageRows.map((r) => r.anime_id),
      keysByAnimeId,
      range,
    );
    const items = pageRows.map((r) => ({
      ...r,
      sparkline: sparklines.get(r.anime_id) ?? [],
    }));
    return { items, total, filter_options };
  }

  async exportAnimeDownloadStatsCsv(
    query: ListAnimeDownloadStatsQueryDto,
  ): Promise<string> {
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });
    const { listRows, searchBlobByAnimeId } =
      await this.buildAnimeDownloadIndex(range);
    const items = this.filterSortAnimeDownloadRows(
      listRows,
      searchBlobByAnimeId,
      query,
    );

    const header = [
      'anime_id',
      'anime_title',
      'anime_slug',
      'anime_year',
      'anime_season',
      'downloads_in_range',
      'prev_downloads',
      'change_percent',
      'total_downloads',
      'downloads_last_7d',
      'downloads_last_30d',
      'unique_file_keys',
      'episodes_with_file',
      'episodes_total',
      'subtitles_with_file',
      'subtitles_total',
      'subtitle_packs_with_file',
      'last_accessed',
    ];

    const rows = items.map((row) =>
      [
        row.anime_id,
        row.anime_title,
        row.anime_slug,
        row.anime_year,
        row.anime_season,
        row.downloads_in_range ?? 0,
        row.prev_downloads ?? 0,
        row.change_percent ?? '',
        row.total_downloads,
        row.downloads_last_7d,
        row.downloads_last_30d,
        row.unique_file_keys,
        row.episodes_with_file,
        row.episodes_total,
        row.subtitles_with_file,
        row.subtitles_total,
        row.subtitle_packs_with_file,
        row.last_accessed,
      ]
        .map((cell) => this.escapeCsvCell(cell))
        .join(','),
    );

    return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
  }

  async getAnimeDownloadStatDetail(
    animeId: string,
    query?: { from?: string; to?: string },
  ): Promise<AnimeDownloadStatDetail> {
    const id = String(animeId ?? '').trim();
    if (!isUuid(id)) throw new BadRequestException('invalid anime id');

    const anime = await this.animeRepo.findOne({ where: { id } });
    if (!anime) throw new NotFoundException('anime not found');

    const [episodes, subtitles, subtitlePacks] = await Promise.all([
      this.episodeRepo.find({
        where: { animeId: id },
        order: { episodeNumber: 'ASC' },
      }),
      this.subtitleRepo.find({
        where: { animeId: id },
        order: { episodeNumber: 'ASC' },
      }),
      this.subtitlePackRepo.find({
        where: { animeId: id },
        order: { title: 'ASC' },
      }),
    ]);

    const episodePackSlug = parseTelegramPackSlugFromLink(
      anime.episodePackLink,
    );
    const episodePackBySlug =
      episodePackSlug != null
        ? await this.loadEpisodePackItemsBySlug([episodePackSlug])
        : new Map<string, { pack: FilePack; items: FilePackItem[] }>();
    const episodePackBucket = episodePackSlug
      ? episodePackBySlug.get(episodePackSlug)
      : undefined;

    const allKeys = new Set<string>();
    const absorbKey = (key: string | null | undefined) => {
      const clean = String(key ?? '').trim();
      if (clean) allKeys.add(clean);
    };

    for (const ep of episodes)
      absorbKey(parseTelegramFileKeyFromLink(ep.downloadLink));
    for (const row of subtitles)
      absorbKey(parseTelegramFileKeyFromLink(row.subtitleLink));
    for (const row of subtitlePacks)
      absorbKey(parseTelegramFileKeyFromLink(row.subtitleLink));
    if (episodePackBucket) {
      for (const item of episodePackBucket.items) absorbKey(item.fileKey);
    }

    const files =
      allKeys.size > 0
        ? await this.filesRepo.find({ where: { key: In([...allKeys]) } })
        : [];
    const fileMap = new Map(files.map((f) => [f.key, f]));

    const agg = this.createAnimeDownloadAgg(anime);

    const episodeRows: AnimeEpisodeDownloadStatRow[] = [];
    for (const ep of episodes) {
      const fileKey = parseTelegramFileKeyFromLink(ep.downloadLink);
      const file = fileKey ? fileMap.get(fileKey) : undefined;
      if (fileKey && file) {
        agg.episodes_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }
      agg.episodes_total += 1;

      episodeRows.push({
        episode_id: ep.id,
        episode_number: ep.episodeNumber,
        file_key: fileKey,
        file_name: file?.fileName ?? null,
        downloads: file?.downloads ?? 0,
        last_accessed: file?.lastAccessed?.toISOString?.() ?? null,
      });
    }

    const subtitleRows: AnimeSubtitleDownloadStatRow[] = [];
    for (const row of subtitles) {
      const fileKey = parseTelegramFileKeyFromLink(row.subtitleLink);
      const file = fileKey ? fileMap.get(fileKey) : undefined;
      agg.subtitles_total += 1;
      if (fileKey && file) {
        agg.subtitles_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }

      subtitleRows.push({
        subtitle_id: row.id,
        episode_number: row.episodeNumber,
        file_key: fileKey,
        file_name: file?.fileName ?? null,
        downloads: file?.downloads ?? 0,
        last_accessed: file?.lastAccessed?.toISOString?.() ?? null,
      });
    }

    const subtitlePackRows: AnimeSubtitlePackDownloadStatRow[] = [];
    for (const row of subtitlePacks) {
      const fileKey = parseTelegramFileKeyFromLink(row.subtitleLink);
      const file = fileKey ? fileMap.get(fileKey) : undefined;
      if (fileKey && file) {
        agg.subtitle_packs_with_file += 1;
        this.mergeBotFileIntoAnimeAgg(agg, fileKey, fileMap);
      }

      subtitlePackRows.push({
        pack_id: row.id,
        title: row.title,
        file_key: fileKey,
        file_name: file?.fileName ?? null,
        downloads: file?.downloads ?? 0,
        last_accessed: file?.lastAccessed?.toISOString?.() ?? null,
      });
    }

    let episodePack: AnimeEpisodePackDownloadStat | null = null;
    if (episodePackBucket) {
      const packItems: AnimeEpisodePackItemDownloadStatRow[] = [];
      for (const item of episodePackBucket.items) {
        const file = fileMap.get(item.fileKey);
        this.mergeBotFileIntoAnimeAgg(agg, item.fileKey, fileMap);
        packItems.push({
          file_key: item.fileKey,
          file_name: file?.fileName ?? null,
          downloads: file?.downloads ?? 0,
          last_accessed: file?.lastAccessed?.toISOString?.() ?? null,
          sort_order: item.sortOrder,
        });
      }
      episodePack = {
        pack_slug: episodePackBucket.pack.slug,
        pack_title: episodePackBucket.pack.title,
        items: packItems,
      };
    }

    const range = resolveDownloadDateRange({
      from: query?.from,
      to: query?.to,
    });
    const [eventByKey, rangeByKey, dailyTrend, allRangeIndex] =
      await Promise.all([
        this.loadFileKeyEventPeriodCounts(),
        this.loadFileKeyEventRangeCounts(range, true),
        this.buildTrendForKeys(agg.countedKeys, range, 'day', true),
        this.buildAnimeDownloadIndex(range),
      ]);
    this.applyEventPeriodCountsToAnimeAgg(agg, eventByKey);

    let animeCur = 0;
    let animePrev = 0;
    for (const k of agg.countedKeys) {
      const c = rangeByKey.get(k);
      if (!c) continue;
      animeCur += c.cur;
      animePrev += c.prev;
    }

    const totalRangeAcrossAll = allRangeIndex.listRows.reduce(
      (acc, r) => acc + (r.downloads_in_range ?? 0),
      0,
    );
    const sortedByRange = [...allRangeIndex.listRows].sort(
      (a, b) => (b.downloads_in_range ?? 0) - (a.downloads_in_range ?? 0),
    );
    const rankIdx = sortedByRange.findIndex((r) => r.anime_id === id);
    const rank = rankIdx >= 0 ? rankIdx + 1 : null;
    const sharePercent =
      totalRangeAcrossAll > 0
        ? Math.round((animeCur / totalRangeAcrossAll) * 1000) / 10
        : null;

    const attachDelta = <T extends { file_key: string | null }>(row: T) => {
      const c = row.file_key ? rangeByKey.get(row.file_key) : undefined;
      const cur = c?.cur ?? 0;
      const prev = c?.prev ?? 0;
      return {
        ...row,
        downloads_in_range: cur,
        prev_downloads: prev,
        change_percent: calcChangePercent(cur, prev),
      };
    };

    const summary = this.mapAnimeDownloadAggToRow(agg);

    return {
      ...summary,
      from: range.from,
      to: range.to,
      downloads_in_range: animeCur,
      prev_downloads: animePrev,
      change_percent: calcChangePercent(animeCur, animePrev),
      share_percent: sharePercent,
      rank,
      episodes: episodeRows.map(attachDelta),
      subtitles: subtitleRows.map(attachDelta),
      subtitle_packs: subtitlePackRows.map(attachDelta),
      episode_pack: episodePack
        ? {
            ...episodePack,
            items: episodePack.items.map(attachDelta),
          }
        : null,
      daily_trend: dailyTrend,
    };
  }

  async listDownloadStats(
    query: ListFilesStatsQueryDto,
  ): Promise<{ items: FileDownloadStatRow[]; total: number }> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 25;
    const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';
    const hasRange =
      Boolean(query.from) ||
      Boolean(query.to) ||
      query.sortBy === 'downloads_range';
    const range = hasRange
      ? resolveDownloadDateRange({ from: query.from, to: query.to })
      : null;

    const referencedKeys = this.needsReferencedKeysForDownloadFilters(query)
      ? await this.getReferencedFileKeysSet()
      : undefined;

    const qb = this.filesRepo.createQueryBuilder('f');
    this.applyDownloadListFilters(qb, query, referencedKeys);

    const total = await qb.clone().getCount();
    let files: BotFile[];
    let rangeCounts: Map<string, { cur: number; prev: number }> | null = null;

    if (query.sortBy === 'downloads_range' && range) {
      rangeCounts = await this.loadFileKeyEventRangeCounts(range, true);
      const matched = await qb
        .select('f.key', 'key')
        .addSelect('f.downloads', 'downloads')
        .getRawMany<{ key: string; downloads: number | string | null }>();
      const dir = sortDir === 'ASC' ? 1 : -1;
      matched.sort((a, b) => {
        const ac = rangeCounts!.get(a.key)?.cur ?? 0;
        const bc = rangeCounts!.get(b.key)?.cur ?? 0;
        if (ac !== bc) return (ac - bc) * dir;
        const ad = Number(a.downloads) || 0;
        const bd = Number(b.downloads) || 0;
        if (ad !== bd) return (ad - bd) * dir;
        return a.key.localeCompare(b.key);
      });
      const pageKeys = matched
        .slice((page - 1) * limit, page * limit)
        .map((r) => r.key);
      if (pageKeys.length === 0) {
        files = [];
      } else {
        const loaded = await this.filesRepo.find({
          where: { key: In(pageKeys) },
        });
        const byKey = new Map(loaded.map((f) => [f.key, f]));
        files = pageKeys
          .map((k) => byKey.get(k))
          .filter((f): f is BotFile => Boolean(f));
      }
    } else {
      files = await qb
        .orderBy(this.sortColumn(query.sortBy), sortDir, 'NULLS LAST')
        .addOrderBy('f.key', 'ASC')
        .skip((page - 1) * limit)
        .take(limit)
        .getMany();
      if (range && files.length > 0) {
        rangeCounts = await this.loadFileKeyEventRangeCounts(
          range,
          true,
          files.map((f) => f.key),
        );
      }
    }

    const catalogRefsByKey = await this.getCatalogRefsForKeys(
      files.map((f) => f.key),
    );

    return {
      items: files.map((f) => {
        const base = this.mapFileStat(f, catalogRefsByKey.get(f.key) ?? []);
        if (!rangeCounts) return base;
        const c = rangeCounts.get(f.key);
        const cur = c?.cur ?? 0;
        const prev = c?.prev ?? 0;
        return {
          ...base,
          downloads_in_range: cur,
          prev_downloads: prev,
          change_percent: calcChangePercent(cur, prev),
        };
      }),
      total,
    };
  }

  async exportDownloadStatsCsv(query: ListFilesStatsQueryDto): Promise<string> {
    const { items } = await this.listDownloadStats({
      ...query,
      page: 1,
      limit: 5000,
    });

    const header = [
      'key',
      'file_name',
      'caption',
      'file_size',
      'downloads_in_range',
      'prev_downloads',
      'change_percent',
      'downloads',
      'is_active',
      'created_at',
      'last_accessed',
    ];

    const rows = items.map((row) =>
      [
        row.key,
        row.file_name,
        row.caption,
        row.file_size,
        row.downloads_in_range ?? '',
        row.prev_downloads ?? '',
        row.change_percent ?? '',
        row.downloads,
        row.is_active,
        row.created_at,
        row.last_accessed,
      ]
        .map((cell) => this.escapeCsvCell(cell))
        .join(','),
    );

    return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
  }

  private async getTopFileKeysByEventDays(
    days: number,
    limit = 10,
  ): Promise<{ file_key: string; count: number }[]> {
    const rows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select('e.fileKey', 'file_key')
      .addSelect('COUNT(*)', 'count')
      .where(`e.downloadedAt >= NOW() - INTERVAL '${days} days'`)
      .groupBy('e.fileKey')
      .orderBy('count', 'DESC')
      .limit(limit)
      .getRawMany<{ file_key: string; count: string }>();

    return rows
      .map((row) => ({
        file_key: String(row.file_key ?? '').trim(),
        count: Number(row.count) || 0,
      }))
      .filter((row) => row.file_key && row.count > 0);
  }

  private async buildFileLeaderboardEntries(
    ranked: { file_key: string; count: number }[],
  ): Promise<DownloadLeaderboardEntry[]> {
    if (ranked.length === 0) return [];

    const keys = ranked.map((row) => row.file_key);
    const files = await this.filesRepo.find({ where: { key: In(keys) } });
    const fileMap = new Map(files.map((f) => [f.key, f]));

    return ranked.map((row) => {
      const file = fileMap.get(row.file_key);
      return {
        id: row.file_key,
        label: file?.fileName?.trim() || row.file_key,
        value: row.count,
        file_key: row.file_key,
      };
    });
  }

  private async buildDownloadLeaderboards(): Promise<
    Record<DownloadLeaderboardKey, DownloadLeaderboardEntry[]>
  > {
    const [topFilesLifetime, topFiles7dRaw, topFiles30dRaw, animeRows] =
      await Promise.all([
        this.filesRepo.find({ order: { downloads: 'DESC' }, take: 10 }),
        this.getTopFileKeysByEventDays(7),
        this.getTopFileKeysByEventDays(30),
        this.buildAnimeDownloadIndex().then((r) => r.listRows),
      ]);

    const filesLifetime: DownloadLeaderboardEntry[] = topFilesLifetime.map(
      (file) => ({
        id: file.key,
        label: file.fileName?.trim() || file.key,
        value: file.downloads ?? 0,
        file_key: file.key,
      }),
    );

    const [files7d, files30d] = await Promise.all([
      this.buildFileLeaderboardEntries(topFiles7dRaw),
      this.buildFileLeaderboardEntries(topFiles30dRaw),
    ]);

    const animes7d = [...animeRows]
      .sort((a, b) => b.downloads_last_7d - a.downloads_last_7d)
      .slice(0, 10)
      .filter((row) => row.downloads_last_7d > 0)
      .map((row) => ({
        id: row.anime_id,
        label: row.anime_title,
        value: row.downloads_last_7d,
        anime_slug: row.anime_slug,
      }));

    const animes30d = [...animeRows]
      .sort((a, b) => b.downloads_last_30d - a.downloads_last_30d)
      .slice(0, 10)
      .filter((row) => row.downloads_last_30d > 0)
      .map((row) => ({
        id: row.anime_id,
        label: row.anime_title,
        value: row.downloads_last_30d,
        anime_slug: row.anime_slug,
      }));

    return {
      files_lifetime: filesLifetime,
      files_7d: files7d,
      files_30d: files30d,
      animes_7d: animes7d,
      animes_30d: animes30d,
    };
  }

  async getDownloadOverview(): Promise<FilesDownloadOverview> {
    const totalFiles = await this.filesRepo.count();

    const staleQb = this.filesRepo.createQueryBuilder('f');
    this.applyStaleFileFilter(staleQb);
    const staleFiles = await staleQb.getCount();

    const agg = await this.filesRepo
      .createQueryBuilder('f')
      .select('COALESCE(SUM(f.downloads), 0)', 'totalDownloads')
      .addSelect(
        'SUM(CASE WHEN f.isActive = true THEN 1 ELSE 0 END)',
        'activeFiles',
      )
      .addSelect(
        `SUM(CASE WHEN COALESCE(f.downloads, 0) = 0 THEN 1 ELSE 0 END)`,
        'neverDownloaded',
      )
      .addSelect(
        `SUM(CASE WHEN LOWER(f.fileName) LIKE '%.mkv' THEN 1 ELSE 0 END)`,
        'mkvFiles',
      )
      .addSelect(
        `SUM(CASE WHEN LOWER(f.fileName) LIKE '%.zip' THEN 1 ELSE 0 END)`,
        'zipFiles',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN LOWER(f.fileName) LIKE '%.mkv' THEN f.downloads ELSE 0 END), 0)`,
        'mkvDownloads',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN LOWER(f.fileName) LIKE '%.zip' THEN f.downloads ELSE 0 END), 0)`,
        'zipDownloads',
      )
      .getRawOne<{
        totalDownloads: string;
        activeFiles: string;
        neverDownloaded: string;
        mkvFiles: string;
        zipFiles: string;
        mkvDownloads: string;
        zipDownloads: string;
      }>();

    const totalDownloads = Number(agg?.totalDownloads) || 0;
    const activeFiles = Number(agg?.activeFiles) || 0;

    const eventStats = await this.getEventOverviewStats();
    const prevWeek = eventStats.downloadsPreviousWeek;
    const thisWeek = eventStats.downloadsThisWeek;
    const weekOverWeekChangePercent =
      prevWeek > 0
        ? Math.round(((thisWeek - prevWeek) / prevWeek) * 100)
        : thisWeek > 0
          ? 100
          : null;

    const leaderboards = await this.buildDownloadLeaderboards();
    const referencedKeys = await this.getReferencedFileKeysSet();
    let orphanFiles = totalFiles;
    let inactiveReferencedFiles = 0;
    if (referencedKeys.size > 0) {
      const refList = [...referencedKeys];
      orphanFiles = await this.filesRepo
        .createQueryBuilder('f')
        .where('f.key NOT IN (:...refList)', { refList })
        .getCount();
      inactiveReferencedFiles = await this.filesRepo
        .createQueryBuilder('f')
        .where('f.isActive = false')
        .andWhere('f.key IN (:...refList)', { refList })
        .getCount();
    }

    return {
      totalFiles,
      totalDownloads,
      orphanFiles,
      inactiveReferencedFiles,
      activeFiles,
      inactiveFiles: totalFiles - activeFiles,
      downloadsLast24h: eventStats.downloadsLast24h,
      downloadsLast7d: eventStats.downloadsLast7d,
      downloadsLast30d: eventStats.downloadsLast30d,
      downloadsThisWeek: eventStats.downloadsThisWeek,
      downloadsPreviousWeek: eventStats.downloadsPreviousWeek,
      weekOverWeekChangePercent,
      dailyTrend: eventStats.dailyTrend,
      eventTrackingSince: eventStats.eventTrackingSince,
      neverDownloaded: Number(agg?.neverDownloaded) || 0,
      staleFiles,
      mkvFiles: Number(agg?.mkvFiles) || 0,
      zipFiles: Number(agg?.zipFiles) || 0,
      mkvDownloads: Number(agg?.mkvDownloads) || 0,
      zipDownloads: Number(agg?.zipDownloads) || 0,
      leaderboards,
    };
  }

  async searchPicker(
    query: FilePickerSearchQueryDto | FilePickerSearchBodyDto,
  ): Promise<FilePickerItemRow[]> {
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const searchText = String(query.query ?? '').trim();
    const extraTerms = [
      ...new Set(
        (query.matchAnyTerms ?? [])
          .map((t) => String(t).trim())
          .filter(Boolean),
      ),
    ];
    if (!searchText && extraTerms.length === 0) return [];

    const fetchMatches = async (term: string, fileNameOnly: boolean) => {
      const qb = this.filesRepo.createQueryBuilder('f').take(limit);
      if (query.activeOnly) qb.andWhere('f.isActive = true');
      this.applyFileExtensionFilter(qb, query.fileExtension);
      this.applyFileSearch(qb, term, fileNameOnly);
      this.applyPickerOrder(qb);
      const rows = await qb.getMany();
      return rows.map((f) => this.mapPicker(f));
    };

    const byKey = new Map<string, FilePickerItemRow>();
    const addRows = (rows: FilePickerItemRow[]) => {
      for (const row of rows) {
        if (!byKey.has(row.key)) byKey.set(row.key, row);
        if (byKey.size >= limit) break;
      }
    };

    if (searchText) addRows(await fetchMatches(searchText, false));
    for (const term of extraTerms) {
      if (byKey.size >= limit) break;
      addRows(await fetchMatches(term, true));
    }

    return [...byKey.values()].slice(0, limit);
  }

  async getPickerByKey(key: string): Promise<FilePickerItemRow | null> {
    const fileKey = String(key ?? '').trim();
    if (!fileKey) return null;
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    return file ? this.mapPicker(file) : null;
  }

  async getPickerByKeys(keysRaw: string): Promise<FilePickerItemRow[]> {
    const keys = [
      ...new Set(
        String(keysRaw ?? '')
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    ];
    if (keys.length === 0) return [];
    const files = await this.filesRepo.find({ where: { key: In(keys) } });
    return files.map((f) => this.mapPicker(f));
  }

  async getRecentPicker(
    query: FilePickerRecentQueryDto,
  ): Promise<FilePickerItemRow[]> {
    const limit = query.limit && query.limit > 0 ? query.limit : 30;
    const exts = String(query.fileExtension ?? '')
      .split(',')
      .map((part) => part.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    if (exts.length === 0) return [];

    const qb = this.filesRepo.createQueryBuilder('f').take(limit);
    this.applyFileExtensionFilter(qb, query.fileExtension);
    if (query.activeOnly !== false) qb.andWhere('f.isActive = true');
    this.applyPickerOrder(qb);
    const rows = await qb.getMany();
    return rows.map((f) => this.mapPicker(f));
  }

  private async packItemStats(
    ids: string[],
  ): Promise<
    Map<string, { total: number; inactive: number; missing: number }>
  > {
    const map = new Map<
      string,
      { total: number; inactive: number; missing: number }
    >();
    if (ids.length === 0) return map;
    const rows = await this.packItemsRepo
      .createQueryBuilder('i')
      .leftJoin('i.file', 'f')
      .select('i.packId', 'pack_id')
      .addSelect('COUNT(*)', 'total')
      .addSelect(
        'SUM(CASE WHEN f.key IS NOT NULL AND f.is_active = false THEN 1 ELSE 0 END)',
        'inactive',
      )
      .addSelect('SUM(CASE WHEN f.key IS NULL THEN 1 ELSE 0 END)', 'missing')
      .where('i.packId IN (:...ids)', { ids })
      .groupBy('i.packId')
      .getRawMany<{
        pack_id: string;
        total: string;
        inactive: string;
        missing: string;
      }>();
    for (const row of rows) {
      map.set(String(row.pack_id), {
        total: Number(row.total) || 0,
        inactive: Number(row.inactive) || 0,
        missing: Number(row.missing) || 0,
      });
    }
    return map;
  }

  /** Anime whose episode_pack_link points at pack_<slug>. One query for all packs. */
  private async linkedAnimesBySlug(
    slugs: string[],
  ): Promise<Map<string, LinkedAnimeRef[]>> {
    const map = new Map<string, LinkedAnimeRef[]>();
    const wanted = new Set(slugs.map((x) => x.toLowerCase()));
    if (wanted.size === 0) return map;
    const animes = await this.animeRepo
      .createQueryBuilder('a')
      .select(['a.id', 'a.title', 'a.slug', 'a.episodePackLink'])
      .where('a.episode_pack_link IS NOT NULL')
      .andWhere("a.episode_pack_link ILIKE '%pack_%'")
      .getMany();
    for (const anime of animes) {
      const link = String(anime.episodePackLink ?? '');
      const re = /pack_([A-Za-z0-9_-]+)/g;
      const seen = new Set<string>();
      let m: RegExpExecArray | null;
      while ((m = re.exec(link))) {
        const slug = m[1].toLowerCase().replace(/-+$/, '');
        if (!wanted.has(slug) || seen.has(slug)) continue;
        seen.add(slug);
        const list = map.get(slug) ?? [];
        list.push({
          id: String(anime.id),
          title: anime.title ?? null,
          slug: anime.slug ?? null,
        });
        map.set(slug, list);
      }
    }
    return map;
  }

  private async toPackRows(packs: FilePack[]): Promise<FilePackRow[]> {
    if (packs.length === 0) return [];
    const [stats, linked] = await Promise.all([
      this.packItemStats(packs.map((p) => p.id)),
      this.linkedAnimesBySlug(packs.map((p) => p.slug)),
    ]);
    return packs.map((pack) => {
      const st = stats.get(pack.id);
      return {
        id: pack.id,
        slug: pack.slug,
        title: pack.title,
        description: pack.description,
        is_active: pack.isActive !== false,
        created_at: pack.createdAt?.toISOString?.() ?? null,
        file_count: st?.total ?? 0,
        inactive_file_count: st?.inactive ?? 0,
        missing_file_count: st?.missing ?? 0,
        linked_animes: linked.get(pack.slug.toLowerCase()) ?? [],
      };
    });
  }

  async listPacks(query: { search?: string } = {}): Promise<FilePackRow[]> {
    const packs = await this.packsRepo.find({
      order: { createdAt: 'DESC' },
    });
    const rows = await this.toPackRows(packs);
    const term = String(query.search ?? '')
      .trim()
      .toLowerCase();
    if (!term) return rows;
    const linkSlug = extractPackSlugFromSearch(term);
    if (linkSlug) return rows.filter((r) => r.slug.toLowerCase() === linkSlug);
    return rows.filter(
      (r) =>
        r.slug.toLowerCase().includes(term) ||
        String(r.title ?? '')
          .toLowerCase()
          .includes(term) ||
        r.linked_animes.some((a) =>
          String(a.title ?? '')
            .toLowerCase()
            .includes(term),
        ),
    );
  }

  async getPack(id: string): Promise<FilePackRow> {
    this.assertPackId(id);
    const pack = await this.packsRepo.findOne({ where: { id: id.trim() } });
    if (!pack) throw new NotFoundException('پک پیدا نشد');
    const [row] = await this.toPackRows([pack]);
    return row;
  }

  private requirePackSlug(value: unknown): string {
    const slug = normalizeFilePackSlug(value);
    if (!slug) {
      throw new BadRequestException(
        'اسلاگ پک الزامی است و فقط شامل حروف انگلیسی، عدد و خط تیره است',
      );
    }
    return slug;
  }

  private slugTakenMessage(slug: string): string {
    return 'پکی با اسلاگ «' + slug + '» از قبل وجود دارد';
  }

  private async assertSlugFree(slug: string, exceptId?: string): Promise<void> {
    const all = await this.packsRepo.find({ select: { id: true, slug: true } });
    const other = all.find((p) => String(p.slug ?? '').toLowerCase() === slug);
    if (other && other.id !== exceptId) {
      throw new ConflictException(this.slugTakenMessage(slug));
    }
  }

  private isUniqueViolation(err: unknown): boolean {
    const e = err as { code?: string; driverError?: { code?: string } };
    return e?.code === '23505' || e?.driverError?.code === '23505';
  }

  /**
   * Edit with id: updates only that pack (404 if missing), never creates.
   * Without id (anime editor "build pack"): reuse the pack with this slug or create it.
   */
  async upsertPack(dto: UpsertFilePackDto): Promise<FilePackRow> {
    const slug = this.requirePackSlug(dto.slug);
    const title = String(dto.title ?? '').trim();
    if (!title) throw new BadRequestException('عنوان پک نمی‌تواند خالی باشد');

    let pack: FilePack | null = null;
    const id = String(dto.id ?? '').trim();
    if (id) {
      if (!isUuid(id)) throw new BadRequestException('invalid pack id');
      pack = await this.packsRepo.findOne({ where: { id } });
      if (!pack) throw new NotFoundException('پک پیدا نشد');
    } else {
      const all = await this.packsRepo.find();
      pack =
        all.find((p) => String(p.slug ?? '').toLowerCase() === slug) ?? null;
    }
    await this.assertSlugFree(slug, pack?.id);
    if (!pack) pack = this.packsRepo.create();

    pack.slug = slug;
    pack.title = title;
    pack.description =
      dto.description != null ? String(dto.description).trim() || null : null;
    pack.isActive = Boolean(dto.is_active);

    let saved: FilePack;
    try {
      saved = await this.packsRepo.save(pack);
    } catch (err) {
      if (this.isUniqueViolation(err)) {
        throw new ConflictException(this.slugTakenMessage(slug));
      }
      throw err;
    }
    const [row] = await this.toPackRows([saved]);
    return row;
  }

  async createPack(dto: CreateFilePackDto): Promise<FilePackRow> {
    const slug = this.requirePackSlug(dto.slug);
    const title = String(dto.title ?? '').trim();
    if (!title) {
      throw new BadRequestException('عنوان پک نمی‌تواند خالی باشد');
    }
    await this.assertSlugFree(slug);

    const pack = this.packsRepo.create({
      slug,
      title,
      description:
        dto.description != null ? String(dto.description).trim() || null : null,
      isActive: dto.is_active ?? true,
    });

    let saved: FilePack;
    try {
      saved = await this.packsRepo.save(pack);
    } catch (err: unknown) {
      if (this.isUniqueViolation(err)) {
        throw new ConflictException(this.slugTakenMessage(slug));
      }
      throw err;
    }
    const [row] = await this.toPackRows([saved]);
    return row;
  }

  async deletePack(id: string): Promise<void> {
    this.assertPackId(id);
    await this.packItemsRepo.manager.transaction(async (em) => {
      await em.delete(FilePackItem, { packId: id });
      await em.delete(FilePack, { id });
    });
  }

  async listPackItems(packId: string): Promise<FilePackItemRow[]> {
    this.assertPackId(packId);
    const items = await this.packItemsRepo.find({
      where: { packId },
      relations: { file: true },
      order: { sortOrder: 'ASC' },
    });

    return items.map((item) => ({
      pack_id: item.packId,
      file_key: item.fileKey,
      sort_order: item.sortOrder ?? 0,
      created_at: item.createdAt?.toISOString?.() ?? null,
      file_name: item.file?.fileName ?? null,
      file_size:
        item.file?.fileSize != null ? Number(item.file.fileSize) || 0 : null,
      is_active: item.file ? item.file.isActive !== false : null,
      downloads: item.file ? Number(item.file.downloads) || 0 : null,
      type: item.file?.type ?? null,
      missing: !item.file,
    }));
  }

  async addPackItem(packId: string, dto: AddFilePackItemDto): Promise<void> {
    this.assertPackId(packId);
    const pack = await this.packsRepo.findOne({ where: { id: packId } });
    if (!pack) throw new NotFoundException('pack not found');
    const fileKey = String(dto.file_key ?? '').trim();
    if (!fileKey) throw new BadRequestException('file_key is required');
    const file = await this.filesRepo.findOne({ where: { key: fileKey } });
    if (!file) throw new NotFoundException('فایل در بات پیدا نشد');
    const existing = await this.packItemsRepo.findOne({
      where: { packId, fileKey },
    });
    if (existing) return;

    try {
      await this.packItemsRepo.save({
        packId,
        fileKey,
        sortOrder: dto.sort_order,
      });
    } catch (err) {
      if (!this.isUniqueViolation(err)) throw err;
    }
  }

  async addPackItemsBulk(
    packId: string,
    fileKeys: string[],
  ): Promise<{ added: number; skipped: number }> {
    this.assertPackId(packId);
    const pack = await this.packsRepo.findOne({ where: { id: packId } });
    if (!pack) throw new NotFoundException('pack not found');

    const unique = [
      ...new Set(fileKeys.map((k) => String(k ?? '').trim()).filter(Boolean)),
    ];
    if (unique.length === 0) return { added: 0, skipped: 0 };

    const existing = await this.packItemsRepo.find({
      where: { packId },
      select: { fileKey: true, sortOrder: true },
    });
    const existingKeys = new Set(existing.map((row) => row.fileKey));
    const toAdd = unique.filter((key) => !existingKeys.has(key));
    const skipped = unique.length - toAdd.length;
    if (toAdd.length === 0) return { added: 0, skipped };

    const maxOrder = existing.reduce(
      (max, row) => Math.max(max, row.sortOrder ?? 0),
      0,
    );
    await this.packItemsRepo.save(
      toAdd.map((fileKey, index) => ({
        packId,
        fileKey,
        sortOrder: maxOrder + index + 1,
      })),
    );

    return { added: toAdd.length, skipped };
  }

  async removePackItem(packId: string, fileKey: string): Promise<void> {
    this.assertPackId(packId);
    await this.packItemsRepo.delete({ packId, fileKey });
  }

  async updatePackItemSort(
    packId: string,
    fileKey: string,
    sortOrder: number,
  ): Promise<void> {
    this.assertPackId(packId);
    await this.packItemsRepo.update({ packId, fileKey }, { sortOrder });
  }

  async reorderPackItems(
    packId: string,
    dto: ReorderFilePackItemsDto,
  ): Promise<void> {
    this.assertPackId(packId);
    await this.packItemsRepo.manager.transaction(async (em) => {
      for (const [index, fileKey] of dto.ordered_file_keys.entries()) {
        await em.update(
          FilePackItem,
          { packId, fileKey },
          { sortOrder: index + 1 },
        );
      }
    });
  }

  private async loadFileKeyEventRangeCounts(
    range: ResolvedDownloadDateRange,
    includePrev = true,
    restrictKeys?: string[],
  ): Promise<Map<string, { cur: number; prev: number }>> {
    if (restrictKeys && restrictKeys.length === 0) return new Map();
    const minUtc = includePrev ? range.prevFromUtc : range.fromUtc;
    const qb = this.downloadEventsRepo
      .createQueryBuilder('e')
      .select('e.fileKey', 'file_key')
      .addSelect(
        'COUNT(*) FILTER (WHERE e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc)',
        'cur',
      )
      .addSelect(
        includePrev
          ? 'COUNT(*) FILTER (WHERE e.downloadedAt >= :prevFromUtc AND e.downloadedAt < :prevToUtc)'
          : '0',
        'prev',
      )
      .where('e.downloadedAt >= :minUtc AND e.downloadedAt < :toUtc', {
        minUtc,
        fromUtc: range.fromUtc,
        toUtc: range.toExclusiveUtc,
        prevFromUtc: range.prevFromUtc,
        prevToUtc: range.prevToExclusiveUtc,
      });
    if (restrictKeys && restrictKeys.length > 0) {
      qb.andWhere('e.fileKey IN (:...restrictKeys)', { restrictKeys });
    }
    const rows = await qb
      .groupBy('e.fileKey')
      .getRawMany<{ file_key: string; cur: string; prev: string }>();

    const map = new Map<string, { cur: number; prev: number }>();
    for (const r of rows) {
      const k = String(r.file_key ?? '').trim();
      if (!k) continue;
      map.set(k, {
        cur: Number(r.cur) || 0,
        prev: Number(r.prev) || 0,
      });
    }
    return map;
  }

  private bucketSqlExpression(bucket: TrendBucket): string {
    if (bucket === 'week') {
      return "(date_trunc('week', (e.downloadedAt AT TIME ZONE 'Asia/Tehran') + INTERVAL '2 days') - INTERVAL '2 days')::date";
    }
    if (bucket === 'month') {
      return "date_trunc('month', e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date";
    }
    return "(e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date";
  }

  private async buildTrendForKeys(
    keys: Set<string> | null,
    range: ResolvedDownloadDateRange,
    bucket: TrendBucket,
    comparePrev: boolean,
  ): Promise<DownloadDailyTrendPoint[]> {
    const curKeys = buildTrendBuckets(range.from, range.to, bucket);
    const prevKeys = comparePrev
      ? buildTrendBuckets(range.prevFrom, range.prevTo, bucket)
      : [];

    if (keys && keys.size === 0) {
      return curKeys.map((date, i) => ({
        date,
        count: 0,
        ...(comparePrev
          ? { prev_date: prevKeys[i] ?? null, prev_count: 0 }
          : {}),
      }));
    }

    const expr = this.bucketSqlExpression(bucket);
    const fetchMap = async (fromUtc: Date, toUtc: Date) => {
      const qb = this.downloadEventsRepo
        .createQueryBuilder('e')
        .select(expr, 'day')
        .addSelect('COUNT(*)', 'count')
        .where('e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc', {
          fromUtc,
          toUtc,
        });
      if (keys) {
        qb.andWhere('e.fileKey IN (:...keys)', { keys: [...keys] });
      }
      const rows = await qb
        .groupBy('day')
        .orderBy('day', 'ASC')
        .getRawMany<{ day: string | Date; count: string }>();
      const m = new Map<string, number>();
      for (const r of rows) {
        m.set(normalizeSqlDay(r.day), Number(r.count) || 0);
      }
      return m;
    };

    const [curMap, prevMap] = await Promise.all([
      fetchMap(range.fromUtc, range.toExclusiveUtc),
      comparePrev
        ? fetchMap(range.prevFromUtc, range.prevToExclusiveUtc)
        : Promise.resolve(null),
    ]);

    return curKeys.map((date, i) => {
      const prevDate = prevKeys[i] ?? null;
      return {
        date,
        count: curMap.get(date) ?? 0,
        ...(comparePrev
          ? {
              prev_date: prevDate,
              prev_count:
                prevDate && prevMap ? (prevMap.get(prevDate) ?? 0) : 0,
            }
          : {}),
      };
    });
  }

  private async buildAnimeSparklines(
    animeIds: string[],
    keysByAnimeId: Map<string, string[]>,
    range: ResolvedDownloadDateRange,
  ): Promise<Map<string, number[]>> {
    const result = new Map<string, number[]>();
    if (animeIds.length === 0) return result;
    const allKeys = new Set<string>();
    for (const id of animeIds) {
      for (const k of keysByAnimeId.get(id) ?? []) allKeys.add(k);
    }
    const dayKeys = buildTrendBuckets(range.from, range.to, 'day');
    const bucketCount = Math.min(12, Math.max(1, dayKeys.length));
    if (allKeys.size === 0) {
      for (const id of animeIds) {
        result.set(id, Array(bucketCount).fill(0));
      }
      return result;
    }

    const rows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select('e.fileKey', 'file_key')
      .addSelect("(e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date", 'day')
      .addSelect('COUNT(*)', 'count')
      .where('e.fileKey IN (:...keys)', { keys: [...allKeys] })
      .andWhere('e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc', {
        fromUtc: range.fromUtc,
        toUtc: range.toExclusiveUtc,
      })
      .groupBy('e.fileKey')
      .addGroupBy('day')
      .getRawMany<{ file_key: string; day: string | Date; count: string }>();

    const dayIndex = new Map<string, number>();
    dayKeys.forEach((d, idx) => dayIndex.set(d, idx));

    const byKey = new Map<string, number[]>();
    for (const r of rows) {
      const k = String(r.file_key ?? '').trim();
      const idx = dayIndex.get(normalizeSqlDay(r.day));
      if (!k || idx == null) continue;
      const bIdx = Math.min(
        bucketCount - 1,
        Math.floor((idx * bucketCount) / dayKeys.length),
      );
      let arr = byKey.get(k);
      if (!arr) {
        arr = Array(bucketCount).fill(0);
        byKey.set(k, arr);
      }
      arr[bIdx] += Number(r.count) || 0;
    }

    for (const id of animeIds) {
      const arr = Array(bucketCount).fill(0);
      for (const k of keysByAnimeId.get(id) ?? []) {
        const ka = byKey.get(k);
        if (!ka) continue;
        for (let i = 0; i < bucketCount; i++) arr[i] += ka[i];
      }
      result.set(id, arr);
    }
    return result;
  }

  async getDownloadsSummary(
    query: DownloadsRangeQueryDto,
  ): Promise<DownloadsSummaryResponse> {
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });
    const comparePrev = query.compare !== 'none';
    const now = new Date();
    const todayYmd = tehranTodayYmd(now);
    const todayStartUtc = tehranDayStartUtc(todayYmd);
    const yesterdayYmd = addDaysYmd(todayYmd, -1);
    const yesterdayStartUtc = tehranDayStartUtc(yesterdayYmd);
    const elapsedTodayMs = Math.max(0, now.getTime() - todayStartUtc.getTime());
    const yesterdaySameTimeUtc = new Date(
      yesterdayStartUtc.getTime() + elapsedTodayMs,
    );

    const staleQb = this.filesRepo.createQueryBuilder('f');
    this.applyStaleFileFilter(staleQb);

    const [fileAgg, staleFiles, eventAgg, dayRows, referencedKeys] =
      await Promise.all([
        this.filesRepo
          .createQueryBuilder('f')
          .select('COUNT(*)', 'totalFiles')
          .addSelect('COALESCE(SUM(f.downloads), 0)', 'totalDownloads')
          .addSelect(
            'SUM(CASE WHEN f.isActive = true THEN 1 ELSE 0 END)',
            'activeFiles',
          )
          .addSelect(
            'SUM(CASE WHEN COALESCE(f.downloads, 0) = 0 THEN 1 ELSE 0 END)',
            'neverDownloaded',
          )
          .getRawOne<{
            totalFiles: string;
            totalDownloads: string;
            activeFiles: string;
            neverDownloaded: string;
          }>(),
        staleQb.getCount(),
        this.downloadEventsRepo
          .createQueryBuilder('e')
          .select(
            'COUNT(*) FILTER (WHERE e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc)',
            'cur',
          )
          .addSelect(
            comparePrev
              ? 'COUNT(*) FILTER (WHERE e.downloadedAt >= :prevFromUtc AND e.downloadedAt < :prevToUtc)'
              : '0',
            'prev',
          )
          .addSelect(
            'COUNT(*) FILTER (WHERE e.downloadedAt >= :todayStartUtc AND e.downloadedAt <= :nowUtc)',
            'today',
          )
          .addSelect(
            'COUNT(*) FILTER (WHERE e.downloadedAt >= :yesterdayStartUtc AND e.downloadedAt <= :yesterdaySameTimeUtc)',
            'yesterdaySame',
          )
          .addSelect('MIN(e.downloadedAt)', 'since')
          .setParameters({
            fromUtc: range.fromUtc,
            toUtc: range.toExclusiveUtc,
            prevFromUtc: range.prevFromUtc,
            prevToUtc: range.prevToExclusiveUtc,
            todayStartUtc,
            nowUtc: now,
            yesterdayStartUtc,
            yesterdaySameTimeUtc,
          })
          .getRawOne<{
            cur: string;
            prev: string;
            today: string;
            yesterdaySame: string;
            since: Date | string | null;
          }>(),
        this.downloadEventsRepo
          .createQueryBuilder('e')
          .select("(e.downloadedAt AT TIME ZONE 'Asia/Tehran')::date", 'day')
          .addSelect('COUNT(*)', 'count')
          .where('e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc', {
            fromUtc: range.fromUtc,
            toUtc: range.toExclusiveUtc,
          })
          .groupBy('day')
          .orderBy('count', 'DESC')
          .limit(1)
          .getRawMany<{ day: string | Date; count: string }>(),
        this.getReferencedFileKeysSet(),
      ]);

    const totalFiles = Number(fileAgg?.totalFiles) || 0;
    let orphanFiles = totalFiles;
    let orphanWithDownloads = 0;
    let referencedZeroDownloads = 0;
    let inactiveReferencedFiles = 0;

    if (referencedKeys.size > 0) {
      const refList = [...referencedKeys];
      const refAgg = await this.filesRepo
        .createQueryBuilder('f')
        .select(
          'SUM(CASE WHEN f.key NOT IN (:...refList) THEN 1 ELSE 0 END)',
          'orphanFiles',
        )
        .addSelect(
          'SUM(CASE WHEN f.key NOT IN (:...refList) AND COALESCE(f.downloads, 0) > 0 THEN 1 ELSE 0 END)',
          'orphanWithDownloads',
        )
        .addSelect(
          'SUM(CASE WHEN f.key IN (:...refList) AND COALESCE(f.downloads, 0) = 0 THEN 1 ELSE 0 END)',
          'referencedZeroDownloads',
        )
        .addSelect(
          'SUM(CASE WHEN f.key IN (:...refList) AND f.isActive = false THEN 1 ELSE 0 END)',
          'inactiveReferencedFiles',
        )
        .setParameter('refList', refList)
        .getRawOne<{
          orphanFiles: string;
          orphanWithDownloads: string;
          referencedZeroDownloads: string;
          inactiveReferencedFiles: string;
        }>();
      orphanFiles = Number(refAgg?.orphanFiles) || 0;
      orphanWithDownloads = Number(refAgg?.orphanWithDownloads) || 0;
      referencedZeroDownloads = Number(refAgg?.referencedZeroDownloads) || 0;
      inactiveReferencedFiles = Number(refAgg?.inactiveReferencedFiles) || 0;
    } else if (totalFiles > 0) {
      orphanWithDownloads = await this.filesRepo
        .createQueryBuilder('f')
        .where('COALESCE(f.downloads, 0) > 0')
        .getCount();
    }

    const downloadsInRange = Number(eventAgg?.cur) || 0;
    const prevDownloads = comparePrev ? Number(eventAgg?.prev) || 0 : null;
    const peakRow = dayRows[0];
    const peakDay =
      peakRow && Number(peakRow.count) > 0
        ? {
            date: normalizeSqlDay(peakRow.day),
            count: Number(peakRow.count) || 0,
          }
        : null;
    const since = eventAgg?.since;

    return {
      from: range.from,
      to: range.to,
      prevFrom: comparePrev ? range.prevFrom : null,
      prevTo: comparePrev ? range.prevTo : null,
      downloadsInRange,
      prevDownloads,
      changePercent:
        prevDownloads != null
          ? calcChangePercent(downloadsInRange, prevDownloads)
          : null,
      dailyAverage: Math.round(downloadsInRange / Math.max(1, range.days)),
      peakDay,
      todayDownloads: Number(eventAgg?.today) || 0,
      yesterdaySameTimeDownloads: Number(eventAgg?.yesterdaySame) || 0,
      totalDownloadsLifetime: Number(fileAgg?.totalDownloads) || 0,
      totalFiles,
      activeFiles: Number(fileAgg?.activeFiles) || 0,
      staleFiles,
      neverDownloaded: Number(fileAgg?.neverDownloaded) || 0,
      orphanFiles,
      orphanWithDownloads,
      referencedZeroDownloads,
      inactiveReferencedFiles,
      eventTrackingSince:
        since instanceof Date
          ? since.toISOString()
          : since
            ? new Date(String(since)).toISOString()
            : null,
    };
  }

  async getDownloadsTrend(
    query: DownloadsTrendQueryDto,
  ): Promise<DownloadsTrendResponse> {
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });
    const bucket: TrendBucket = query.bucket ?? 'day';
    const comparePrev = query.compare !== 'none';
    const points = await this.buildTrendForKeys(
      null,
      range,
      bucket,
      comparePrev,
    );
    return {
      from: range.from,
      to: range.to,
      prevFrom: comparePrev ? range.prevFrom : null,
      prevTo: comparePrev ? range.prevTo : null,
      bucket,
      points,
    };
  }

  async getDownloadsHeatmap(
    query: DownloadsRangeQueryDto,
  ): Promise<DownloadsHeatmapResponse> {
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });
    const rows = await this.downloadEventsRepo
      .createQueryBuilder('e')
      .select(
        "EXTRACT(DOW FROM (e.downloadedAt AT TIME ZONE 'Asia/Tehran'))::int",
        'dow',
      )
      .addSelect(
        "EXTRACT(HOUR FROM (e.downloadedAt AT TIME ZONE 'Asia/Tehran'))::int",
        'hour',
      )
      .addSelect('COUNT(*)', 'count')
      .where('e.downloadedAt >= :fromUtc AND e.downloadedAt < :toUtc', {
        fromUtc: range.fromUtc,
        toUtc: range.toExclusiveUtc,
      })
      .groupBy('dow')
      .addGroupBy('hour')
      .getRawMany<{
        dow: string | number;
        hour: string | number;
        count: string;
      }>();

    const grid = new Map<string, number>();
    for (const r of rows) {
      const day = pgDowToPersianDay(Number(r.dow) || 0);
      const hour = Math.max(0, Math.min(23, Number(r.hour) || 0));
      grid.set(day + ':' + hour, Number(r.count) || 0);
    }

    const cells: { day: number; hour: number; count: number }[] = [];
    let maxCount = 0;
    let peak: { day: number; hour: number; count: number } | null = null;
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        const count = grid.get(day + ':' + hour) ?? 0;
        cells.push({ day, hour, count });
        if (count > maxCount) {
          maxCount = count;
          peak = { day, hour, count };
        }
      }
    }

    return {
      from: range.from,
      to: range.to,
      cells,
      maxCount,
      peak: maxCount > 0 ? peak : null,
    };
  }

  private async buildPackDownloadStatsRows(
    range: ResolvedDownloadDateRange,
  ): Promise<PackDownloadStatRow[]> {
    const [packs, itemsRaw, rangeCounts] = await Promise.all([
      this.packsRepo.find({ order: { createdAt: 'DESC' } }),
      this.packItemsRepo
        .createQueryBuilder('i')
        .leftJoin('i.file', 'f')
        .select('i.packId', 'pack_id')
        .addSelect('i.fileKey', 'file_key')
        .addSelect('f.downloads', 'downloads')
        .addSelect('f.lastAccessed', 'last_accessed')
        .getRawMany<{
          pack_id: string;
          file_key: string;
          downloads: number | string | null;
          last_accessed: Date | string | null;
        }>(),
      this.loadFileKeyEventRangeCounts(range, true),
    ]);
    const linkedBySlug = await this.linkedAnimesBySlug(
      packs.map((p) => p.slug),
    );

    const keysByPack = new Map<string, Set<string>>();
    const lifetimeByPack = new Map<string, number>();
    const lastByPack = new Map<string, Date>();

    for (const row of itemsRaw) {
      const pid = row.pack_id;
      const key = String(row.file_key ?? '').trim();
      if (!pid || !key) continue;
      let set = keysByPack.get(pid);
      if (!set) {
        set = new Set();
        keysByPack.set(pid, set);
      }
      if (set.has(key)) continue;
      set.add(key);
      lifetimeByPack.set(
        pid,
        (lifetimeByPack.get(pid) ?? 0) + (Number(row.downloads) || 0),
      );
      if (row.last_accessed) {
        const dt =
          row.last_accessed instanceof Date
            ? row.last_accessed
            : new Date(String(row.last_accessed));
        const curLast = lastByPack.get(pid);
        if (!curLast || dt > curLast) lastByPack.set(pid, dt);
      }
    }

    return packs.map((p) => {
      const set = keysByPack.get(p.id) ?? new Set<string>();
      let cur = 0;
      let prev = 0;
      for (const k of set) {
        const c = rangeCounts.get(k);
        if (!c) continue;
        cur += c.cur;
        prev += c.prev;
      }
      return {
        pack_id: p.id,
        slug: p.slug,
        title: p.title,
        is_active: p.isActive,
        file_count: set.size,
        downloads_in_range: cur,
        prev_downloads: prev,
        change_percent: calcChangePercent(cur, prev),
        total_downloads: lifetimeByPack.get(p.id) ?? 0,
        last_accessed: lastByPack.get(p.id)?.toISOString() ?? null,
        linked_animes: linkedBySlug.get(p.slug.toLowerCase()) ?? [],
      };
    });
  }

  async listPackDownloadStats(
    query: ListPackDownloadStatsQueryDto,
  ): Promise<{ items: PackDownloadStatRow[]; total: number }> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 25;
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });
    let rows = await this.buildPackDownloadStatsRows(range);

    const search = String(query.search ?? '')
      .trim()
      .toLowerCase();
    if (search) {
      const linkSlug = extractPackSlugFromSearch(search);
      rows = rows.filter((r) =>
        linkSlug
          ? r.slug.toLowerCase() === linkSlug
          : r.title.toLowerCase().includes(search) ||
            r.slug.toLowerCase().includes(search) ||
            r.linked_animes.some((a) =>
              String(a.title ?? '')
                .toLowerCase()
                .includes(search),
            ),
      );
    }

    const dir = query.sortDir === 'asc' ? 1 : -1;
    const sortBy = query.sortBy ?? 'downloads_range';
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'title') cmp = a.title.localeCompare(b.title, 'fa');
      else if (sortBy === 'files') cmp = a.file_count - b.file_count;
      else if (sortBy === 'downloads')
        cmp = a.total_downloads - b.total_downloads;
      else if (sortBy === 'last_accessed') {
        cmp =
          (a.last_accessed ? Date.parse(a.last_accessed) : 0) -
          (b.last_accessed ? Date.parse(b.last_accessed) : 0);
      } else {
        cmp = a.downloads_in_range - b.downloads_in_range;
      }
      return cmp * dir;
    });

    const total = rows.length;
    return {
      items: rows.slice((page - 1) * limit, page * limit),
      total,
    };
  }

  async exportPackDownloadStatsCsv(
    query: ListPackDownloadStatsQueryDto,
  ): Promise<string> {
    const { items } = await this.listPackDownloadStats({
      ...query,
      page: 1,
      limit: 500,
    });
    const header = [
      'pack_id',
      'slug',
      'title',
      'is_active',
      'file_count',
      'downloads_in_range',
      'prev_downloads',
      'change_percent',
      'total_downloads',
      'last_accessed',
    ];
    const rows = items.map((r) =>
      [
        r.pack_id,
        r.slug,
        r.title,
        r.is_active,
        r.file_count,
        r.downloads_in_range,
        r.prev_downloads,
        r.change_percent ?? '',
        r.total_downloads,
        r.last_accessed ?? '',
      ]
        .map((cell) => this.escapeCsvCell(cell))
        .join(','),
    );
    return '\uFEFF' + header.join(',') + '\n' + rows.join('\n');
  }

  async getDownloadsTop(
    query: DownloadsTopQueryDto,
  ): Promise<DownloadsTopResponse> {
    const kind = query.kind ?? 'anime';
    const limit = query.limit ?? 7;
    const range = resolveDownloadDateRange({ from: query.from, to: query.to });

    if (kind === 'anime') {
      const { listRows } = await this.buildAnimeDownloadIndex(range);
      const items = [...listRows]
        .filter((r) => (r.downloads_in_range ?? 0) > 0)
        .sort(
          (a, b) => (b.downloads_in_range ?? 0) - (a.downloads_in_range ?? 0),
        )
        .slice(0, limit)
        .map((r) => ({
          id: r.anime_id,
          label: r.anime_title,
          sublabel: r.anime_title_romaji ?? null,
          slug: r.anime_slug,
          downloads: r.downloads_in_range ?? 0,
          prev_downloads: r.prev_downloads ?? 0,
          change_percent: r.change_percent ?? null,
        }));
      return { kind, from: range.from, to: range.to, items };
    }

    if (kind === 'pack') {
      const rows = await this.buildPackDownloadStatsRows(range);
      const items = rows
        .filter((r) => r.downloads_in_range > 0)
        .sort((a, b) => b.downloads_in_range - a.downloads_in_range)
        .slice(0, limit)
        .map((r) => ({
          id: r.pack_id,
          label: r.title,
          sublabel: r.slug,
          slug: r.slug,
          downloads: r.downloads_in_range,
          prev_downloads: r.prev_downloads,
          change_percent: r.change_percent,
        }));
      return { kind, from: range.from, to: range.to, items };
    }

    const rangeCounts = await this.loadFileKeyEventRangeCounts(range, true);
    const topKeys = [...rangeCounts.entries()]
      .filter(([, v]) => v.cur > 0)
      .sort((a, b) => b[1].cur - a[1].cur)
      .slice(0, limit);
    const files =
      topKeys.length > 0
        ? await this.filesRepo.find({
            where: { key: In(topKeys.map(([k]) => k)) },
          })
        : [];
    const fileMap = new Map(files.map((f) => [f.key, f]));
    const items: DownloadsTopItem[] = topKeys.map(([key, v]) => {
      const f = fileMap.get(key);
      return {
        id: key,
        label: f?.fileName?.trim() || key,
        sublabel: key,
        slug: null,
        downloads: v.cur,
        prev_downloads: v.prev,
        change_percent: calcChangePercent(v.cur, v.prev),
      };
    });
    return { kind, from: range.from, to: range.to, items };
  }
}
