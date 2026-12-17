import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { recordEpisodePublication } from '../anime-admin/episode-publication';
import { MediaAdminService } from '../media-admin/media-admin.service';
import {
  DEFAULT_CHANNEL_TEMPLATE, hasPublicationTemplate, parsePublication,
  publicationSource, renderPublicationText,
} from './publication-template';
import {
  Anime,
  AnimeEpisode,
  AnimeSubtitle,
  AutomationJob,
  AutomationJobEvent,
  ChannelPostDraft,
  TelegramUser,
} from '../../entities';
import {
  buildEpisodeCaptionLine,
  buildMiniAppEpisodesUrl,
  channelDraftEpisodeLinkUrls,
  captionEntitiesToHtml,
  getMaxPackedEpisodeEnd,
  isCaptionWithinPhotoBudget,
  repairHtmlCaption,
  replaceEpisodeLinesInCaption,
  TELEGRAM_PHOTO_CAPTION_MAX,
  telegramHtmlCaptionPlainLength,
  upgradeKnownEmojisToPremiumHtml,
  upgradeSeasonEpisodePackEmoji,
  type TelegramMessageEntity,
} from './channel-caption.util';

export type BindChannelTemplateDto = {
  animeIdOrSlug: string;
  coverFileId: string;
  captionHtml?: string;
  captionText?: string;
  captionEntities?: TelegramMessageEntity[];
  channelId: string;
  channelMessageId?: number | string | null;
};

@Injectable()
export class ChannelDraftsService {
  private readonly logger = new Logger(ChannelDraftsService.name);

  constructor(
    @InjectRepository(Anime) private readonly animeRepo: Repository<Anime>,
    @InjectRepository(AnimeEpisode)
    private readonly episodeRepo: Repository<AnimeEpisode>,
    @InjectRepository(AnimeSubtitle)
    private readonly subtitleRepo: Repository<AnimeSubtitle>,
    @InjectRepository(ChannelPostDraft)
    private readonly draftRepo: Repository<ChannelPostDraft>,
    @InjectRepository(TelegramUser)
    private readonly usersRepo: Repository<TelegramUser>,
    @InjectRepository(AutomationJob)
    private readonly automationJobRepo: Repository<AutomationJob>,
    @InjectRepository(AutomationJobEvent)
    private readonly automationEventRepo: Repository<AutomationJobEvent>,
    private readonly config: ConfigService,
    private readonly media: MediaAdminService,
  ) {}

