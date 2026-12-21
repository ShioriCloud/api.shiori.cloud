import { localEpisodeDate } from '../../common/broadcast-date';
import {
  BadRequestException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { In, type Repository } from 'typeorm';
import { anilistGraphqlRequest } from '../../common/external-score.util';
import { fetchMalScoreById } from '../../common/jikan.client';
import { normalizeSlug } from '../../common/slug.util';
import { SHIORI_WEEKDAYS } from '../../common/shiori-next-airing.util';
import type { Anime, AnimeGenre, AnimeStudio } from '../../entities';

// No save, upsert, relation replacement or media operations in the preview.
type Catalog = {
  anime: Pick<Repository<Anime>, 'find'>;
  genres: Pick<Repository<AnimeGenre>, 'find'>;
  studios: Pick<Repository<AnimeStudio>, 'find'>;
};

const query = `
  query ShioriAnimePreview($id: Int!) {
    first: Page(perPage:1) { airingSchedules(mediaId:$id,sort:[TIME]) { episode airingAt } }
    last: Page(perPage:1) { airingSchedules(mediaId:$id,sort:[TIME_DESC]) { episode airingAt } }
    Media(id: $id, type: ANIME) {
      id idMal type title { english romaji native }
      description(asHtml: false) format countryOfOrigin status(version: 2)
      season seasonYear episodes averageScore
      startDate { year month day }
      endDate { year month day }
      nextAiringEpisode { airingAt episode }
      genres studios(isMain: true) { nodes { name } }
    }
  }
`;

function parseId(input: unknown) {
  const text =
    typeof input === 'number' || typeof input === 'string'
      ? String(input)
          .trim()
          .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 15))
      : '';
  // Extract digits only. A pasted URL is never fetched.
  const match =
    text.length <= 2048 &&
    /^(?:(?:https?:\/\/)?(?:www\.)?anilist\.co\/anime\/(\d{1,10})(?:\/[^/?#\s\\]*)?\/?(?:[?#]\S*)?|(\d{1,10}))$/i.exec(
      text,
    );
  const id = match ? Number(match[1] ?? match[2]) : 0;
  if (id < 1 || id > 2147483647)
    throw new BadRequestException('شناسه یا لینک انیمه در AniList معتبر نیست.');
  return id;
}

type DateParts = { year?: number; month?: number; day?: number };
type Schedule = { airingSchedules?: { episode: number; airingAt: number }[] };
type Media = {
  first?: Schedule;
  last?: Schedule;
  id: number;
  idMal?: number;
  type: string;
  title?: { english?: string; romaji?: string; native?: string };
  description?: string;
  format?: string;
  countryOfOrigin?: string;
  status?: string;
  season?: string;
  seasonYear?: number;
  episodes?: number;
  averageScore?: number;
  startDate?: DateParts;
  endDate?: DateParts;
  nextAiringEpisode?: { airingAt: number; episode: number };
  genres?: string[];
  studios?: { nodes?: { name: string }[] };
};

function positive(n: unknown): n is number {
  return (
    typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2147483647
  );
}
function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() || null : null;
}
function date(value?: DateParts) {
  const { year, month, day } = value ?? {};
  if (
    !positive(year) ||
    year < 1000 ||
    year > 9999 ||
    !positive(month) ||
    month > 12 ||
    !positive(day) ||
    day > 31
  )
    return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCDate() === day ? dt.toISOString().slice(0, 10) : null;
}

function airing(media: Media) {
  const next = media.nextAiringEpisode;
  if (
    !['RELEASING', 'NOT_YET_RELEASED'].includes(media.status ?? '') ||
    !next ||
    !positive(next.episode) ||
    !Number.isSafeInteger(next.airingAt) ||
    next.airingAt * 1000 <= Date.now() ||
    next.airingAt > 253402300799
  )
    return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(next.airingAt * 1000);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const day = [p.year, p.month, p.day].join('-');
  return {
    next_airing_date: day,
    airing_time: p.hour + ':' + p.minute,
    airing_weekday: SHIORI_WEEKDAYS[(new Date(day).getUTCDay() + 1) % 7],
  };
}

