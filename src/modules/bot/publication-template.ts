import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Anime } from '../../entities';
import { escapeHtml, isCaptionWithinPhotoBudget } from './channel-caption.util';

export const DEFAULT_CHANNEL_TEMPLATE =
  '☄️ زیرنویس اختصاصی انیمه\n{title}\n\n{episode_list}';

export function hasPublicationTemplate(anime: Anime) {
  return Boolean(
    anime.channelPosterMediaId ||
    (anime.channelCoverFileId && anime.channelCaptionHtml),
  );
}

export function publicationSource(anime: Anime) {
  if (!anime.channelPosterMediaId) return 'telegram';
  if (anime.channelCaptionTemplate) return 'custom';
  return anime.channelCaptionHtml ? 'telegram' : 'default';
}

// Only server-generated episode lines carry markup. Admin text is plain text.
export function renderPublicationText(anime: Anime, lines: string[]) {
  const template = anime.channelCaptionTemplate || DEFAULT_CHANNEL_TEMPLATE;
  return escapeHtml(template).replace(
    /\{(title|title_romaji|episode_list)\}/g,
    (_, key: string) => {
      if (key === 'episode_list') return lines.join('\n');
      const title =
        key === 'title' ? anime.title : anime.titleRomaji || anime.title;
      return '<b>' + escapeHtml(title) + '</b>';
    },
  );
}

export function parsePublication(body: Record<string, unknown>, anime: Anime) {
  if (
    !body ||
    Object.keys(body).some(
      (k) => !['poster_media_id', 'caption_template'].includes(k),
    )
  ) {
    throw new BadRequestException(
      'Expected poster_media_id and optional caption_template',
    );
  }
  const id = body.poster_media_id;
  if (id !== null && (typeof id !== 'string' || !isUUID(id))) {
    throw new BadRequestException(
      'poster_media_id must be a media UUID or null',
    );
  }
  const raw = body.caption_template;
  if (
    raw != null &&
    (typeof raw !== 'string' || !raw.trim() || raw.length > 4096)
  ) {
    throw new BadRequestException('Invalid caption_template');
  }
  const text = typeof raw === 'string' ? raw.trim() : null;
  if (text) {
    if (
      !id ||
      text.split('{episode_list}').length !== 2 ||
      /[{}]/.test(text.replace(/\{(title|title_romaji|episode_list)\}/g, ''))
    ) {
      throw new BadRequestException(
        'Provide a poster and exactly one {episode_list}. Optional tokens: {title}, {title_romaji}',
      );
    }
    if (
      !isCaptionWithinPhotoBudget(
        renderPublicationText({ ...anime, channelCaptionTemplate: text }, [
          '⬇️ E01: [1080p][Softsub]',
        ]),
      )
    ) {
      throw new BadRequestException('Caption exceeds the photo caption limit');
    }
  }
  return { channelPosterMediaId: id, channelCaptionTemplate: text };
}
