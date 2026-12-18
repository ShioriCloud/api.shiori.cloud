import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { In, Repository } from 'typeorm';
import { SubtitleSubmission } from '../../entities/subtitle-submission.entity';
import { AnimeSeriesMember } from '../../entities/anime-series-member.entity';
import { AnimeEpisode } from '../../entities/anime-episode.entity';

type Event = {
  action: 'archive' | 'restore';
  actor: string;
  at: string;
  previous: string;
  episode: string;
  title: string;
};
const history = (s: SubtitleSubmission): Event[] =>
  Array.isArray(s.extractedMeta?.archive_events)
    ? s.extractedMeta.archive_events
    : [];
const pending = (state: string) => ['ambiguous', 'ineligible'].includes(state);

export function episodeKey(filename: string, video = false) {
  const match = filename
    .trim()
    .match(
      video
        ? /^\[shiori\]\s+(.+?)\s+-\s+(\d+)\s+\[[^\]]+\]\.mkv$/i
        : /^(.+?)\s+-\s+(\d+)\s+\[shiori\]\.(?:ass|zip)$/i,
    );
  if (!match || Number(match[2]) < 1) return '';
  const name = match[1]
    .toLowerCase()
    // Only fold punctuation at word boundaries. Keep decimals, S2, Part and OVA.
    .replace(/(\p{L})\.(?=\s|$)/gu, '$1')
    .replace(/(\p{L})[-‐‑–](?=\p{L})/gu, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/^bleach sennen kessen-hen p4$/, 'bleach - tybw p4');
  return name + '#' + Number(match[2]);
}

export function previewRows(
  rows: SubtitleSubmission[],
  episodes: AnimeEpisode[],
  restore: boolean,
  series: ReadonlyMap<string, string> = new Map(),
) {
  const catalog = new Map<string, AnimeEpisode[]>();
  for (const ep of episodes) {
    const key = episodeKey(ep.title ?? '', true);
    if (
      !key ||
      !ep.downloadLink?.trim() ||
      !['free', 'softsub'].includes(ep.videoFileType)
    )
      continue;
    catalog.set(key, [...(catalog.get(key) ?? []), ep]);
  }
  return rows.flatMap((s) => {
    if (s.extractedMeta?.test_mode || !Number(s.episodeNumber)) return [];
    const events = history(s);
    const last = events[events.length - 1];
    let episode: string, title: string, previous: string;
    if (restore) {
      if (
        s.status !== 'archived' ||
        last?.action !== 'archive' ||
        !pending(last.previous)
      )
        return [];
      ({ episode, title, previous } = last);
    } else {
      if (!pending(s.status)) return [];
      const hits = catalog.get(episodeKey(s.originalFileName)) ?? [];
      if (
        !hits.length ||
        new Set(hits.map((e) => e.animeId + ':' + e.episodeNumber)).size !== 1
      )
        return [];
      const hit = hits[0];
      // Intake may have linked a previous part. Only trust a unique release
      // with the same absolute number inside an explicitly linked series.
      if (s.animeId && hit.animeId !== s.animeId) {
        const family = series.get(s.animeId);
        const source = Number(
          s.extractedMeta?.source_episode ?? s.episodeNumber,
        );
        if (
          !family ||
          family !== series.get(hit.animeId) ||
          !Number.isInteger(source) ||
          source <= 0 ||
          !episodeKey(s.originalFileName).endsWith('#' + source) ||
          !Number(hit.episodeNumber)
        )
          return [];
      }
      episode = hit.id;
      title = hit.title!;
      previous = s.status;
    }
    const token = createHash('sha256')
      .update(
        JSON.stringify([
          s.id,
          s.updatedAt,
          s.status,
          s.originalFileName,
          events.length,
          episode,
          title,
        ]),
      )
      .digest('hex');
    return [
      {
        id: s.id,
        file: s.originalFileName,
        title,
        episode,
        previous,
        token,
        at: restore ? last.at : null,
      },
    ];
  });
}

// Mutations run inside serializeIntake, including the second eligibility check.
export async function subtitleArchive(
  repo: Repository<SubtitleSubmission>,
  input: unknown,
  actor: string,
) {
  const body = input as {
    action?: unknown;
    preview?: boolean;
    items?: { id: string; token: string }[];
  };
  const action = body?.action;
  if (action !== 'archive' && action !== 'restore')
    throw new BadRequestException('Invalid action');
  const restore = action === 'restore';
  const apply = body.preview === false;
  if (!apply && body.preview !== true)
    throw new BadRequestException('Preview required');
  const items = body.items ?? [];
  if (
    apply &&
    (!Array.isArray(items) ||
      !items.length ||
      items.length > 200 ||
      items.some(
        (i) =>
          typeof i?.id !== 'string' ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(i.id) ||
          typeof i.token !== 'string',
      ))
  )
    throw new BadRequestException('Invalid selection');
  const rows = await repo.find({
    where: {
      status: restore ? 'archived' : In(['ambiguous', 'ineligible']),
      ...(apply ? { id: In(items.map((i) => i.id)) } : {}),
    },
    order: { createdAt: 'DESC' },
    ...(apply ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
  const episodes = restore
    ? []
    : await repo.manager.getRepository(AnimeEpisode).find({
        select: {
          id: true,
          title: true,
          animeId: true,
          episodeNumber: true,
          downloadLink: true,
          videoFileType: true,
        },
        where: { videoFileType: In(['free', 'softsub']) },
        order: { id: 'ASC' },
      });
  const members =
    restore || !rows.some((s) => s.animeId)
      ? []
      : await repo.manager
          .getRepository(AnimeSeriesMember)
          .find({ select: { animeId: true, seriesId: true } });
  const result = previewRows(
    rows,
    episodes,
    restore,
    new Map(members.map((m) => [m.animeId, m.seriesId])),
  );
  if (!apply) return { items: result };
  const selected = new Map(items.map((i) => [i.id, i.token]));
  if (
    result.length !== items.length ||
    result.some((i) => selected.get(i.id) !== i.token)
  )
    throw new ConflictException('فهرست تغییر کرده است. دوباره بررسی کن.');
  const at = new Date().toISOString();
  const byId = new Map(rows.map((s) => [s.id, s]));
  for (const { id, previous, episode, title } of result) {
    const s = byId.get(id)!;
    s.status = restore ? previous : 'archived';
    s.extractedMeta = {
      ...s.extractedMeta,
      archive_events: [
        ...history(s),
        { action, previous, episode, title, actor, at },
      ],
    };
  }
  await repo.save(rows, { chunk: 50 });
  return { count: rows.length };
}