  private async publicationPoster(anime: Anime) {
    const id = anime.channelPosterMediaId;
    if (!id) return null;
    const asset = await this.media.getEntityForServe(id);
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(asset.mimetype) ||
        Number(asset.size) > 10 * 1024 * 1024) {
      throw new BadRequestException('Channel poster requires JPEG or PNG up to 10 MiB');
    }
    return { media_id: id, url: this.media.publicUrl(id), mime_type: asset.mimetype };
  }

  private async publicationDto(anime: Anime) {
    const ready = hasPublicationTemplate(anime);
    return {
      anime_id: anime.id,
      ready,
      poster: await this.publicationPoster(anime),
      poster_source: anime.channelPosterMediaId ? 'media' : anime.channelCoverFileId ? 'telegram' : null,
      caption_source: ready ? publicationSource(anime) : null,
      caption_template: anime.channelCaptionTemplate ?? null,
      default_template: DEFAULT_CHANNEL_TEMPLATE,
      legacy_caption_html: anime.channelCaptionHtml ?? null,
      has_legacy_template: Boolean(anime.channelCoverFileId && anime.channelCaptionHtml),
    };
  }

  async getPublicationTemplate(ref: string) {
    return this.publicationDto(await this.resolveAnime(ref));
  }

  async setPublicationTemplate(ref: string, body: Record<string, unknown>) {
    const anime = await this.resolveAnime(ref);
    const changes = parsePublication(body, anime);
    const result = await this.publicationDto(Object.assign(anime, changes));
    // Never write a stale copy of the Telegram binding or catalog cover.
    await this.animeRepo.update(anime.id, { ...changes, updatedAt: new Date() });
    return result;
  }

  async previewPublication(ref: string, episode = 1) {
    if (!Number.isSafeInteger(episode) || episode < 1) {
      throw new BadRequestException('Invalid episode_number');
    }
    const anime = await this.resolveAnime(ref);
    const sampleLink = buildMiniAppEpisodesUrl(this.miniAppBotUsername(), anime.slug || anime.id);
    // Same read-only renderer as a test job, with a sample link instead of an upload.
    return this.createFromEpisode(anime.id, episode, { testLink: sampleLink });
  }

  private draftCover(draft: ChannelPostDraft) {
    return draft.posterMediaId ? this.media.publicUrl(draft.posterMediaId) : draft.coverFileId;
  }

  private async resolveAnime(idOrSlug: string): Promise<Anime> {
    const key = String(idOrSlug ?? '').trim();
    if (!key) throw new BadRequestException('anime id/slug required');

    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (uuidRe.test(key)) {
      const byId = await this.animeRepo.findOne({ where: { id: key } });
      if (byId) return byId;
    }

    const bySlug = await this.animeRepo.findOne({ where: { slug: key } });
    if (bySlug) return bySlug;

    throw new NotFoundException('Anime not found');
  }

  private adminUserIdsFromEnv(): number[] {
    const raw = String(
      this.config.get<string>('telegram.adminUserId') ?? '',
    ).trim();
    if (!raw) return [];
    return raw
      .split(/[,;\s]+/)
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
  }

  /**
   * Everyone who should get channel-draft preview DMs:
   * ADMIN_USER_ID env ∪ portal staff (admin/moderator) ∪ optional requester.
   */
  private async resolvePreviewRecipientIds(
    extraIds: Array<number | string | null | undefined> = [],
  ): Promise<number[]> {
    const ids = new Set<number>();
    for (const n of this.adminUserIdsFromEnv()) ids.add(n);

    const staff = await this.usersRepo
      .createQueryBuilder('u')
      .select('u.telegram_user_id', 'telegram_user_id')
      .where("u.app_role IN ('admin', 'moderator')")
      .andWhere('u.is_banned = false')
      .getRawMany<{ telegram_user_id: string }>();

    for (const row of staff) {
      const n = Number(row.telegram_user_id);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    }

    for (const raw of extraIds) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    }

    return [...ids];
  }

  /** Primary admin (first configured env id, else first DB admin). */
  private async primaryAdminUserId(
    recipients?: number[],
  ): Promise<number | null> {
    const fromEnv = this.adminUserIdsFromEnv()[0];
    if (fromEnv != null) return fromEnv;
    const list = recipients ?? (await this.resolvePreviewRecipientIds());
    return list[0] ?? null;
  }

  private postsChannelId(anime?: Anime | null): string {
    const fromAnime = String(anime?.channelId ?? '').trim();
    if (fromAnime) return fromAnime;
    return String(
      this.config.get<string>('telegram.postsChannelId') ?? '',
    ).trim();
  }

  private miniAppBotUsername(): string {
    return (
      this.config.get<string>('telegram.miniAppBotUsername')?.trim() ||
      'ShioriMiniBot'
    );
  }

  private draftKeyboard(draftId: string, animeId: string) {
    const miniUrl = buildMiniAppEpisodesUrl(this.miniAppBotUsername(), animeId);
    const successId =
      process.env.CUSTOM_EMOJI_SUCCESS?.trim() || '5206607081334906820';
    const stopId =
      process.env.CUSTOM_EMOJI_STOP?.trim() || '5260293700088511294';
    return {
      inline_keyboard: [
        [
          {
            text: 'انتشار در کانال',
            callback_data: `chdraft_ok_${draftId}`,
            icon_custom_emoji_id: successId,
          },
          {
            text: 'رد',
            callback_data: `chdraft_no_${draftId}`,
            icon_custom_emoji_id: stopId,
          },
        ],
        [
          {
            text: 'دانلود از مینی‌اپ',
            url: miniUrl,
          },
        ],
      ],
    };
  }

  private shouldAttachMiniAppButton(channelId: string): boolean {
    const main = String(
      this.config.get<string>('telegram.postsChannelId') ?? '',
    ).trim();
    // Main TheShioriSub posts: no glass mini-app button until launch.
    if (main && channelId === main) return false;
    return true;
  }

  private channelKeyboard(animeId: string) {
    return {
      inline_keyboard: [
        [
          {
            text: 'دانلود از مینی‌اپ',
            url: buildMiniAppEpisodesUrl(this.miniAppBotUsername(), animeId),
          },
        ],
      ],
    };
  }

  toDraftDto(draft: ChannelPostDraft, anime?: Anime | null) {
    return {
      id: draft.id,
      anime_id: draft.animeId,
      anime_slug: anime?.slug ?? null,
      anime_title: anime?.title ?? null,
      episode_number: draft.episodeNumber,
      proposed_caption: draft.proposedCaption,
      cover_file_id: this.draftCover(draft),
      poster_media_id: draft.posterMediaId ?? null,
      status: draft.status,
      admin_preview_message_id: draft.adminPreviewMessageId,
      admin_preview_chat_id: draft.adminPreviewChatId,
      published_message_id: draft.publishedMessageId,
      channel_id: anime?.channelId ?? this.postsChannelId(anime),
      created_at: draft.createdAt?.toISOString?.() ?? null,
    };
  }

  /**
   * Softsub worker: set episode download_link (+ optional draft).
   * Resolves anime by id/slug, or exact/soft match on title / title_romaji.
   */
  async completeSoftsub(body: {
    anime_id?: string;
    animeId?: string;
    anime_slug?: string;
    animeSlug?: string;
    filename_title?: string;
    filenameTitle?: string;
    episode_number?: number;
    episodeNumber?: number;
    download_link?: string;
    downloadLink?: string;
    create_draft?: boolean;
    createDraft?: boolean;
  }) {
    const episodeNumber = Number(
      body.episode_number ?? body.episodeNumber ?? 0,
    );
    if (!Number.isFinite(episodeNumber) || episodeNumber <= 0) {
      throw new BadRequestException('episode_number required');
    }

    const downloadLink = String(
      body.download_link ?? body.downloadLink ?? '',
    ).trim();
    if (!downloadLink) {
      throw new BadRequestException('download_link required');
    }

    const anime =
      (await this.resolveAnimeOptional(
        body.anime_id ?? body.animeId ?? body.anime_slug ?? body.animeSlug,
      )) ??
      (await this.resolveAnimeByFilenameTitle(
        body.filename_title ?? body.filenameTitle,
      ));

    if (!anime) {
      throw new NotFoundException(
        'Anime not found — set binding anime_id/slug or filename_title match',
      );
    }

    let episode = await this.episodeRepo.findOne({
      where: {
        animeId: anime.id,
        episodeNumber,
        videoFileType: 'softsub',
      },
    });
    const newRelease = !episode?.downloadLink;
    if (!episode) {
      episode = this.episodeRepo.create({
        animeId: anime.id,
        episodeNumber,
        title: null,
        downloadLink,
        videoFileType: 'softsub',
      });
    } else {
      episode.downloadLink = downloadLink;
      if (!episode.videoFileType) episode.videoFileType = 'softsub';
    }
    const saved = await this.episodeRepo.save(episode);
    if (newRelease) await recordEpisodePublication(this.animeRepo, anime.id);

    const wantDraft = body.create_draft !== false && body.createDraft !== false;
    const draft = wantDraft
      ? await this.createFromEpisode(anime.id, episodeNumber, { episodeId: saved.id })
      : { skipped: true as const, reason: 'create_draft_false' };

    return {
      ok: true as const,
      anime_id: anime.id,
      anime_slug: anime.slug,
      episode_id: saved.id,
      episode_number: episodeNumber,
      download_link: saved.downloadLink,
      draft,
    };
  }

  private async resolveAnimeOptional(
    idOrSlug: string | null | undefined,
  ): Promise<Anime | null> {
    const key = String(idOrSlug ?? '').trim();
    if (!key) return null;
    try {
      return await this.resolveAnime(key);
    } catch {
      return null;
    }
  }

  private async resolveAnimeByFilenameTitle(
    titleRaw: string | null | undefined,
  ): Promise<Anime | null> {
    const title = String(titleRaw ?? '').trim();
    if (!title) return null;

    const exact = await this.animeRepo
      .createQueryBuilder('a')
      .where(
        '(LOWER(TRIM(a.title)) = LOWER(:t) OR LOWER(TRIM(a.title_romaji)) = LOWER(:t))',
        { t: title },
      )
      .getOne();
    if (exact) return exact;

    const pattern = `%${title}%`;
    return this.animeRepo
      .createQueryBuilder('a')
      .where(
        '(a.title ILIKE :q OR a.title_romaji ILIKE :q OR a.slug ILIKE :q)',
        { q: pattern },
      )
      .orderBy('a.updatedAt', 'DESC')
      .getOne();
  }

  /**
   * Lightweight anime search for bot bind picker.
   * Matches title / title_romaji / slug (ILIKE).
   */
  async searchAnime(query: string, limitRaw?: number) {
    const q = String(query ?? '').trim();
    if (!q) {
      throw new BadRequestException('query required');
    }

    const limit = Math.min(20, Math.max(1, Number(limitRaw) || 8));
    const pattern = `%${q}%`;

    const rows = await this.animeRepo
      .createQueryBuilder('a')
      .select([
        'a.id',
        'a.slug',
        'a.title',
        'a.year',
        'a.coverImage',
        'a.channelCoverFileId',
        'a.channelPosterMediaId',
        'a.channelCaptionHtml',
      ])
      .where(
        '(a.title ILIKE :q OR a.title_romaji ILIKE :q OR a.slug ILIKE :q)',
        { q: pattern },
      )
      .orderBy('a.updatedAt', 'DESC')
      .take(limit)
      .getMany();

    return {
      items: rows.map((a) => ({
        id: a.id,
        slug: a.slug,
        title: a.title,
        year: a.year,
        cover_image: a.coverImage,
        has_channel_template: hasPublicationTemplate(a),
      })),
    };
  }

  /**
   * Resolve mini-app keyboard for a channel photo post (hidden forwards included).
   */
  async resolveMiniAppMarkup(body: {
    caption?: string;
    origin_channel_id?: string;
    originChannelId?: string;
    origin_message_id?: string | number;
    originMessageId?: string | number;
  }) {
    const originChat = String(
      body.origin_channel_id ?? body.originChannelId ?? '',
    ).trim();
    const originMsg = String(
      body.origin_message_id ?? body.originMessageId ?? '',
    ).trim();

    if (originChat && originMsg) {
      const byBind = await this.animeRepo.findOne({
        where: {
          channelId: originChat,
          channelLatestMessageId: originMsg,
        },
      });
      if (byBind) {
        return {
          matched: true as const,
          anime_id: byBind.id,
          slug: byBind.slug,
          reply_markup: this.channelKeyboard(byBind.id),
        };
      }
    }

    const caption = String(body.caption ?? '');
    if (!caption.trim()) return { matched: false as const };

    const candidates = await this.animeRepo
      .createQueryBuilder('a')
      .where("(a.channelCaptionHtml <> '' OR a.channelPosterMediaId IS NOT NULL)")
      .getMany();

    const cap = caption.toLowerCase();
    let best: Anime | null = null;
    let bestLen = 0;
    for (const a of candidates) {
      for (const needle of [a.title, a.titleRomaji, a.slug]) {
        const n = String(needle ?? '').trim();
        if (n.length < 4) continue;
        if (cap.includes(n.toLowerCase()) && n.length > bestLen) {
          best = a;
          bestLen = n.length;
        }
      }
    }

    if (!best) return { matched: false as const };
    return {
      matched: true as const,
      anime_id: best.id,
      slug: best.slug,
      reply_markup: this.channelKeyboard(best.id),
    };
  }

  async bindTemplate(dto: BindChannelTemplateDto) {
    const anime = await this.resolveAnime(dto.animeIdOrSlug);
    const coverFileId = String(dto.coverFileId ?? '').trim();
    if (!coverFileId) throw new BadRequestException('coverFileId required');

    const channelId = String(dto.channelId ?? '').trim();
    if (!channelId) throw new BadRequestException('channelId required');

    let captionHtml = String(dto.captionHtml ?? '').trim();
    if (!captionHtml) {
      captionHtml = captionEntitiesToHtml(
        String(dto.captionText ?? ''),
        dto.captionEntities ?? [],
      );
    }
    captionHtml = upgradeKnownEmojisToPremiumHtml(captionHtml);
    captionHtml = upgradeSeasonEpisodePackEmoji(captionHtml);
    captionHtml = repairHtmlCaption(captionHtml);
    if (!captionHtml) {
      throw new BadRequestException('caption required');
    }

    anime.channelCoverFileId = coverFileId;
    anime.channelCaptionHtml = captionHtml;
    anime.channelId = channelId;
    if (dto.channelMessageId != null && String(dto.channelMessageId).trim()) {
      anime.channelLatestMessageId = String(dto.channelMessageId);
    }
    anime.updatedAt = new Date();
    try {
      await this.animeRepo.save(anime);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`bindTemplate save failed: ${msg}`);
      if (
        /channel_cover_file_id|channel_caption_html|channel_id|does not exist/i.test(
          msg,
        )
      ) {
        throw new BadRequestException(
          'ستون‌های قالب کانال روی جدول anime نیست — production_schema_catchup.sql را اجرا کن',
        );
      }
      throw err;
    }

    return {
      ok: true,
      anime_id: anime.id,
      slug: anime.slug,
      title: anime.title,
      channel_id: anime.channelId,
      channel_latest_message_id: anime.channelLatestMessageId,
    };
  }

  async getDraft(id: string) {
    const draft = await this.draftRepo.findOne({
      where: { id },
      relations: { anime: true },
    });
    if (!draft) throw new NotFoundException('Draft not found');
    return this.toDraftDto(draft, draft.anime);
  }

  /** Drafts waiting for tel-bot to DM the admin preview. */
  async listPendingPreviews(limitRaw?: number) {
    const limit = Math.min(20, Math.max(1, Number(limitRaw) || 10));
    const drafts = await this.draftRepo.find({
      where: {
        status: 'pending',
        adminPreviewMessageId: IsNull(),
      },
      relations: { anime: true },
      order: { createdAt: 'ASC' },
      take: limit,
    });

    // Auto-reject undeliverable rows so they cannot clog the queue forever.
    const undeliverable = drafts.filter(
      (d) => !this.draftCover(d) || !String(d.proposedCaption ?? '').trim(),
    );
    if (undeliverable.length) {
      await this.draftRepo
        .createQueryBuilder()
        .update(ChannelPostDraft)
        .set({ status: 'rejected' })
        .whereInIds(undeliverable.map((d) => d.id))
        .execute();
      this.logger.warn(
        `auto-rejected ${undeliverable.length} undeliverable channel draft(s)`,
      );
      await this.releaseRejectedJobs(undeliverable.map((d) => d.id));
    }

    const recipients = await this.resolvePreviewRecipientIds();
    const deliverable = drafts.filter(
      (d) => this.draftCover(d) && String(d.proposedCaption ?? '').trim(),
    );

    return {
      items: deliverable.map((d) => ({
        ...this.toDraftDto(d, d.anime),
        admin_user_id: recipients[0] ?? null,
        admin_user_ids: recipients,
        draft_keyboard: this.draftKeyboard(d.id, d.animeId),
      })),
    };
  }

  async ackPreview(
    id: string,
    body: {
      chat_id?: string | number;
      chatId?: string | number;
      message_id?: string | number;
      messageId?: string | number;
    },
  ) {
    const draft = await this.draftRepo.findOne({
      where: { id },
      relations: { anime: true },
    });
    if (!draft) throw new NotFoundException('Draft not found');

    const chatId = String(body.chat_id ?? body.chatId ?? '').trim();
    const messageId = String(body.message_id ?? body.messageId ?? '').trim();
    if (!chatId || !messageId) {
      throw new BadRequestException('chat_id and message_id required');
    }

    draft.adminPreviewChatId = chatId;
    draft.adminPreviewMessageId = messageId;
    await this.draftRepo.save(draft);
    return this.toDraftDto(draft, draft.anime);
  }

  /**
   * Mark draft published after tel-bot already sent the channel post.
   */
  async markPublished(
    id: string,
    body: {
      published_message_id?: string | number;
      publishedMessageId?: string | number;
      channel_id?: string;
      channelId?: string;
    },
  ) {
    const draft = await this.draftRepo.findOne({
      where: { id },
      relations: { anime: true },
    });
    if (!draft) throw new NotFoundException('Draft not found');
    if (draft.status === 'published') {
      return this.toDraftDto(draft, draft.anime);
    }
    if (draft.status !== 'pending') {
      throw new BadRequestException(`Draft status is ${draft.status}`);
    }

    const anime = draft.anime;
    if (!anime) throw new NotFoundException('Anime not found for draft');

    const messageId = String(
      body.published_message_id ?? body.publishedMessageId ?? '',
    ).trim();
    if (!messageId) {
      throw new BadRequestException('published_message_id required');
    }

    const cover = draft.coverFileId || anime.channelCoverFileId;

    draft.status = 'published';
    draft.publishedMessageId = messageId;
    await this.draftRepo.save(draft);

    // A media-backed post must never replace a reusable Telegram binding.
    if (!draft.posterMediaId && !anime.channelPosterMediaId) {
      anime.channelCaptionHtml = draft.proposedCaption;
      if (cover) anime.channelCoverFileId = cover;
      anime.updatedAt = new Date();
      await this.animeRepo.save(anime);
    }

    // Close linked softsub automation job if any
    const job = await this.automationJobRepo.findOne({
      where: { draftId: draft.id, state: 'AWAITING_APPROVAL' },
    });
    if (job) {
      const from = job.state;
      job.state = 'PUBLISHED';
      job.progress = {
        ...(job.progress ?? {}),
        publish_completed_at: new Date().toISOString(),
      };
      job.updatedAt = new Date();
      await this.automationJobRepo.save(job);
      await this.automationEventRepo.save(
        this.automationEventRepo.create({
          jobId: job.id,
          fromState: from,
          toState: 'PUBLISHED',
          message: 'published via channel draft',
          meta: { draft_id: draft.id, published_message_id: messageId },
        }),
      );
    }

    return this.toDraftDto(draft, anime);
  }

  /**
   * Build draft from a newly inserted episode.
   * Preview DM is delivered by tel-bot (polls pending-preview) because the API
   * host often cannot reach api.telegram.org.
   */
  async createFromEpisode(
    animeId: string,
    episodeNumber: number,
    opts?: { requestedByTelegramId?: string | number | null; episodeId?: string; softsubLink?: string; testLink?: string },
  ) {
    const anime = await this.animeRepo.findOne({ where: { id: animeId } });
    if (!anime) throw new NotFoundException('Anime not found');

    if (!hasPublicationTemplate(anime)) {
      this.logger.log(
        `channel draft skipped (no template) anime=${animeId} ep=${episodeNumber}`,
      );
      return {
        skipped: true as const,
        reason: 'no_channel_template',
        anime_id: animeId,
        episode_number: episodeNumber,
      };
    }

    const poster = await this.publicationPoster(anime);
    const useBoundCaption = publicationSource(anime) === 'telegram';
    const boundCaption = useBoundCaption ? anime.channelCaptionHtml! : '';
    const episode = opts?.testLink !== undefined
      ? { episodeNumber, videoFileType: 'softsub' as const, downloadLink: opts.testLink }
      : await this.episodeRepo.findOne({
      where: {
        animeId, episodeNumber,
        ...(opts?.episodeId ? { id: opts.episodeId } : {}),
        ...(opts?.softsubLink ? { videoFileType: 'softsub', downloadLink: opts.softsubLink } : {}),
      },
    });
    if (!episode) throw new NotFoundException('Episode not found');

    const videoUrl = String(episode.downloadLink ?? '').trim();
    if (!videoUrl) {
      return {
        skipped: true as const,
        reason: 'no_download_link',
        anime_id: animeId,
        episode_number: episodeNumber,
      };
    }

    // Rebuild episode lines for the current cour window only:
    // if the template has P##: Episode [a-b], start after b; else from E01.
    // S## pack lines are previous seasons and do not affect this window.
    const catalogEps = await this.episodeRepo.find({
      where: { animeId },
      order: { episodeNumber: 'ASC' },
    });
    const subtitles = await this.subtitleRepo.find({ where: { animeId } });
    const subByEp = new Map<number, string>();
    for (const sub of subtitles) {
      const n = Number(sub.episodeNumber);
      const link = String(sub.subtitleLink ?? '').trim();
      if (Number.isFinite(n) && link) subByEp.set(n, link);
    }

    const focus = Number(episodeNumber);
    const startAfter = getMaxPackedEpisodeEnd(boundCaption);
    if (startAfter > 0) {
      this.logger.log(
        `channel draft cour window anime=${animeId} ep=${episodeNumber} startAfter=${startAfter}`,
      );
    }

    const miniAppEpisodesUrl = buildMiniAppEpisodesUrl(
      this.miniAppBotUsername(),
      anime.slug?.trim() || anime.id,
    );

    const episodeLines: string[] = [];
    const entries = opts?.testLink === undefined ? catalogEps : [
      ...catalogEps.filter(ep => Number(ep.episodeNumber) !== focus),
      episode,
    ];
    for (const ep of entries) {
      const n = Number(ep.episodeNumber);
      if (!Number.isFinite(n) || n > focus) continue;
      if (n <= startAfter) continue;
      const link = String(ep.downloadLink ?? '').trim();
      if (!link) continue;
      const urls = channelDraftEpisodeLinkUrls({
        episodeNumber: n,
        botVideoUrl: link,
        botSubtitleUrl: subByEp.get(n) ?? null,
        miniAppEpisodesUrl,
      });
      episodeLines.push(
        buildEpisodeCaptionLine({
          episodeNumber: n,
          videoUrl: urls.videoUrl,
          subtitleUrl: urls.subtitleUrl,
          videoFileType: ep.videoFileType,
          isNew: n === focus,
        }),
      );
    }

    if (!episodeLines.length) {
      const urls = channelDraftEpisodeLinkUrls({
        episodeNumber: focus,
        botVideoUrl: videoUrl,
        botSubtitleUrl: subByEp.get(focus) ?? null,
        miniAppEpisodesUrl,
      });
      episodeLines.push(
        buildEpisodeCaptionLine({
          episodeNumber,
          videoUrl: urls.videoUrl,
          subtitleUrl: urls.subtitleUrl,
          videoFileType: episode.videoFileType,
          isNew: true,
        }),
      );
    }

    const templateHtml = upgradeSeasonEpisodePackEmoji(
      upgradeKnownEmojisToPremiumHtml(boundCaption),
    );
    if (!poster && opts?.testLink === undefined && templateHtml !== anime.channelCaptionHtml) {
      anime.channelCaptionHtml = templateHtml;
      anime.updatedAt = new Date();
      await this.animeRepo.save(anime);
    }

    const proposedCaption = repairHtmlCaption(
      upgradeSeasonEpisodePackEmoji(
        useBoundCaption
          ? replaceEpisodeLinesInCaption(templateHtml, episodeLines)
          : upgradeKnownEmojisToPremiumHtml(renderPublicationText(anime, episodeLines)),
      ),
    );

    if (!isCaptionWithinPhotoBudget(proposedCaption)) {
      const len = telegramHtmlCaptionPlainLength(proposedCaption);
      this.logger.warn(
        `channel draft caption too long anime=${animeId} ep=${episodeNumber} len=${len}/${TELEGRAM_PHOTO_CAPTION_MAX} startAfter=${startAfter} lines=${episodeLines.length}`,
      );
      throw new BadRequestException(
        `Channel caption too long (${len}/${TELEGRAM_PHOTO_CAPTION_MAX} chars). Add a P01: Episode [a-b] pack line for earlier cours in the bound template, or shorten the caption.`,
      );
    }

    if (opts?.testLink !== undefined) {
      return { skipped: true as const, reason: 'test_preview', preview: proposedCaption,
        anime_id: animeId, episode_number: episodeNumber, poster };
    }

    // A different episode may still be awaiting approval.
    const replaced = await this.draftRepo
      .createQueryBuilder()
      .update(ChannelPostDraft)
      .set({ status: 'rejected' })
      .where('anime_id = :animeId', { animeId })
      .andWhere('episode_number = :episodeNumber', { episodeNumber })
      .andWhere('status = :status', { status: 'pending' })
      .andWhere('admin_preview_message_id IS NULL')
      .returning('id')
      .execute();
    await this.releaseRejectedJobs(replaced.raw.map((d: { id: string }) => d.id));

    const recipients = await this.resolvePreviewRecipientIds([
      opts?.requestedByTelegramId,
    ]);
    const primaryAdminId = await this.primaryAdminUserId(recipients);
    const draft = await this.draftRepo.save(
      this.draftRepo.create({
        animeId,
        episodeNumber,
        proposedCaption,
        coverFileId: poster ? null : anime.channelCoverFileId,
        posterMediaId: poster?.media_id ?? null,
        status: 'pending',
        adminPreviewChatId:
          primaryAdminId != null ? String(primaryAdminId) : null,
      }),
    );

    this.logger.log(
      `channel draft queued for bot preview draft=${draft.id} anime=${animeId} ep=${episodeNumber} recipients=${recipients.join(',') || 'none'}`,
    );

    return {
      skipped: false as const,
      draft: this.toDraftDto(draft, anime),
      preview_sent: false,
      preview_queued: true,
      preview_recipient_ids: recipients,
      reason: recipients.length ? 'queued_for_bot' : 'admin_not_configured',
    };
  }

  private async releaseRejectedJobs(ids: string[]) {
    if (!ids.length) return;
    // A replacement draft must never inherit an older approval.
    await this.automationJobRepo.createQueryBuilder()
      .update(AutomationJob)
      .set({
        state: 'NEEDS_REVIEW',
        draftId: null,
        errorCode: 'draft_failed',
        errorMessage: 'پیش‌نویس رد شد. پیش از انتشار دوباره بررسی کنید.',
        progress: () => "progress - 'publish_requested_at' - 'publish_claimed_at'",
        updatedAt: new Date(),
      })
      .where('draft_id IN (:...ids)', { ids })
      .andWhere('state IN (:...states)', { states: ['AWAITING_APPROVAL', 'DRAFT_QUEUED'] })
      .execute();
  }

  async rejectDraft(id: string) {
    const draft = await this.draftRepo.findOne({ where: { id } });
    if (!draft) throw new NotFoundException('Draft not found');
    if (draft.status !== 'pending') {
      return this.toDraftDto(draft);
    }

    draft.status = 'rejected';
    await this.draftRepo.save(draft);
    await this.releaseRejectedJobs([draft.id]);
    // Keyboard clear is done by tel-bot (API often cannot reach Telegram).
    return this.toDraftDto(draft);
  }

  /** Reject pending drafts that still await admin preview DM (clear bot queue). */
  async clearPendingPreviews() {
    const result = await this.draftRepo
      .createQueryBuilder()
      .update(ChannelPostDraft)
      .set({ status: 'rejected' })
      .where('status = :status', { status: 'pending' })
      .andWhere('admin_preview_message_id IS NULL')
      .returning('id')
      .execute();
    await this.releaseRejectedJobs(result.raw.map((d: { id: string }) => d.id));

    const cleared = Number(result.affected ?? 0);
    this.logger.log(`cleared ${cleared} pending channel draft preview(s)`);
    return { ok: true as const, cleared };
  }

  /**
   * Prepare publish payload for tel-bot. Does not call Telegram from API.
   */
  async publishDraft(
    id: string,
    body?: { channel_id?: string; channelId?: string },
  ) {
    const draft = await this.draftRepo.findOne({
      where: { id },
      relations: { anime: true },
    });
    if (!draft) throw new NotFoundException('Draft not found');
    if (draft.status === 'published') {
      return {
        needs_bot_send: false as const,
        already_published: true as const,
        draft: this.toDraftDto(draft, draft.anime),
      };
    }
    if (draft.status !== 'pending') {
      throw new BadRequestException(`Draft status is ${draft.status}`);
    }

    const anime = draft.anime;
    if (!anime) throw new NotFoundException('Anime not found for draft');

    const requested = String(body?.channel_id ?? body?.channelId ?? '').trim();
    const channelId = requested || this.postsChannelId(anime);
    if (!channelId) {
      throw new BadRequestException(
        'channel_id required (or set PUBLIC_POSTS_CHANNEL_ID / anime.channel_id)',
      );
    }

    const cover = this.draftCover(draft) || anime.channelCoverFileId;
    if (!cover) throw new BadRequestException('cover file id missing');

    const sourceChatId = draft.posterMediaId ? '' : String(anime.channelId ?? '').trim();
    const sourceMessageId = draft.posterMediaId ? '' : String(anime.channelLatestMessageId ?? '').trim();

    return {
      needs_bot_send: true as const,
      draft: this.toDraftDto(draft, anime),
      channel_id: channelId,
      cover_file_id: cover,
      caption: repairHtmlCaption(draft.proposedCaption),
      reply_markup: this.shouldAttachMiniAppButton(channelId)
        ? this.channelKeyboard(anime.id)
        : undefined,
      anime_id: anime.id,
      source_chat_id: sourceChatId || null,
      source_message_id: sourceMessageId || null,
    };
  }
}
