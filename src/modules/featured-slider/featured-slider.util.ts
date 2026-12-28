export const FEATURED_SLIDER_SETTING_KEY = 'home_featured_slider';

export const FEATURED_SLIDER_SORT_MODES = [
  'manual',
  'start_date',
  'popularity',
  'newest',
] as const;

export type FeaturedSliderSortMode =
  (typeof FEATURED_SLIDER_SORT_MODES)[number];

export type FeaturedSliderWindow = {
  starts_at: string | null;
  ends_at: string | null;
};

export type FeaturedSliderConfig = {
  sort_mode: FeaturedSliderSortMode;
  ordered_ids: string[];
  pinned_ids: string[];
  windows: Record<string, FeaturedSliderWindow>;
};

export type FeaturedSliderTab = 'anime' | 'movie' | 'donghua';

export type FeaturedSortableAnime = {
  id: string;
  isFeatured?: boolean;
  createdAt: Date | string | null | undefined;
  startDate?: string | Date | null;
  viewCount?: number | string | null;
};

export type FeaturedSliderAdminItem = {
  id: string;
  slug: string | null;
  title: string;
  title_romaji: string | null;
  image: string;
  featured_image: string | null;
  format: string | null;
  airing_status: string | null;
  start_date: string | null;
  created_at: string | null;
  view_count: number;
  is_featured: boolean;
  pinned: boolean;
  position: number | null;
  starts_at: string | null;
  ends_at: string | null;
  hidden_by_window: boolean;
  tab: FeaturedSliderTab;
};

export type FeaturedSliderAdminResponse = {
  sort_mode: FeaturedSliderSortMode;
  pinned_ids: string[];
  items: FeaturedSliderAdminItem[];
};

export const createDefaultFeaturedSliderConfig = (): FeaturedSliderConfig => ({
  sort_mode: 'newest',
  ordered_ids: [],
  pinned_ids: [],
  windows: {},
});

export const isDefaultFeaturedSliderConfig = (
  config: FeaturedSliderConfig,
): boolean =>
  config.sort_mode === 'newest' &&
  config.ordered_ids.length === 0 &&
  config.pinned_ids.length === 0 &&
  Object.keys(config.windows).length === 0;

export const isValidSortMode = (
  value: unknown,
): value is FeaturedSliderSortMode =>
  typeof value === 'string' &&
  (FEATURED_SLIDER_SORT_MODES as readonly string[]).includes(value);

export const dedupeIds = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
};

export const parseIsoTimestamp = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
};

export const isPlainObject = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Defensively parses the JSON blob from bot_settings.
 * Missing/malformed data always falls back to default behavior (createdAt DESC).
 */
export const parseStoredFeaturedSliderConfig = (
  rawValue: string | null | undefined,
): FeaturedSliderConfig => {
  if (!rawValue || typeof rawValue !== 'string') {
    return createDefaultFeaturedSliderConfig();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    return createDefaultFeaturedSliderConfig();
  }

  if (!isPlainObject(parsed)) {
    return createDefaultFeaturedSliderConfig();
  }

  const sort_mode: FeaturedSliderSortMode = isValidSortMode(parsed.sort_mode)
    ? parsed.sort_mode
    : 'newest';
  const ordered_ids = dedupeIds(parsed.ordered_ids);
  const pinned_ids = dedupeIds(parsed.pinned_ids);

  const windows: Record<string, FeaturedSliderWindow> = {};
  if (isPlainObject(parsed.windows)) {
    for (const [rawKey, rawWindow] of Object.entries(parsed.windows)) {
      const id = rawKey.trim();
      if (!id || !isPlainObject(rawWindow)) continue;
      const starts_at = parseIsoTimestamp(rawWindow.starts_at);
      const ends_at = parseIsoTimestamp(rawWindow.ends_at);
      if (!starts_at && !ends_at) continue;
      windows[id] = { starts_at, ends_at };
    }
  }

  return { sort_mode, ordered_ids, pinned_ids, windows };
};

