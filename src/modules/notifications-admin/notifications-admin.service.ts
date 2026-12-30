import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  Anime,
  AnimeEpisode,
  BotSetting,
  NotificationCampaign,
  TelegramDmOutbox,
  TelegramUser,
  UserAnimeAiringReminder,
  UserAnimeListEntry,
  UserNotification,
} from '../../entities';
import { TelegramDmOutboxService } from '../telegram-dm/telegram-dm-outbox.service';
import { TelegramBotService } from '../../telegram/telegram-bot.service';
import {
  ListNotificationCampaignsQueryDto,
  NotifyEpisodeReleaseDto,
  SendBroadcastDto,
} from './notifications-admin.dto';
import { Logger } from '@nestjs/common';
import {
  audienceLabel,
  audienceSettingKey,
  classifyDeliveryError,
  deliveryStatus,
  escapeCsvCell,
} from './delivery.util';

export type NotificationCampaignRow = {
  id: string;
  kind: string;
  anime_id: string | null;
  anime_title: string | null;
  episode_number: number | null;
  title: string;
  message: string;
  recipient_count: number;
  telegram_sent_count: number;
  created_at: string;
};

export type EpisodeReleaseNotifyResult = {
  ok: boolean;
  already_sent?: boolean;
  campaign_id?: string;
  inbox_created?: number;
  telegram_candidates?: number;
  telegram_queued?: number;
  telegram_sent?: number;
  telegram_delivery?: 'direct' | 'queued_for_bot' | 'mixed' | 'skipped';
  telegram_errors?: Array<{ chat_id: number; message: string }>;
};

const pickAnimeTitle = (anime: Anime): string => {
  const title = anime.title?.trim();
  if (title) return title;
  const romaji = anime.titleRomaji?.trim();
  if (romaji) return romaji;
  return 'انیمه';
};

const escapeHtml = (value: string) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Same channel-address marker as TheShioriSub captions (override via CUSTOM_EMOJI_CHAT). */
const channelAddressEmoji = (): string => {
  const id = process.env.CUSTOM_EMOJI_CHAT?.trim() || '5215334566549540768';
  return `<tg-emoji emoji-id="${id}">💬</tg-emoji>`;
};

const buildEpisodeReleaseInboxMessage = (
  episodeNumber: number,
  animeTitle: string,
): string => `قسمت ${episodeNumber} انیمه ${animeTitle} آماده‌ی دانلوده.`;

const buildEpisodeReleaseTelegramMessage = (
  episodeNumber: number,
  animeTitle: string,
): string => {
  const marker = channelAddressEmoji();
  return [
    `قسمت ${episodeNumber} انیمه <b>${escapeHtml(animeTitle)}</b> آماده‌ی دانلوده.`,
    '',
    `${marker} @TheShiori`,
    `${marker} @TheShioriSub`,
  ].join('\n');
};

@Injectable()
export class NotificationsAdminService {
  constructor(
    @InjectRepository(NotificationCampaign)
    private readonly campaignsRepo: Repository<NotificationCampaign>,
    @InjectRepository(Anime)
    private readonly animeRepo: Repository<Anime>,
    @InjectRepository(AnimeEpisode)
    private readonly episodesRepo: Repository<AnimeEpisode>,
    @InjectRepository(UserAnimeAiringReminder)
    private readonly remindersRepo: Repository<UserAnimeAiringReminder>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly telegramBot: TelegramBotService,
    private readonly telegramDmOutbox: TelegramDmOutboxService,
    private readonly config: ConfigService,
    @InjectRepository(BotSetting)
    private readonly settingsRepo: Repository<BotSetting>,
    @InjectRepository(TelegramDmOutbox)
    private readonly outboxRepo: Repository<TelegramDmOutbox>,
  ) {}

  private readonly logger = new Logger(NotificationsAdminService.name);