function match(names: unknown[], local: { slug: string; names: unknown[] }[]) {
  const key = (s: unknown) => clean(s)?.toLowerCase().replace(/\s+/g, ' ');
  const slugs = new Set<string>();
  const matched: { name: string; slug: string }[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const source = [...new Set(names.map(clean).filter((s): s is string => !!s))];
  for (const name of source) {
    const slug = normalizeSlug(name);
    const matches = local.filter(
      (item) =>
        item.slug &&
        (item.slug === slug ||
          item.names.some((alias) => key(alias) === key(name))),
    );
    if (matches.length === 1) {
      slugs.add(matches[0].slug);
      matched.push({ name, slug: matches[0].slug });
    } else (matches.length ? ambiguous : unmatched).push(name);
  }
  return { names: source, matched, slugs: [...slugs], unmatched, ambiguous };
}

async function fetchMedia(id: number): Promise<Media> {
  const res = await anilistGraphqlRequest(
    query,
    { id },
    { singleAttempt: true, timeoutMs: 10000 },
  ).catch(() => {
    throw new ServiceUnavailableException('ارتباط با AniList برقرار نشد.');
  });
  const json = res.json as {
    data?: { Media?: Media | null; first?: Schedule; last?: Schedule };
    errors?: { status?: number }[];
  } | null;
  const status = json?.errors?.[0]?.status || res.status;
  if (
    status === 404 ||
    (res.ok && !json?.errors?.length && json?.data?.Media === null)
  )
    throw new NotFoundException('این انیمه در AniList پیدا نشد.');
  if (status === 429)
    throw new HttpException(
      'محدودیت درخواست AniList؛ کمی بعد دوباره تلاش کنید.',
      429,
    );
  const m = json?.data?.Media;
  if (
    !res.ok ||
    json?.errors?.length ||
    !m ||
    m.id !== id ||
    m.type !== 'ANIME'
  )
    throw new ServiceUnavailableException(
      'دریافت اطلاعات معتبر از AniList ممکن نشد.',
    );
  return { ...m, first: json?.data?.first, last: json?.data?.last };
}

export async function previewAniListAnime(input: unknown, db: Catalog) {
  const id = parseId(input);
  const m = await fetchMedia(id);
  const romaji = clean(m.title?.romaji);
  const title = clean(m.title?.english) ?? romaji ?? clean(m.title?.native);
  if (!title)
    throw new ServiceUnavailableException(
      'عنوان انیمه در پاسخ AniList موجود نیست.',
    );
  const mal = positive(m.idMal) ? m.idMal : null;
  const base = normalizeSlug(romaji ?? title) || 'anilist-' + id;
  const candidates = [
    base,
    base.slice(0, 68).replace(/-+$/, '') + '-' + id,
    'anilist-' + id,
  ];
  const pendingScore = mal
    ? fetchMalScoreById(mal, {
        timeoutMs: 4000,
        signal: AbortSignal.timeout(5000),
      }).catch(() => null)
    : null;
  // Repositories may share a single transaction connection.
  const rows = await db.anime.find({
    select: {
      id: true,
      title: true,
      slug: true,
      anilistId: true,
      malId: true,
    },
    where: [
      { anilistId: id },
      ...(mal ? [{ malId: mal }] : []),
      { slug: In(candidates) },
    ],
  });
  const genres = await db.genres.find({
    select: { slug: true, nameEn: true, nameFa: true },
  });
  const studios = await db.studios.find({ select: { slug: true, name: true } });
  const score = await pendingScore;
  // Database drivers may return an integer ID as a decimal string.
  const sameId = (value: unknown, expected: number) =>
    value === expected || value === String(expected);
  const existing = rows.filter(
    (row) => sameId(row.anilistId, id) || (mal && sameId(row.malId, mal)),
  );
  const conflict =
    existing.length > 1 ||
    existing.some(
      (row) =>
        (row.anilistId != null && !sameId(row.anilistId, id)) ||
        (mal && row.malId != null && !sameId(row.malId, mal)),
    );
  const slug = conflict
    ? null
    : (existing[0]?.slug ??
      candidates.find((s) => !rows.some((row) => row.slug === s)) ??
      null);
  const genre = match(
    Array.isArray(m.genres) ? m.genres : [],
    genres.map((g) => ({ slug: g.slug, names: [g.nameEn, g.nameFa] })),
  );
  const studio = match(
    Array.isArray(m.studios?.nodes) ? m.studios.nodes.map((s) => s?.name) : [],
    studios.map((s) => ({ slug: s.slug, names: [s.name] })),
  );
  const slot = airing(m);
  const format =
    m.format === 'TV_SHORT'
      ? 'TV'
      : m.format === 'ONA' && m.countryOfOrigin === 'CN'
        ? 'ONA (CHINESE)'
        : ['TV', 'MOVIE', 'ONA', 'OVA', 'SPECIAL'].includes(m.format ?? '')
          ? m.format
          : null;
  const malScore =
    typeof score === 'number' && score > 0 && score <= 10 ? score : null;
  const airingStatus = ['RELEASING', 'FINISHED', 'NOT_YET_RELEASED'].includes(
    m.status ?? '',
  )
    ? m.status
    : null;
  const first = m.first?.airingSchedules?.[0];
  const last = m.last?.airingSchedules?.[0];
  const year = m.seasonYear ?? m.startDate?.year;
  return {
    fields: {
      anilist_id: id,
      mal_id: mal,
      title,
      title_romaji: romaji,
      slug,
      synopsis:
        clean(m.description)
          ?.replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]*>/g, '')
          .trim() || null,
      format,
      airing_status: airingStatus,
      season: ['WINTER', 'SPRING', 'SUMMER', 'FALL'].includes(m.season ?? '')
        ? m.season
        : null,
      year: positive(year) && year >= 1000 && year <= 9999 ? year : null,
      episodes_count: positive(m.episodes) ? m.episodes : null,
      start_date: localEpisodeDate(
        date(m.startDate),
        first?.episode === 1 ? first.airingAt : undefined,
      ),
      end_date: localEpisodeDate(
        date(m.endDate),
        last && last.episode === m.episodes ? last.airingAt : undefined,
      ),
      next_airing_date: slot?.next_airing_date ?? null,
      airing_weekday: slot?.airing_weekday ?? null,
      airing_time: slot?.airing_time ?? null,
      average_score:
        positive(m.averageScore) && m.averageScore <= 100
          ? m.averageScore
          : null,
      mal_score: malScore,
      genre_slugs: genre.slugs,
      studio_slugs: studio.slugs,
    },
    genres: genre,
    studios: studio,
    existing: existing.map(({ id, slug, title }) => ({ id, slug, title })),
    identity_conflict: conflict,
    warnings: [
      ...(conflict ? ['identity_conflict'] : []),
      ...(!format ? ['unsupported_format'] : []),
      ...(!airingStatus ? ['unsupported_status'] : []),
      ...(!slug ? ['slug_unavailable'] : []),
      ...(mal && !malScore ? ['mal_score_unavailable'] : []),
      ...(!slot && m.status === 'RELEASING' ? ['airing_unavailable'] : []),
    ],
  };
}