export const isHiddenByWindow = (
  window: FeaturedSliderWindow | undefined,
  now: Date = new Date(),
): boolean => {
  if (!window) return false;
  const nowMs = now.getTime();
  if (window.starts_at) {
    const startMs = Date.parse(window.starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return true;
    }
  }
  if (window.ends_at) {
    const endMs = Date.parse(window.ends_at);
    if (Number.isFinite(endMs) && nowMs >= endMs) {
      return true;
    }
  }
  return false;
};

export const getFeaturedSliderTab = (
  format: string | null | undefined,
): FeaturedSliderTab => {
  const normalized = String(format ?? '')
    .trim()
    .toUpperCase();
  if (normalized === 'MOVIE') return 'movie';
  if (normalized === 'ONA (CHINESE)') return 'donghua';
  return 'anime';
};

const toTimeMs = (value: Date | string | null | undefined): number => {
  if (!value) return 0;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : 0;
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : 0;
};

const toStartDateMs = (
  value: string | Date | null | undefined,
): number | null => {
  if (!value) return null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
};

const compareNewest = (
  a: FeaturedSortableAnime,
  b: FeaturedSortableAnime,
): number => toTimeMs(b.createdAt) - toTimeMs(a.createdAt);

/**
 * Computes the admin-defined order over featured anime.
 * - Pinned anime always come first, in pinned_ids order.
 * - Remaining featured anime are sorted by config.sort_mode.
 * - Ids that are not in `rows` (no longer featured / unknown) are ignored.
 */
export const computeOrderedFeatured = <T extends FeaturedSortableAnime>(
  rows: T[],
  config: FeaturedSliderConfig,
): T[] => {
  const featured = rows.filter((row) => row.isFeatured !== false);
  const byId = new Map(featured.map((row) => [row.id, row]));

  const pinnedIds = dedupeIds(config.pinned_ids);
  const pinnedSet = new Set<string>();
  const pinned: T[] = [];
  for (const id of pinnedIds) {
    const anime = byId.get(id);
    if (!anime) continue;
    pinnedSet.add(id);
    pinned.push(anime);
  }

  const unpinned = featured.filter((row) => !pinnedSet.has(row.id));

  if (config.sort_mode === 'manual') {
    const orderIndex = new Map<string, number>();
    dedupeIds(config.ordered_ids).forEach((id, idx) => {
      orderIndex.set(id, idx);
    });
    const sorted = [...unpinned].sort((a, b) => {
      const idxA = orderIndex.get(a.id);
      const idxB = orderIndex.get(b.id);
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return compareNewest(a, b);
    });
    return [...pinned, ...sorted];
  }

  if (config.sort_mode === 'popularity') {
    const sorted = [...unpinned].sort((a, b) => {
      const diff = (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0);
      if (diff !== 0) return diff;
      return compareNewest(a, b);
    });
    return [...pinned, ...sorted];
  }

  if (config.sort_mode === 'start_date') {
    const sorted = [...unpinned].sort((a, b) => {
      const dateA = toStartDateMs(a.startDate);
      const dateB = toStartDateMs(b.startDate);
      if (dateA !== null && dateB !== null) {
        if (dateB !== dateA) return dateB - dateA;
        return compareNewest(a, b);
      }
      if (dateA !== null) return -1;
      if (dateB !== null) return 1;
      return compareNewest(a, b);
    });
    return [...pinned, ...sorted];
  }

  // 'newest' (default)
  const sorted = [...unpinned].sort(compareNewest);
  return [...pinned, ...sorted];
};

export const computePublicFeatured = <T extends FeaturedSortableAnime>(
  rows: T[],
  config: FeaturedSliderConfig,
  now: Date = new Date(),
): T[] => {
  const ordered = computeOrderedFeatured(rows, config);
  return ordered.filter(
    (row) => !isHiddenByWindow(config.windows[row.id], now),
  );
};