  async listCampaigns(query: ListNotificationCampaignsQueryDto) {
    const { from, to, before, beforeId, kind, limit = 50 } = query;
    if (from && to && from > to) {
      throw new BadRequestException(
        'تاریخ شروع باید پیش از پایان یا برابر آن باشد.',
      );
    }
    if (beforeId && !before) throw new BadRequestException('Missing before');
    const usePage = query.page != null;
    const page = usePage ? Math.max(1, Number(query.page)) : 1;
    const failedOnly = query.delivery === 'failed';

    // One snapshot for the full summary and page, even past the final row.
    // Keep PostgreSQL microseconds in the cursor and break timestamp ties by UUID.
    const failedClause = failedOnly
      ? `AND EXISTS (SELECT 1 FROM telegram_dm_outbox o WHERE o.campaign_id = c.id AND o.status = 'failed')`
      : '';
    const pageClause = usePage
      ? `ORDER BY created_at DESC, id DESC LIMIT $7 OFFSET $8`
      : `WHERE $5::timestamptz IS NULL OR (created_at, id) < ($5, $6::uuid)
        ORDER BY created_at DESC, id DESC LIMIT $7`;
    const params: unknown[] = [
      kind ?? null,
      from ?? null,
      to ?? null,
      query.search?.trim() || null,
      before ?? null,
      beforeId ?? null,
      usePage ? limit : limit + 1,
    ];
    if (usePage) params.push((page - 1) * limit);

    const [result] = await this.dataSource.query<
      {
        total: number;
        recipient_count: number;
        telegram_sent_count: number;
        items: NotificationCampaignRow[];
      }[]
    >(
      `
      WITH matches AS NOT MATERIALIZED (
        SELECT c.id, coalesce(c.kind, 'new_episode') AS kind, c.anime_id,
          a.title AS anime_title, c.episode_number, c.title, c.message,
          c.recipient_count, c.telegram_sent_count, c.created_at
        FROM notification_campaigns c LEFT JOIN anime a ON a.id = c.anime_id
        WHERE ($1::text IS NULL OR coalesce(c.kind, 'new_episode') = $1)
          AND ($2::date IS NULL OR c.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Tehran'))
          AND ($3::date IS NULL OR c.created_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran'))
          AND ($4::text IS NULL OR strpos(
            translate(lower(concat(c.title, ' ', c.message, ' ', a.title, ' ',
              trim_scale(c.episode_number))), 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789'),
            translate(lower($4), 'يك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', 'یک01234567890123456789')
          ) > 0)
          ${failedClause}
      ), page AS (
        SELECT * FROM matches
        ${pageClause}
      )
      SELECT count(*)::float8 AS total,
        coalesce(sum(recipient_count), 0)::float8 AS recipient_count,
        coalesce(sum(telegram_sent_count), 0)::float8 AS telegram_sent_count,
        (SELECT coalesce(json_agg(page ORDER BY created_at DESC, id DESC), '[]') FROM page) AS items
      FROM matches
    `,
      params,
    );

    let hasMore: boolean;
    if (usePage) {
      hasMore = page * limit < result.total;
    } else {
      hasMore = result.items.length > limit;
      if (hasMore) result.items.pop();
    }
    const last = hasMore && !usePage ? result.items[limit - 1] : null;
    const items = await this.withDelivery(result.items);
    return {
      ...result,
      items,
      has_more: hasMore,
      next_before: last?.created_at ?? null,
      next_before_id: last?.id ?? null,
      ...(usePage
        ? {
            page,
            page_size: limit,
            total_pages: Math.max(1, Math.ceil(result.total / limit)),
          }
        : {}),
    };
  }

  private async episodeContext(dto: NotifyEpisodeReleaseDto) {
    const anime = await this.animeRepo.findOne({ where: { id: dto.animeId } });
    if (!anime) throw new NotFoundException('anime not found');

    const episode = await this.episodesRepo.findOne({
      where: { animeId: dto.animeId, episodeNumber: dto.episodeNumber },
    });
    if (!episode) {
      throw new BadRequestException('episode not found for this anime');
    }

    const existingRows = await this.campaignsRepo.find({
      where: {
        kind: 'new_episode',
        animeId: dto.animeId,
        episodeNumber: dto.episodeNumber,
      },
      order: { createdAt: 'DESC' },
      take: 1,
    });
    return { anime, existing: existingRows[0] };
  }

  private async episodeRecipients(dto: NotifyEpisodeReleaseDto) {
    const prefOn = (value: unknown): boolean => {
      if (value === false || value === 0 || value === '0') return false;
      if (value === 'f' || value === 'false' || value === 'FALSE') return false;
      return true; // default true (null / true / 't')
    };

    // Reminder holders ∩ channel prefs. Skip users with both channels off.
    const reminderRows = await this.remindersRepo
      .createQueryBuilder('r')
      .innerJoin(TelegramUser, 'u', 'u.telegram_user_id = r.telegram_user_id')
      .where('r.anime_id = :animeId', { animeId: dto.animeId })
      .select('r.telegram_user_id', 'telegram_user_id')
      .addSelect('u.notify_new_episode', 'notify_new_episode')
      .addSelect('u.notify_telegram_dm', 'notify_telegram_dm')
      .getRawMany<{
        telegram_user_id: string;
        notify_new_episode: unknown;
        notify_telegram_dm: unknown;
      }>();

    const recipients = reminderRows.filter(
      (row) => prefOn(row.notify_new_episode) || prefOn(row.notify_telegram_dm),
    );
    const inboxRecipients = recipients.filter((row) =>
      prefOn(row.notify_new_episode),
    );

    const telegramUserIds = recipients
      .filter((row) => prefOn(row.notify_telegram_dm))
      .map((row) => Number(row.telegram_user_id))
      .filter((id) => Number.isFinite(id) && id > 0);

    return { inboxRecipients, telegramUserIds };
  }

  private readonly pendingEpisodes = new Map<
    string,
    { token: string; digest: string; until: number }
  >();

  private episodeDigest(
    dto: NotifyEpisodeReleaseDto,
    title: string,
    previous: string | undefined,
    recipients: Awaited<
      ReturnType<NotificationsAdminService['episodeRecipients']>
    >,
  ) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          dto.animeId,
          dto.episodeNumber,
          title,
          previous,
          dto.miniAppBaseUrl,
          dto.sendTelegram !== false,
          recipients.inboxRecipients
            .map((row) => String(row.telegram_user_id))
            .sort(),
          dto.sendTelegram === false
            ? []
            : [...recipients.telegramUserIds].sort(),
        ]),
      )
      .digest('hex');
  }

  async previewEpisode(dto: NotifyEpisodeReleaseDto, actor: string | number) {
    const { anime, existing } = await this.episodeContext(dto);
    const { inboxRecipients, telegramUserIds } =
      await this.episodeRecipients(dto);
    const title = pickAnimeTitle(anime);
    const confirmation = randomUUID();
    const now = Date.now();
    for (const [key, entry] of this.pendingEpisodes) {
      if (entry.until <= now) this.pendingEpisodes.delete(key);
    }
    this.pendingEpisodes.set(String(actor), {
      token: confirmation,
      until: now + 300000,
      digest: this.episodeDigest(dto, title, existing?.id, {
        inboxRecipients,
        telegramUserIds,
      }),
    });
    return {
      confirmation,
      anime_title: title,
      message: buildEpisodeReleaseInboxMessage(dto.episodeNumber, title),
      inbox: inboxRecipients.length,
      telegram: dto.sendTelegram === false ? 0 : telegramUserIds.length,
      already_sent: Boolean(existing),
    };
  }

  async notifyEpisodeRelease(
    dto: NotifyEpisodeReleaseDto,
    createdBy: string | number | null,
    source: 'dashboard' | 'automation' = 'dashboard',
  ): Promise<EpisodeReleaseNotifyResult> {
    const { anime, existing } = await this.episodeContext(dto);
    const recipients =
      source === 'dashboard' ? await this.episodeRecipients(dto) : null;
    if (recipients) {
      const actor = String(createdBy);
      const pending = this.pendingEpisodes.get(actor);
      if (pending && pending.token === dto.confirmation)
        this.pendingEpisodes.delete(actor);
      if (
        !pending ||
        pending.token !== dto.confirmation ||
        pending.until <= Date.now() ||
        Boolean(existing) !== Boolean(dto.forceResend) ||
        pending.digest !==
          this.episodeDigest(
            dto,
            pickAnimeTitle(anime),
            existing?.id,
            recipients,
          ) ||
        (!recipients.inboxRecipients.length &&
          (dto.sendTelegram === false || !recipients.telegramUserIds.length))
      ) {
        throw new BadRequestException(
          'پیش‌نمایش معتبر نیست یا مخاطبان و سابقهٔ ارسال تغییر کرده‌اند. دوباره بررسی کنید.',
        );
      }
    }
    if (!dto.forceResend) {
      if (existing) {
        return {
          ok: true,
          already_sent: true,
          campaign_id: existing.id,
          inbox_created: existing.recipientCount ?? 0,
          telegram_candidates: 0,
          telegram_sent: existing.telegramSentCount ?? 0,
        };
      }
    }

    const animeTitle = pickAnimeTitle(anime);
    const title = 'قسمت جدید منتشر شد';
    const message = buildEpisodeReleaseInboxMessage(
      dto.episodeNumber,
      animeTitle,
    );
    const telegramMessage = buildEpisodeReleaseTelegramMessage(
      dto.episodeNumber,
      animeTitle,
    );
    const href = `/anime/${dto.animeId}`;

    const { inboxRecipients, telegramUserIds } =
      recipients ?? (await this.episodeRecipients(dto));
    const createdById =
      createdBy == null || createdBy === ''
        ? null
        : String(createdBy).match(/^\d+$/)
          ? String(createdBy)
          : null;

    const campaign = await this.dataSource.transaction(async (manager) => {
      const savedCampaign = await manager.save(NotificationCampaign, {
        kind: 'new_episode',
        animeId: dto.animeId,
        episodeNumber: dto.episodeNumber,
        title,
        message,
        recipientCount: inboxRecipients.length,
        telegramSentCount: 0,
        createdBy: createdById,
      });

      if (inboxRecipients.length > 0) {
        await manager.insert(
          UserNotification,
          inboxRecipients.map((row) => ({
            telegramUserId: row.telegram_user_id,
            kind: 'new_episode',
            title,
            message,
            href,
            animeId: dto.animeId,
            episodeNumber: dto.episodeNumber,
            campaignId: savedCampaign.id,
            isRead: false,
          })),
        );
      }

      return savedCampaign;
    });

    let telegramSent = 0;
    let telegramQueued = 0;
    let telegramErrors: Array<{ chat_id: number; message: string }> = [];
    let telegramDelivery: EpisodeReleaseNotifyResult['telegram_delivery'] =
      'skipped';

    if (dto.sendTelegram !== false && telegramUserIds.length > 0) {
      const miniAppBaseUrl = this.resolveMiniAppBaseUrl(dto.miniAppBaseUrl);
      const webAppUrl =
        miniAppBaseUrl.length > 0 ? `${miniAppBaseUrl}${href}` : null;

      const delivered = await this.deliverTelegramDms({
        campaignId: campaign.id,
        chatIds: telegramUserIds,
        text: telegramMessage,
        webAppUrl,
        parseMode: 'HTML',
      });
      telegramSent = delivered.sent;
      telegramQueued = delivered.queued;
      telegramErrors = delivered.errors;
      telegramDelivery = delivered.delivery;
    }

    return {
      ok: true,
      campaign_id: campaign.id,
      inbox_created: inboxRecipients.length,
      telegram_candidates: telegramUserIds.length,
      telegram_queued: telegramQueued,
      telegram_sent: telegramSent,
      telegram_delivery: telegramDelivery,
      telegram_errors: telegramErrors.length > 0 ? telegramErrors : undefined,
    };
  }

  /**
   * Prefer direct send via mini-app bot token (Europe API can reach Telegram).
   * Queue remaining failures to tel-bot outbox as fallback.
   */
  private async deliverTelegramDms(opts: {
    campaignId: string;
    chatIds: number[];
    text: string;
    webAppUrl?: string | null;
    parseMode?: 'HTML' | 'Markdown';
  }): Promise<{
    sent: number;
    queued: number;
    errors: Array<{ chat_id: number; message: string }>;
    delivery: NonNullable<EpisodeReleaseNotifyResult['telegram_delivery']>;
  }> {
    const result = await this.telegramBot.sendEpisodeNotifications({
      chatIds: opts.chatIds,
      text: opts.text,
      webAppUrl: opts.webAppUrl,
      parseMode: opts.parseMode,
    });

    const sent = result.sent;
    const errors = [...result.errors];

    if (sent > 0) {
      await this.campaignsRepo.update(opts.campaignId, {
        telegramSentCount: sent,
      });
      if (result.sentChatIds.length > 0) {
        await this.dataSource
          .createQueryBuilder()
          .update(UserNotification)
          .set({ telegramSentAt: () => 'now()' })
          .where('campaign_id = :campaignId', { campaignId: opts.campaignId })
          .andWhere('telegram_user_id IN (:...ids)', {
            ids: result.sentChatIds.map(String),
          })
          .execute();
      }
    }

    const failedChatIds = errors
      .map((row) => row.chat_id)
      .filter((id) => Number.isFinite(id) && id > 0);

    let queued = 0;
    if (failedChatIds.length > 0) {
      const looksLikeNetwork = errors.some((row) =>
        /fetch failed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network/i.test(
          row.message,
        ),
      );
      // Queue all remaining failures when network is broken; otherwise only
      // queue when nothing was sent directly (full outage / missing token).
      const shouldQueue = looksLikeNetwork || sent === 0;

      if (!shouldQueue) {
        await this.persistDirectFailures(opts.campaignId, errors, opts);
      }

      if (shouldQueue) {
        queued = await this.telegramDmOutbox.enqueueMany(
          failedChatIds.map((chatId) => ({
            campaignId: opts.campaignId,
            chatId,
            text: opts.text,
            webAppUrl: opts.webAppUrl,
          })),
        );
      }
    }

    const delivery =
      sent > 0 && queued > 0
        ? ('mixed' as const)
        : sent > 0
          ? ('direct' as const)
          : queued > 0
            ? ('queued_for_bot' as const)
            : ('skipped' as const);

    return {
      sent,
      queued,
      errors: queued > 0 ? [] : errors.slice(0, 10),
      delivery,
    };
  }

  private resolveMiniAppBaseUrl(dtoUrl?: string | null): string {
    const sanitize = (raw: string): string => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      try {
        const host = new URL(trimmed).hostname.toLowerCase();
        if (host.includes('dash.')) return '';
        return trimmed.replace(/\/$/, '');
      } catch {
        return '';
      }
    };
    return (
      sanitize(this.config.get<string>('miniApp.baseUrl') ?? '') ||
      sanitize(dtoUrl ?? '')
    );
  }

  // One short-lived, single-use confirmation per operator. A restart invalidates previews.
  private readonly pendingBroadcasts = new Map<
    string,
    { token: string; digest: string; until: number }
  >();

  async sendBroadcast(
    dto: SendBroadcastDto,
    createdBy: string | number | null,
    operation: 'preview' | 'send' | 'self' = 'send',
  ) {
    const title = dto.title.trim();
    const message = dto.message.trim();
    if (!title || !message) {
      throw new BadRequestException('title and message are required');
    }

    const hrefFromDto = dto.href?.trim();
    const defaultHref = dto.animeId
      ? `/anime/${encodeURIComponent(dto.animeId)}`
      : null;
    const resolvedHref = hrefFromDto || defaultHref;

    const audience = dto.audience;
    if (
      !createdBy ||
      !['all', 'airing_reminder', 'in_list'].includes(audience) ||
      typeof dto.sendTelegram !== 'boolean' ||
      (audience === 'all' && dto.animeId)
    ) {
      throw new BadRequestException('مخاطب و مسیر ارسال را مشخص کنید.');
    }
    let recipientIds: string[];

    if (audience === 'airing_reminder') {
      if (!dto.animeId) {
        throw new BadRequestException(
          'animeId required for airing_reminder audience',
        );
      }
      const rows = await this.remindersRepo.find({
        where: { animeId: dto.animeId },
        select: { telegramUserId: true },
      });
      recipientIds = rows.map((r) => r.telegramUserId);
    } else if (audience === 'in_list') {
      if (!dto.animeId) {
        throw new BadRequestException('animeId required for in_list audience');
      }
      const rows = await this.dataSource
        .getRepository(UserAnimeListEntry)
        .find({
          where: { animeId: dto.animeId },
          select: { telegramUserId: true },
        });
      recipientIds = [...new Set(rows.map((r) => r.telegramUserId))];
    } else {
      // all users
      const rows = await this.dataSource
        .getRepository(TelegramUser)
        .find({ select: { telegramUserId: true } });
      recipientIds = rows.map((r) => r.telegramUserId);
    }

    recipientIds = [...new Set(recipientIds)].sort();
    if (!recipientIds.length)
      throw new BadRequestException('این گروه گیرنده‌ای ندارد.');
    const actor = String(createdBy);
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          title,
          message,
          resolvedHref,
          audience,
          dto.animeId,
          dto.sendTelegram,
          recipientIds,
        ]),
      )
      .digest('hex');
    const now = Date.now();
    for (const [id, item] of this.pendingBroadcasts) {
      if (item.until <= now) this.pendingBroadcasts.delete(id);
    }
    if (operation === 'preview') {
      const token = randomUUID();
      this.pendingBroadcasts.set(actor, { token, digest, until: now + 300000 });
      return {
        confirmation: token,
        inbox: recipientIds.length,
        href: resolvedHref,
        telegram: dto.sendTelegram
          ? recipientIds.filter(
              (id) => Number.isFinite(Number(id)) && Number(id) > 0,
            ).length
          : 0,
      };
    }
    const pending = this.pendingBroadcasts.get(actor);
    if (pending?.token === dto.confirmation && pending?.digest !== digest) {
      this.pendingBroadcasts.delete(actor);
    }
    if (
      !pending ||
      pending.token !== dto.confirmation ||
      pending.digest !== digest
    ) {
      throw new BadRequestException(
        'پیش‌نمایش منقضی شده یا مخاطبان تغییر کرده‌اند. دوباره بررسی کنید.',
      );
    }
    if (operation === 'self') {
      if (!/^[1-9]\d*$/.test(actor) || !Number.isSafeInteger(Number(actor))) {
        throw new BadRequestException('حساب تلگرام مدیر معتبر نیست.');
      }
      const result = await this.telegramBot.sendEpisodeNotifications({
        chatIds: [Number(actor)],
        text: `[آزمایشی]\n${title}\n${message}`,
        webAppUrl: null,
      });
      if (result.sent !== 1)
        throw new BadRequestException('ارسال آزمایشی به حساب شما انجام نشد.');
      return { ok: true };
    }
    this.pendingBroadcasts.delete(actor);

    const createdById =
      createdBy == null || createdBy === ''
        ? null
        : String(createdBy).match(/^\d+$/)
          ? String(createdBy)
          : null;

    const campaign = await this.dataSource.transaction(async (manager) => {
      const savedCampaign = await manager.save(NotificationCampaign, {
        kind: 'broadcast',
        animeId: dto.animeId ?? null,
        episodeNumber: null,
        title,
        message,
        recipientCount: recipientIds.length,
        telegramSentCount: 0,
        createdBy: createdById,
      });

      await manager.insert(
        UserNotification,
        recipientIds.map((id) => ({
          telegramUserId: id,
          kind: 'broadcast',
          title,
          message,
          href: resolvedHref,
          animeId: dto.animeId ?? null,
          episodeNumber: null,
          campaignId: savedCampaign.id,
          isRead: false,
        })),
      );

      return savedCampaign;
    });

    await this.storeAudience(campaign.id, audience);

    let telegramSent = 0;
    let telegramQueued = 0;
    let telegramErrors: Array<{ chat_id: number; message: string }> | undefined;

    if (dto.sendTelegram !== false) {
      const chatIds = recipientIds
        .map(Number)
        .filter((id) => Number.isFinite(id) && id > 0);

      if (chatIds.length > 0) {
        const delivered = await this.deliverTelegramDms({
          campaignId: campaign.id,
          chatIds,
          text: `${title}\n${message}`,
          webAppUrl: null,
        });
        telegramSent = delivered.sent;
        telegramQueued = delivered.queued;
        telegramErrors = delivered.errors.length ? delivered.errors : undefined;

        return {
          ok: true,
          campaign_id: campaign.id,
          inbox_created: recipientIds.length,
          telegram_queued: telegramQueued,
          telegram_sent: telegramSent,
          telegram_delivery: delivered.delivery,
          telegram_errors: telegramErrors,
        };
      }
    }

    return {
      ok: true,
      campaign_id: campaign.id,
      inbox_created: recipientIds.length,
      telegram_queued: 0,
      telegram_sent: 0,
      telegram_delivery: 'skipped' as const,
    };
  }

  private async storeAudience(campaignId: string, audience: string) {
    try {
      await this.settingsRepo.save({
        key: audienceSettingKey(campaignId),
        value: audience,
      });
    } catch (error) {
      this.logger.warn(
        `could not store broadcast audience for ${campaignId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async loadAudiences(ids: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!ids.length || !this.settingsRepo) return map;
    try {
      const rows = await this.settingsRepo.find({
        where: ids.map((id) => ({ key: audienceSettingKey(id) })),
      });
      for (const row of rows) {
        map.set(row.key.slice(audienceSettingKey('').length), row.value);
      }
    } catch (error) {
      this.logger.warn(
        `could not read broadcast audiences: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return map;
  }

  /** Direct-send errors that are not queued are kept as failed outbox rows. */
  private async persistDirectFailures(
    campaignId: string,
    errors: Array<{ chat_id: number; message: string }>,
    opts: { text: string; webAppUrl?: string | null },
  ) {
    const rows = errors
      .filter((row) => Number.isFinite(row.chat_id) && row.chat_id > 0)
      .map((row) =>
        this.outboxRepo.create({
          campaignId,
          chatId: String(row.chat_id),
          text: opts.text,
          webAppUrl: opts.webAppUrl?.trim() || null,
          status: 'failed',
          error: String(row.message ?? 'send failed').slice(0, 500),
          attempts: 1,
          claimedAt: null,
          sentAt: null,
        }),
      );
    if (!rows.length) return;
    try {
      await this.outboxRepo.save(rows);
    } catch (error) {
      this.logger.warn(
        `could not persist direct telegram failures for ${campaignId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async deliveryByCampaign(ids: string[]) {
    const map = new Map<
      string,
      {
        queued: number;
        failed: number;
        outbox_rows: number;
        read_count: number;
        href: string | null;
      }
    >();
    for (const id of ids) {
      map.set(id, {
        queued: 0,
        failed: 0,
        outbox_rows: 0,
        read_count: 0,
        href: null,
      });
    }
    if (!ids.length) return map;
    const outbox = await this.dataSource.query<
      Array<{
        campaign_id: string;
        queued: number;
        failed: number;
        total: number;
      }>
    >(
      `SELECT campaign_id, 
        count(*) FILTER (WHERE status IN ('pending', 'claimed'))::int AS queued,
        count(*) FILTER (WHERE status = 'failed')::int AS failed,
        count(*)::int AS total
       FROM telegram_dm_outbox WHERE campaign_id = ANY($1::uuid[])
       GROUP BY campaign_id`,
      [ids],
    );
    for (const row of outbox) {
      const entry = map.get(row.campaign_id);
      if (!entry) continue;
      entry.queued = Number(row.queued) || 0;
      entry.failed = Number(row.failed) || 0;
      entry.outbox_rows = Number(row.total) || 0;
    }
    const reads = await this.dataSource.query<
      Array<{ campaign_id: string; read_count: number; href: string | null }>
    >(
      `SELECT campaign_id,
        count(*) FILTER (WHERE is_read)::int AS read_count,
        min(href) AS href
       FROM user_notifications WHERE campaign_id = ANY($1::uuid[])
       GROUP BY campaign_id`,
      [ids],
    );
    for (const row of reads) {
      const entry = map.get(row.campaign_id);
      if (!entry) continue;
      entry.read_count = Number(row.read_count) || 0;
      entry.href = row.href ?? null;
    }
    return map;
  }

  private async withDelivery<T extends NotificationCampaignRow>(rows: T[]) {
    const ids = rows.map((row) => row.id);
    let delivery: Awaited<
      ReturnType<NotificationsAdminService['deliveryByCampaign']>
    >;
    let audiences: Map<string, string>;
    try {
      [delivery, audiences] = await Promise.all([
        this.deliveryByCampaign(ids),
        this.loadAudiences(ids),
      ]);
    } catch (error) {
      this.logger.warn(
        `could not load campaign delivery: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return rows.map((row) => ({
        ...row,
        ...audienceLabel(row.kind, undefined),
      }));
    }
    return rows.map((row) => {
      const d = delivery.get(row.id) ?? {
        queued: 0,
        failed: 0,
        outbox_rows: 0,
        read_count: 0,
        href: null,
      };
      const delivered = Number(row.telegram_sent_count) || 0;
      const aud = audienceLabel(row.kind, audiences.get(row.id));
      return {
        ...row,
        read_count: d.read_count,
        href: d.href,
        telegram_delivered: delivered,
        telegram_queued: d.queued,
        telegram_failed: d.failed,
        delivery_status: deliveryStatus(
          {
            delivered,
            queued: d.queued,
            failed: d.failed,
            outbox_rows: d.outbox_rows,
          },
          true,
        ),
        ...aud,
      };
    });
  }

  async summary(query: { from?: string; to?: string }) {
    const { from, to } = query;
    if (from && to && from > to) {
      throw new BadRequestException(
        'تاریخ شروع باید پیش از پایان یا برابر آن باشد.',
      );
    }
    const [row] = await this.dataSource.query<
      Array<{
        campaigns: number;
        broadcasts: number;
        episodes: number;
        inbox: number;
        delivered: number;
        queued: number;
        failed: number;
        failed_campaigns: number;
      }>
    >(
      `WITH matches AS (
        SELECT c.id, c.kind, c.recipient_count, c.telegram_sent_count
        FROM notification_campaigns c
        WHERE ($1::date IS NULL OR c.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Tehran'))
          AND ($2::date IS NULL OR c.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran'))
      ), ob AS (
        SELECT o.campaign_id,
          count(*) FILTER (WHERE o.status IN ('pending', 'claimed'))::int AS queued,
          count(*) FILTER (WHERE o.status = 'failed')::int AS failed
        FROM telegram_dm_outbox o
        JOIN matches m ON m.id = o.campaign_id
        GROUP BY o.campaign_id
      )
      SELECT count(*)::int AS campaigns,
        count(*) FILTER (WHERE coalesce(c.kind, 'new_episode') = 'broadcast')::int AS broadcasts,
        count(*) FILTER (WHERE coalesce(c.kind, 'new_episode') = 'new_episode')::int AS episodes,
        coalesce(sum(m.recipient_count), 0)::int AS inbox,
        coalesce(sum(m.telegram_sent_count), 0)::int AS delivered,
        coalesce(sum(ob.queued), 0)::int AS queued,
        coalesce(sum(ob.failed), 0)::int AS failed,
        count(*) FILTER (WHERE ob.failed > 0)::int AS failed_campaigns
      FROM matches m LEFT JOIN ob ON ob.campaign_id = m.id`,
      [from ?? null, to ?? null],
    );
    return {
      from: from ?? null,
      to: to ?? null,
      campaigns: Number(row?.campaigns) || 0,
      broadcasts: Number(row?.broadcasts) || 0,
      episodes: Number(row?.episodes) || 0,
      inbox: Number(row?.inbox) || 0,
      telegram_delivered: Number(row?.delivered) || 0,
      telegram_queued: Number(row?.queued) || 0,
      telegram_failed: Number(row?.failed) || 0,
      failed_campaigns: Number(row?.failed_campaigns) || 0,
    };
  }

  private async loadCampaign(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new NotFoundException('اعلان پیدا نشد.');
    const [row] = await this.dataSource.query<NotificationCampaignRow[]>(
      `SELECT c.id, coalesce(c.kind, 'new_episode') AS kind, c.anime_id,
        a.title AS anime_title, c.episode_number, c.title, c.message,
        c.recipient_count, c.telegram_sent_count, c.created_at
       FROM notification_campaigns c LEFT JOIN anime a ON a.id = c.anime_id
       WHERE c.id = $1::uuid`,
      [id],
    );
    if (!row) throw new NotFoundException('اعلان پیدا نشد.');
    return row;
  }

  private async failedRows(id: string) {
    return this.dataSource.query<
      Array<{
        chat_id: string;
        error: string | null;
        attempts: number;
        created_at: Date | string;
      }>
    >(
      `SELECT chat_id, error, attempts, created_at FROM telegram_dm_outbox
       WHERE campaign_id = $1::uuid AND status = 'failed'
       ORDER BY created_at ASC`,
      [id],
    );
  }

  async campaignDetail(id: string) {
    const row = await this.loadCampaign(id);
    const [enriched] = await this.withDelivery([row]);
    const failures = await this.failedRows(id);
    const groups = new Map<
      string,
      { key: string; label: string; temporary: boolean; count: number }
    >();
    let retryable = 0;
    for (const failure of failures) {
      const reason = classifyDeliveryError(failure.error);
      if (reason.temporary) retryable += 1;
      const existing = groups.get(reason.label);
      if (existing) existing.count += 1;
      else
        groups.set(reason.label, {
          key: reason.key,
          label: reason.label,
          temporary: reason.temporary,
          count: 1,
        });
    }
    const telegramText =
      row.kind === 'new_episode' ? null : `${row.title}\n${row.message}`;
    return {
      ...enriched,
      telegram_text: telegramText,
      failure_reasons: [...groups.values()].sort((a, b) => b.count - a.count),
      retryable_count: retryable,
    };
  }

  async exportFailuresCsv(id: string) {
    await this.loadCampaign(id);
    const failures = await this.failedRows(id);
    const lines = ['chat_id,reason,temporary,error,attempts'];
    for (const failure of failures) {
      const reason = classifyDeliveryError(failure.error);
      lines.push(
        [
          failure.chat_id,
          reason.label,
          reason.temporary ? 'yes' : 'no',
          failure.error ?? '',
          failure.attempts ?? 0,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
    return { csv: '\uFEFF' + lines.join('\n') + '\n', count: failures.length };
  }

  async retryFailed(id: string) {
    await this.loadCampaign(id);
    const failures = await this.dataSource.query<
      Array<{ id: string; error: string | null }>
    >(
      `SELECT id, error FROM telegram_dm_outbox
       WHERE campaign_id = $1::uuid AND status = 'failed'`,
      [id],
    );
    const retryIds = failures
      .filter((row) => classifyDeliveryError(row.error).temporary)
      .map((row) => row.id);
    if (!retryIds.length) {
      throw new BadRequestException('خطای موقتی برای تلاش دوباره وجود ندارد.');
    }
    await this.dataSource.query(
      `UPDATE telegram_dm_outbox
       SET status = 'pending', claimed_at = NULL, error = NULL
       WHERE id = ANY($1::uuid[]) AND status = 'failed'`,
      [retryIds],
    );
    return {
      ok: true,
      retried: retryIds.length,
      skipped: failures.length - retryIds.length,
    };
  }
}
