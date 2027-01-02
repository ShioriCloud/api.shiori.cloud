import { currentScope, seasonState, scopeParams, seasonClaimFilter } from './season-policy';
import { processing } from './processing';
import { subtitleArchive } from './subtitle-archive';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Like, Not, Raw, Repository } from 'typeorm';
import {
  Anime,
  AnimeAutomationConfig,
  AnimeSourceProfile,
  AutomationJob,
  AutomationJobEvent,
  SubtitleSubmission,
} from '../../entities';
import type { AutomationJobState } from '../../entities/automation-job.entity';
import type { AutomationStatus } from '../../entities/anime-automation-config.entity';
import { ChannelDraftsService } from '../bot/channel-drafts.service';
import { canTransition, WORKER_CLAIMABLE_STATES } from './automation.states';

/** Persian-only labels for the live Telegram status card. */
const JOB_STATE_FA: Record<string, string> = {
  SUBTITLE_RECEIVED: 'ساب دریافت شد',
  MATCHED: 'مچ شد',
  ELIGIBLE: 'آماده اجرا',
  WAITING_FOR_RELEASE: 'در انتظار ریلیز',
  SEARCHING: 'جستجوی ریلیز',
  AWAITING_SELECTION: 'نیاز به انتخاب ریلیز',
  DOWNLOAD_QUEUED: 'صف دانلود',
  DOWNLOADING: 'در حال دانلود',
  DOWNLOADED: 'دانلود شد',
  WAITING_FOR_SUBTITLE: 'منتظر ساب',
  ENCODING: 'انکود',
  MUXING: 'مکس ساب',
  VALIDATING: 'اعتبارسنجی',
  READY_FOR_ARCHIVE: 'آماده آرشیو',
  AWAITING_MANUAL_ARCHIVE: 'نیاز به آرشیو دستی',
  ARCHIVING: 'آپلود آرشیو',
  TEST_COMPLETED: 'پیش‌نمایش تست آماده است',
  LINKED: 'لینک شد',
  DRAFT_QUEUED: 'صف پیش‌نویس',
  AWAITING_APPROVAL: 'منتظر تأیید انتشار',
  PUBLISHED: 'منتشر شد',
  NEEDS_REVIEW: 'نیاز به بررسی',
  FAILED: 'ناموفق',
  CANCELLED: 'لغو شده',
};

const STAGE_HINT_FA: Record<string, string> = {
  ELIGIBLE: 'به‌زودی جستجوی ریلیز شروع می‌شود',
  WAITING_FOR_RELEASE: 'جست‌وجوی خودکار ریلیز ادامه دارد',
  SEARCHING: 'در حال پیدا کردن فایل روی Nyaa…',
  AWAITING_SELECTION: 'ریلیز پیدا نشد یا مبهم است — از داشبورد انتخاب کن',
  DOWNLOAD_QUEUED: 'دانلود در صف qBittorrent',
  DOWNLOADING: 'در حال دانلود ویدئو…',
  DOWNLOADED: 'دانلود تمام شد',
  WAITING_FOR_SUBTITLE: 'ویدئو هست؛ منتظر فایل ساب',
  MUXING: 'در حال مکس ساب روی ویدئو…',
  READY_FOR_ARCHIVE: 'خروجی آماده است',
  AWAITING_MANUAL_ARCHIVE:
    'فایل آماده است ولی حجم بالاست — آپلود دستی به کانال آرشیو لازم است',
  ARCHIVING: 'در حال آپلود به آرشیو…',
  AWAITING_APPROVAL:
    'پیش‌نویس آماده است — با دکمهٔ زیر همین پیام تأیید/ارسال کن',
  PUBLISHED: 'انتشار انجام شد',
  NEEDS_REVIEW: 'کار متوقف شده — جزئیات را در داشبورد ببین',
  FAILED: 'خطا رخ داد — Retry یا جزئیات جاب',
};

const TRIGGER_FA: Record<string, string> = {
  subtitle: 'ساب مترجم',
  manual: 'دستی',
  new_episode: 'اپیزود جدید',
};

const STAGE_PCT: Record<string, number> = {
  ELIGIBLE: 8,
  WAITING_FOR_RELEASE: 12,
  SEARCHING: 15,
  AWAITING_SELECTION: 18,
  DOWNLOAD_QUEUED: 25,
  DOWNLOADING: 40,
  DOWNLOADED: 55,
  WAITING_FOR_SUBTITLE: 58,
  MUXING: 70,
  VALIDATING: 75,
  READY_FOR_ARCHIVE: 80,
  AWAITING_MANUAL_ARCHIVE: 82,
  ARCHIVING: 88,
  TEST_COMPLETED: 100,
  LINKED: 92,
  DRAFT_QUEUED: 95,
  AWAITING_APPROVAL: 97,
  PUBLISHED: 100,
  NEEDS_REVIEW: 0,
  FAILED: 0,
  CANCELLED: 0,
};

const CLAIM_TTL_MS = 30 * 60 * 1000;
type WorkerLease = { worker_id?: string; claim_id?: string; test_mode?: boolean };
export type WorkerProgress = WorkerLease & {
  state?: AutomationJobState;
  message?: string;
  progress?: Record<string, unknown>;
  error_message?: string;
  error_code?: string;
  selected_release_name?: string;
  selected_magnet?: string;
  torrent_hash?: string;
  download_path?: string;
  output_path?: string;
  output_file_name?: string;
  archive_file_key?: string;
  download_link?: string;
  release_candidates?: unknown[];
  create_draft?: boolean;
};

function isTest(job: AutomationJob) {
  return job.idempotencyKey?.startsWith('test:') === true;
}

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);
  private lastWorkerSeenAt: string | null = null;
  private lastWorkerId: string | null = null;

  constructor(
    @InjectRepository(Anime) private readonly animeRepo: Repository<Anime>,
    @InjectRepository(AnimeAutomationConfig)
    private readonly configRepo: Repository<AnimeAutomationConfig>,
    @InjectRepository(AnimeSourceProfile)
    private readonly profileRepo: Repository<AnimeSourceProfile>,
    @InjectRepository(AutomationJob)
    private readonly jobRepo: Repository<AutomationJob>,
    @InjectRepository(AutomationJobEvent)
    private readonly eventRepo: Repository<AutomationJobEvent>,
    @InjectRepository(SubtitleSubmission)
    private readonly subRepo: Repository<SubtitleSubmission>,
    private readonly channelDrafts: ChannelDraftsService,
    private readonly config: ConfigService,
  ) {}

  // ── Overview / list ─────────────────────────────────────────────

  async overview() {
    const configs = await this.configRepo.createQueryBuilder('cfg')
      .select('cfg.status', 'status')
      .addSelect('count(*)::int', 'total')
      .addSelect('count(*) FILTER (WHERE ' + seasonClaimFilter('cfg.anime_id') + ')::int', 'approved')
      .setParameters(scopeParams())
      .groupBy('cfg.status')
      .getRawMany<{ status: AutomationStatus; total: number; approved: number }>();
    const byStatus = (s: AutomationStatus) => {
      const row = configs.find(c => c.status === s);
      return (s === 'active' || s === 'manual' ? row?.approved : row?.total) ?? 0;
    };

    const activeStates = WORKER_CLAIMABLE_STATES;
    const running = await this.jobRepo.count({
      where: { state: In(activeStates) },
    });
    const waitingSub = await this.jobRepo.count({
      where: { state: 'WAITING_FOR_SUBTITLE' },
    });
    // Same population as the unfiltered job list. A retry starts a new wait.
    // Ignore progress events and never infer state entry from a job's creation.
    const queues = await this.jobRepo.manager.query<
      { state: string; total: number; oldest: Date | null }[]
    >(`
      SELECT j.state, COUNT(*)::int AS total,
        CASE WHEN COUNT(*) = COUNT(e.created_at) THEN MIN(e.created_at) END AS oldest
      FROM automation_jobs j
      LEFT JOIN LATERAL (
        SELECT created_at, to_state FROM automation_job_events
        WHERE job_id = j.id AND to_state IS NOT NULL AND from_state IS DISTINCT FROM to_state
        ORDER BY created_at DESC, id DESC LIMIT 1
      ) e ON e.to_state = j.state
      WHERE j.state IN ('FAILED', 'NEEDS_REVIEW', 'AWAITING_APPROVAL')
      GROUP BY j.state
    `);
    const failures = queues.find((q) => q.state === 'FAILED');
    const reviews = queues.find((q) => q.state === 'NEEDS_REVIEW');
    const approvals = queues.find((q) => q.state === 'AWAITING_APPROVAL');
    const failed = failures?.total ?? 0;
    const needsReview = reviews?.total ?? 0;
    const awaitingArchive = await this.jobRepo.count({
      where: { state: In(['READY_FOR_ARCHIVE', 'AWAITING_MANUAL_ARCHIVE']) },
    });
    const awaitingSelection = await this.jobRepo.count({
      where: { state: 'AWAITING_SELECTION' },
    });
    // SEARCHING with several Nyaa misses — treated as attention
    const searchingStuck = await this.jobRepo
      .createQueryBuilder('j')
      .where('j.state = :st', { st: 'SEARCHING' })
      .andWhere("COALESCE((j.progress->>'nyaa_misses')::int, 0) >= :n", {
        n: 3,
      })
      .getCount();

    const overdue = await this.jobRepo.count({
      where: {
        state: 'WAITING_FOR_RELEASE',
        progress: Raw(
          (alias) => `(${alias} ->> 'nyaa_wait_started_at')::bigint <= :cutoff`,
          { cutoff: Date.now() - 86400000 },
        ),
      },
    });
    const needsAttention =
      overdue +
      needsReview +
      awaitingArchive +
      awaitingSelection +
      waitingSub +
      failed +
      searchingStuck;

    return {
      total_configured: configs.reduce((n, c) => n + c.total, 0),
      active: byStatus('active'),
      paused: byStatus('paused'),
      manual: byStatus('manual'),
      disabled: byStatus('disabled'),
      running_jobs: running,
      waiting_for_subtitle: waitingSub,
      failed_jobs: failed,
      needs_review: needsReview,
      awaiting_approval: approvals?.total ?? 0,
      oldest_failed_at: failures?.oldest ?? null,
      oldest_review_at: reviews?.oldest ?? null,
      oldest_approval_at: approvals?.oldest ?? null,
      awaiting_archive: awaitingArchive,
      awaiting_selection: awaitingSelection,
      searching_stuck: searchingStuck,
      needs_attention: needsAttention,
      worker_last_seen_at: this.lastWorkerSeenAt,
      worker_id: this.lastWorkerId,
    };
  }

  async seasonBoard() {
    const scope = currentScope();
    const configs = await this.configRepo.find({
      relations: { anime: true },
      select: { animeId: true, status: true, anime: {
        id: true, title: true, titleRomaji: true, slug: true, season: true, year: true, airingStatus: true,
      } },
    });
    const profiles = await this.profileRepo.find({ select: { animeId: true, extra: true } });
    const lookup = new Map(profiles.map(p => [p.animeId, p]));
    return { scope, items: configs.map(c => {
      const a = c.anime;
      return { id: c.animeId, title: a.title || a.titleRomaji || a.slug,
        year: a.year, season: a.season, status: c.status,
        ...seasonState(a, lookup.get(a.id) ?? null, scope) };
    }) };
  }

  async changeSeason(body: { scope: string; action: string; ids: string[]; confirmed?: boolean }) {
    const scope = currentScope();
    if (body?.scope !== scope || !Array.isArray(body.ids) || !body.ids.length ||
        body.ids.length > 200 || new Set(body.ids).size !== body.ids.length ||
        body.ids.some(id => typeof id !== 'string' || !isUUID(id)) ||
        !['archive','restore','approve','carry'].includes(body.action) ||
        body.confirmed !== true || (body.action !== 'archive' && body.ids.length !== 1))
      throw new BadRequestException('درخواست نامعتبر است. فهرست فصل را تازه کنید.');
    return this.serializeIntake(async service => {
      for (const animeId of [...body.ids].sort()) {
        const c = await service.configRepo.findOne({ where: { animeId }, lock: { mode: 'pessimistic_write' } });
        if (!c) throw new BadRequestException('تنظیمات پیدا نشد');
        const a = await service.requireAnime(animeId);
        const existing = await service.profileRepo.findOne({ where: { animeId }, lock: { mode: 'pessimistic_write' } });
        const state = seasonState(a, existing, scope);
        const archive = body.action === 'archive';
        const restore = body.action === 'restore';
        if (archive ? !state.can_archive : restore ? state.stage !== 'archived' :
            !existing || !state.has_profile || state.stage !== (body.action === 'carry' ? 'continuing' : 'profile'))
          throw new BadRequestException('وضعیت فصل یا پروفایل تغییر کرده است. فهرست را تازه کنید.');
        const p = existing ?? await service.ensureProfile(animeId, a);
        const extra = { ...p.extra };
        if (archive || restore) delete extra.automation_scope;
        else extra.automation_scope = scope;
        if (archive) extra.automation_archived = true;
        else delete extra.automation_archived;
        p.extra = extra;
        await service.profileRepo.save(p);
        if (archive && c.status !== 'paused') c.status = 'disabled';
        if (!archive && !restore && c.status === 'disabled') c.status = 'active';
        await service.configRepo.save(c);
      }
      return { changed: body.ids.length, scope };
    });
  }

  private async seasonApproved(animeId: string) {
    const [anime, profile] = await Promise.all([
      this.requireAnime(animeId), this.profileRepo.findOne({ where: { animeId } }),
    ]);
    return seasonState(anime, profile).stage === 'approved';
  }

  private async requireApproved(animeId: string) {
    if (!await this.seasonApproved(animeId))
      throw new BadRequestException('ابتدا عنوان را در مدیریت فصل تأیید کنید.');
  }

  /** Import the schedule as inactive candidates. Never override an admin decision. */
  async syncFromWeeklySchedule() {
    // Keep in sync with anime-catalog SHIORI_WEEKLY_SCHEDULE_FORMATS
    const weeklyFormats = [
      'TV',
      'TV_SHORT',
      'ONA',
      'ONA (CHINESE)',
      'OVA',
      'SPECIAL',
    ];

    const rows = await this.animeRepo
      .createQueryBuilder('a')
      .where('a.airing_status IN (:...statuses)', {
        statuses: ['RELEASING', 'NOT_YET_RELEASED'],
      })
      .andWhere('a.airing_weekday IS NOT NULL')
      .andWhere("TRIM(a.airing_weekday) <> ''")
      .andWhere('UPPER(TRIM(a.format)) IN (:...weeklyFormats)', {
        weeklyFormats,
      })
      .orderBy('a.title', 'ASC')
      .getMany();

    let created = 0;
    const items: {anime_id: string; title: string; action: string}[] = [];
    const scope = currentScope();
    for (const anime of rows) {
      const candidate = seasonState(anime, null, scope);
      if (!['waiting', 'profile', 'continuing'].includes(candidate.stage)) continue;
      const result = await this.configRepo.createQueryBuilder().insert()
        .values({ animeId: anime.id, status: 'disabled', triggerMode: 'subtitle' })
        .orIgnore().returning('id').execute();
      const added = result.raw.length > 0;
      if (added) created++;
      items.push({ anime_id: anime.id, title: anime.title, action: added ? 'created' : 'unchanged' });
    }
    const activated = 0;
    const skipped = items.length - created;
    return {
      ok: true as const,
      schedule_count: items.length,
      created,
      activated,
      skipped_preserved: skipped,
      items,
    };
  }

  async listConfigs(opts: {
    q?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }) {
    const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
    const offset = Math.max(0, opts.offset ?? 0);

    const qb = this.configRepo
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.anime', 'a')
      .orderBy('c.updatedAt', 'DESC')
      .take(limit)
      .skip(offset);

    if (opts.status) {
      qb.andWhere('c.status = :status', { status: opts.status });
      if (opts.status === 'active' || opts.status === 'manual')
        qb.andWhere(seasonClaimFilter('c.anime_id'), scopeParams());
    }
    if (opts.q?.trim()) {
      const q = `%${opts.q.trim()}%`;
      qb.andWhere(
        '(a.title ILIKE :q OR a.title_romaji ILIKE :q OR a.slug ILIKE :q)',
        { q },
      );
    }

    const [rows, total] = await qb.getManyAndCount();
    const profiles = rows.length ? await this.profileRepo.find({
      where: { animeId: In(rows.map(c => c.animeId)) }, select: { animeId: true, extra: true },
    }) : [];
    const lookup = new Map(profiles.map(p => [p.animeId, p]));
    const scope = currentScope();
    return {
      total,
      items: rows.map(c => ({ ...this.toConfigDto(c, c.anime),
        season_stage: seasonState(c.anime, lookup.get(c.animeId) ?? null, scope).stage })),
    };
  }

  async getAnimeBundle(animeId: string) {
    const anime = await this.requireAnime(animeId);
    const config =
      (await this.configRepo.findOne({ where: { animeId } })) ??
      (await this.ensureConfig(animeId));
    const profile =
      (await this.profileRepo.findOne({ where: { animeId } })) ??
      this.profileDefaults(anime);
    return {
      anime: {
        id: anime.id,
        slug: anime.slug,
        title: anime.title ?? anime.titleRomaji,
        poster_url: anime.coverImage ?? anime.featuredImage ?? null,
      },
      config: { ...this.toConfigDto(config, anime), season_stage: seasonState(anime, profile).stage },
      source_profile: this.toProfileDto(profile),
      hints: await this.buildAutomationHints(animeId),
    };
  }

  /**
   * Lightweight hints for the simplified anime settings UI:
   * last successful release → suggest encoder chain for next episodes.
   */
  private async buildAutomationHints(animeId: string) {
    const last = await this.jobRepo.findOne({
      where: {
        idempotencyKey: Not(Like('test:%')),
        animeId,
        state: In([
          'PUBLISHED',
          'AWAITING_APPROVAL',
          'LINKED',
          'READY_FOR_ARCHIVE',
          'AWAITING_MANUAL_ARCHIVE',
          'DOWNLOADED',
          'MUXING',
          'DOWNLOADING',
        ]),
      },
      order: { updatedAt: 'DESC' },
    });

    const releaseName = String(last?.selectedReleaseName ?? '').trim() || null;
    const groupMatch = releaseName?.match(/^\[([^\]]+)\]/);
    const lastGroup = groupMatch?.[1]?.trim() || null;
    const suggested = lastGroup
      ? [...new Set([lastGroup, 'ASW', 'Judas'].filter(Boolean))]
      : ['ASW', 'Judas'];

    return {
      last_episode:
        last?.episodeNumber != null ? Number(last.episodeNumber) : null,
      last_release_group: lastGroup,
      last_release_name: releaseName,
      suggested_groups: suggested,
    };
  }

  async upsertConfig(animeId: string, body: Record<string, unknown>) {
    await this.requireAnime(animeId);
    const config = await this.ensureConfig(animeId);

    if (body.status != null) {
      const s = String(body.status);
      if (!['disabled', 'active', 'paused', 'manual'].includes(s)) {
        throw new BadRequestException('invalid status');
      }
      if ((s === 'active' || s === 'manual') && config.status !== s)
        await this.requireApproved(animeId);
      config.status = s as AutomationStatus;
    }
    if (body.trigger_mode != null || body.triggerMode != null) {
      config.triggerMode = String(
        body.trigger_mode ?? body.triggerMode,
      ) as AnimeAutomationConfig['triggerMode'];
    }
    if (
      body.new_episode_trigger_enabled != null ||
      body.newEpisodeTriggerEnabled != null
    ) {
      config.newEpisodeTriggerEnabled = Boolean(
        body.new_episode_trigger_enabled ?? body.newEpisodeTriggerEnabled,
      );
    }
    if (body.start_episode !== undefined || body.startEpisode !== undefined) {
      const v = body.start_episode ?? body.startEpisode;
      config.startEpisode = v == null || v === '' ? null : Number(v);
    }
    if (body.end_episode !== undefined || body.endEpisode !== undefined) {
      const v = body.end_episode ?? body.endEpisode;
      config.endEpisode = v == null || v === '' ? null : Number(v);
    }
    if (
      body.excluded_episodes !== undefined ||
      body.excludedEpisodes !== undefined
    ) {
      config.excludedEpisodes = this.asNumberArray(
        body.excluded_episodes ?? body.excludedEpisodes,
      );
    }
    if (
      body.enabled_seasons !== undefined ||
      body.enabledSeasons !== undefined
    ) {
      config.enabledSeasons = this.asNumberArray(
        body.enabled_seasons ?? body.enabledSeasons,
      );
    }
    if (body.processing_method != null || body.processingMethod != null) {
      config.processingMethod = String(
        body.processing_method ?? body.processingMethod,
      );
    }

    config.updatedAt = new Date();
    const saved = await this.configRepo.save(config);
    return this.toConfigDto(saved);
  }

  async upsertSourceProfile(animeId: string, body: Record<string, unknown>) {
    const anime = await this.requireAnime(animeId);
    const profile = await this.ensureProfile(animeId, anime);
    const stage = seasonState(anime, profile).stage;
    if (!['approved', 'continuing', 'profile'].includes(stage))
      throw new BadRequestException('تنظیم پروفایل پس از شروع پخش و بررسی فصل ممکن است.');

    const str = (a: string, b: string) =>
      body[a] !== undefined ? body[a] : body[b];

    if (str('canonical_title', 'canonicalTitle') !== undefined) {
      profile.canonicalTitle =
        str('canonical_title', 'canonicalTitle') == null
          ? null
          : String(str('canonical_title', 'canonicalTitle'));
    }
    if (str('alt_titles', 'altTitles') !== undefined) {
      profile.altTitles = this.asStringArray(str('alt_titles', 'altTitles'));
    }
    if (str('streaming_platform', 'streamingPlatform') !== undefined) {
      const v = str('streaming_platform', 'streamingPlatform');
      profile.streamingPlatform = v == null ? null : String(v);
    }
    if (str('preferred_groups', 'preferredGroups') !== undefined) {
      profile.preferredGroups = this.asStringArray(
        str('preferred_groups', 'preferredGroups'),
      );
    }
    if (str('fallback_groups', 'fallbackGroups') !== undefined) {
      profile.fallbackGroups = this.asStringArray(
        str('fallback_groups', 'fallbackGroups'),
      );
    }
    if (str('preferred_resolution', 'preferredResolution') != null) {
      profile.preferredResolution = String(
        str('preferred_resolution', 'preferredResolution'),
      );
    }
    if (str('preferred_codec', 'preferredCodec') != null) {
      profile.preferredCodec = String(str('preferred_codec', 'preferredCodec'));
    }
    if (str('selection_mode', 'selectionMode') != null) {
      profile.selectionMode = String(str('selection_mode', 'selectionMode'));
    }
    if (str('custom_encoding_enabled', 'customEncodingEnabled') !== undefined) {
      profile.customEncodingEnabled = Boolean(
        str('custom_encoding_enabled', 'customEncodingEnabled'),
      );
    }
    if (str('handbrake_preset', 'handbrakePreset') !== undefined) {
      const v = str('handbrake_preset', 'handbrakePreset');
      profile.handbrakePreset = v == null ? null : String(v);
    }
    if (str('subtitle_default', 'subtitleDefault') !== undefined) {
      profile.subtitleDefault = Boolean(
        str('subtitle_default', 'subtitleDefault'),
      );
    }
    if (str('subtitle_forced', 'subtitleForced') !== undefined) {
      profile.subtitleForced = Boolean(
        str('subtitle_forced', 'subtitleForced'),
      );
    }
    if (str('search_patterns', 'searchPatterns') !== undefined) {
      profile.searchPatterns = this.asStringArray(
        str('search_patterns', 'searchPatterns'),
      );
    }
    if (str('excluded_keywords', 'excludedKeywords') !== undefined) {
      profile.excludedKeywords = this.asStringArray(
        str('excluded_keywords', 'excludedKeywords'),
      );
    }
    if (str('allowed_providers', 'allowedProviders') !== undefined) {
      profile.allowedProviders = this.asStringArray(
        str('allowed_providers', 'allowedProviders'),
      );
    }

    // Nyaa numbering: subtitle-local ep + offset = torrent ep (Bleach P4 #9 → 49)
    const extra = {
      ...((profile.extra && typeof profile.extra === 'object'
        ? profile.extra
        : {}) as Record<string, unknown>),
    };
    if (str('episode_search_offset', 'episodeSearchOffset') !== undefined) {
      const v = Number(str('episode_search_offset', 'episodeSearchOffset'));
      if (Number.isFinite(v) && v !== 0) extra.episode_search_offset = v;
      else delete extra.episode_search_offset;
    }
    if (str('search_season', 'searchSeason') !== undefined) {
      const v = Number(str('search_season', 'searchSeason'));
      if (Number.isFinite(v) && v > 0) extra.search_season = v;
      else delete extra.search_season;
    }
    // Translator-channel subtitle title (match incoming .ass / zip names)
    if (str('subtitle_title', 'subtitleTitle') !== undefined) {
      const raw = str('subtitle_title', 'subtitleTitle');
      const cleaned =
        raw == null
          ? ''
          : String(raw)
              .trim()
              .replace(/[\\/:*?"<>|]/g, '');
      if (cleaned) extra.subtitle_title = cleaned;
      else delete extra.subtitle_title;
    }
    // Archive/out filename title segment (not used for Nyaa search)
    if (str('output_title', 'outputTitle') !== undefined) {
      const raw = str('output_title', 'outputTitle');
      const cleaned =
        raw == null
          ? ''
          : String(raw)
              .trim()
              .replace(/[\\/:*?"<>|]/g, '');
      if (cleaned) extra.output_title = cleaned;
      else delete extra.output_title;
    }
    if (body.extra && typeof body.extra === 'object') {
      for (const [key, value] of Object.entries(body.extra)) {
        if (!key.startsWith('automation_') && key !== '__proto__') extra[key] = value;
      }
    }
    if ('processing' in extra) {
      try {
        const plan = processing(extra.processing);
        if (plan.mode === 'hybrid' && [...(profile.preferredGroups ?? []), ...(profile.fallbackGroups ?? []), 'ASW', 'Judas'].some(g => g.toLowerCase() === plan.group.toLowerCase()))
          throw new Error('گروه انکد باید از گروه‌های مستقیم جدا باشد.');
        extra.processing = plan;
        profile.customEncodingEnabled = plan.mode !== 'direct';
        profile.handbrakePreset = plan.preset?.PresetList[0].PresetName ?? null;
      } catch (error) {
        throw new BadRequestException((error as Error).message);
      }
    }
    delete extra.automation_draft;
    extra.automation_configured = currentScope();
    // New object so TypeORM always persists jsonb changes
    profile.extra = { ...extra };

    // Keep subtitle_title inside alt_titles too so intake matching works even
    // if a caller only checks alt_titles (and as a safety net for older code).
    const subTitle = String(extra.subtitle_title ?? '').trim();
    if (subTitle) {
      const alts = Array.isArray(profile.altTitles)
        ? [...profile.altTitles]
        : [];
      const norm = (s: string) => this.normalizeMatchTitle(s);
      if (!alts.some((a) => norm(String(a)) === norm(subTitle))) {
        profile.altTitles = [subTitle, ...alts];
      }
    }

    profile.updatedAt = new Date();
    const saved = await this.profileRepo.save(profile);
    return this.toProfileDto(saved);
  }

  // ── Jobs ────────────────────────────────────────────────────────

  async listJobs(opts: {
    state?: string;
    search?: string;
    mode?: string;
    scope?: string;
    animeId?: string;
    limit?: number;
    offset?: number;
  }) {
    const limit = Math.min(100, Math.max(1, opts.limit ?? 40));
    const offset = Math.max(0, opts.offset ?? 0);
    if (
      opts.mode &&
      opts.mode !== 'all' &&
      !['live', 'test'].includes(opts.mode)
    ) {
      throw new BadRequestException('Invalid job mode');
    }
    if (
      opts.scope &&
      opts.scope !== 'all' &&
      !['active', 'attention'].includes(opts.scope)
    ) {
      throw new BadRequestException('Invalid job scope');
    }
    const search = opts.search
      ?.trim()
      .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 15));
    const cutoff = Date.now() - 86400000;
    const activeStates = [
      'ELIGIBLE',
      'WAITING_FOR_RELEASE',
      'SEARCHING',
      'DOWNLOAD_QUEUED',
      'DOWNLOADING',
      'DOWNLOADED',
      'WAITING_FOR_SUBTITLE',
      'ENCODING',
      'MUXING',
      'VALIDATING',
      'READY_FOR_ARCHIVE',
      'ARCHIVING',
      'LINKED',
      'DRAFT_QUEUED',
    ];
    const attentionExpr = `CASE
        WHEN jsonb_typeof(j.progress->'publication') = 'object' THEN
          j.progress #>> '{publication,phase}' = 'ready' OR j.progress #>> '{publication,notification}' = 'failed'
        WHEN j.state = 'WAITING_FOR_RELEASE' AND j.progress->>'nyaa_wait_started_at' ~ '^[0-9]+$'
          THEN (j.progress->>'nyaa_wait_started_at')::numeric <= :cutoff
        WHEN j.state = 'SEARCHING' AND j.progress->>'nyaa_misses' ~ '^[0-9]+$'
          THEN (j.progress->>'nyaa_misses')::numeric >= 3
        ELSE j.state IN ('AWAITING_SELECTION','NEEDS_REVIEW','AWAITING_MANUAL_ARCHIVE','FAILED','WAITING_FOR_SUBTITLE')
      END`;

    const applyBase = (
      builder: ReturnType<Repository<AutomationJob>['createQueryBuilder']>,
    ) => {
      if (opts.mode && opts.mode !== 'all') {
        builder.andWhere("(j.idempotency_key LIKE 'test:%') = :test", {
          test: opts.mode === 'test',
        });
      }
      if (search) {
        const fields = [
          'a.title',
          'j.id::text',
          'trim_scale(j.episode_number)::text',
          'j.selected_release_name',
        ];
        builder.andWhere(
          '(' +
            fields
              .map(
                (field) =>
                  `strpos(lower(translate(${field}, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')), lower(:search)) > 0`,
              )
              .join(' OR ') +
            ')',
          { search },
        );
      }
      if (opts.animeId) {
        builder.andWhere('j.anime_id = :animeId', { animeId: opts.animeId });
      }
      return builder;
    };

    const qb = applyBase(
      this.jobRepo
        .createQueryBuilder('j')
        .leftJoinAndSelect('j.anime', 'a')
        .orderBy('j.updatedAt', 'DESC')
        .addOrderBy('j.id', 'DESC')
        .take(limit)
        .skip(offset),
    );
    if (opts.state) qb.andWhere('j.state = :state', { state: opts.state });
    // Mirror jobProgress.ts before pagination, including publication overrides.
    if (opts.scope && opts.scope !== 'all') {
      const states =
        opts.scope === 'active'
          ? ['AWAITING_APPROVAL', ...activeStates]
          : ['AWAITING_APPROVAL'];
      qb.andWhere(`(j.state IN (:...states) OR ${attentionExpr})`, {
        states,
        cutoff,
      });
    }

    const countsQb = applyBase(
      this.jobRepo.createQueryBuilder('j').leftJoin('j.anime', 'a'),
    )
      .select('COUNT(*)', 'all')
      .addSelect(
        `COUNT(*) FILTER (WHERE j.state IN (:...activeWithApproval) OR ${attentionExpr})`,
        'active',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE j.state = 'AWAITING_APPROVAL' OR ${attentionExpr})`,
        'attention',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE j.state = 'AWAITING_APPROVAL')`,
        'awaiting_approval',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE j.state IN (:...activeOnly))`,
        'running',
      )
      .addSelect(`COUNT(*) FILTER (WHERE j.state = 'FAILED')`, 'failed')
      .addSelect(`COUNT(*) FILTER (WHERE j.state = 'PUBLISHED')`, 'published')
      .setParameters({
        activeWithApproval: ['AWAITING_APPROVAL', ...activeStates],
        activeOnly: activeStates,
        cutoff,
      });

    const [[rows, total], rawCounts] = await Promise.all([
      qb.getManyAndCount(),
      countsQb.getRawOne<Record<string, string | number>>(),
    ]);

    const num = (k: string) => Number(rawCounts?.[k] ?? 0) || 0;
    return {
      total,
      items: rows.map((j) => this.toJobDto(j, j.anime)),
      counts: {
        all: num('all'),
        active: num('active'),
        attention: num('attention'),
        awaiting_approval: num('awaiting_approval'),
        running: num('running'),
        failed: num('failed'),
        published: num('published'),
      },
    };
  }

  async getJob(id: string) {
    const job = await this.jobRepo.findOne({
      where: { id },
      relations: { anime: true },
    });
    if (!job) throw new NotFoundException('Job not found');
    const events = await this.eventRepo.find({
      where: { jobId: id },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 100,
    });
    // Progress updates can generate more than 100 events in the same state.
    const transition =
      events.find((e) => e.toState != null && e.fromState !== e.toState) ??
      (events.length === 100
        ? await this.eventRepo.findOne({
            where: {
              jobId: id,
              toState: Raw(
                (alias) =>
                  `${alias} IS NOT NULL AND ${alias} IS DISTINCT FROM "from_state"`,
              ),
            },
            order: { createdAt: 'DESC', id: 'DESC' },
          })
        : null);
    const profile = await this.profileRepo.findOne({
      where: { animeId: job.animeId },
    });
    return {
      job: this.toJobDto(job, job.anime),
      state_changed_at:
        transition?.toState === job.state
          ? (transition.createdAt?.toISOString() ?? null)
          : null,
      events: events.reverse().map((e) => ({
        id: e.id,
        from_state: e.fromState,
        to_state: e.toState,
        message: e.message,
        meta: e.meta,
        created_at: e.createdAt?.toISOString?.() ?? null,
      })),
      source_profile: profile ? this.toProfileDto(profile) : null,
    };
  }

  async transitionJob(
    id: string,
    toState: AutomationJobState,
    opts: {
      message?: string;
      meta?: Record<string, unknown>;
      patch?: Partial<AutomationJob>;
      /** Skip admin Telegram notify (e.g. intake already messaged admins). */
      skipAdminNotify?: boolean;
      deferLinkedEvent?: boolean;
    } = {},
  ) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.progress?.publication)
      throw new BadRequestException('Use review actions');
    if (
      toState === 'TEST_COMPLETED' &&
      (!isTest(job) || !opts.patch?.progress?.test_preview)
    ) {
      throw new BadRequestException('Test preview required');
    }
    if (
      isTest(job) &&
      (['DRAFT_QUEUED', 'AWAITING_APPROVAL', 'PUBLISHED'].includes(toState) ||
        opts.patch?.draftId)
    ) {
      throw new BadRequestException('Test jobs cannot publish');
    }
    if (!canTransition(job.state, toState)) {
      throw new BadRequestException(
        `Invalid transition ${job.state} → ${toState}`,
      );
    }
    if (
      ['DRAFT_QUEUED', 'AWAITING_APPROVAL'].includes(toState) &&
      !(toState === 'DRAFT_QUEUED' && opts.patch?.progress?.publication) &&
      !(opts.patch?.draftId === undefined ? job.draftId : opts.patch.draftId)
    ) {
      throw new BadRequestException('Channel draft required for approval');
    }
    const from = job.state;
    if (toState === 'WAITING_FOR_RELEASE') {
      const next = opts.patch?.progress?.nyaa_next_at;
      const start = opts.patch?.progress?.nyaa_wait_started_at;
      if (
        !Number.isSafeInteger(next) ||
        !Number.isSafeInteger(start) ||
        Number(start) <= 0 ||
        Number(next) <= Number(start) ||
        Number(next) > Date.now() + 3700000
      ) {
        throw new BadRequestException('Invalid release schedule');
      }
      job.claimedAt = null;
      job.claimedBy = null;
    }
    if (!WORKER_CLAIMABLE_STATES.includes(toState) || toState === 'WAITING_FOR_RELEASE') {
      job.claimId = null;
    }
    job.state = toState;
    if (opts.patch) Object.assign(job, opts.patch);
    job.updatedAt = new Date();
    // Persist the receipt before the event and rendering. Concurrent reports
    // must not overwrite a receipt or a preview that already won the race.
    let saved: AutomationJob;
    if (toState === 'LINKED') {
      if (from === 'LINKED') throw new BadRequestException('Archive receipt already stored');
      const write = await this.jobRepo.update(
        { id, state: from },
        // TypeORM's deep update type cannot represent opaque JSON columns.
        { ...opts.patch, state: toState, claimId: null, updatedAt: job.updatedAt } as Parameters<Repository<AutomationJob>['update']>[1],
      );
      if (!write.affected) throw new BadRequestException('Archive state changed');
      // The caller records the event after the receipt transaction commits.
      if (opts.deferLinkedEvent) return this.toJobDto(job);
      saved = job;
    } else {
      saved = await this.jobRepo.save(job);
    }
    await this.eventRepo.save(
      this.eventRepo.create({
        jobId: job.id,
        fromState: from,
        toState,
        message: opts.message ?? `state → ${toState}`,
        meta: opts.meta ?? {},
      }),
    );
    const skipLive =
      toState === 'LINKED' ||
      Boolean(job.progress?.publication) ||
      opts.skipAdminNotify ||
      (from === 'WAITING_FOR_RELEASE' && toState === 'SEARCHING') ||
      from === toState ||
      (toState === 'CANCELLED' &&
        String(opts.message ?? '').includes('superseded'));

    let finalJob = saved;
    if (!skipLive) {
      try {
        finalJob = await this.queueLiveStatus(saved, {
          message: opts.message,
          fromState: from,
        });
      } catch (err) {
        this.logger.warn(
          `live status queue failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return this.toJobDto(finalJob);
  }

  async cancelJob(id: string) {
    return this.transitionJob(id, 'CANCELLED', {
      message: 'cancelled by admin',
    });
  }

  /** Hard-remove job (+ cascaded events) so it leaves the dash list. */
  async deleteJob(id: string) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.progress?.publication)
      throw new BadRequestException('Keep publication history');
    await this.jobRepo.remove(job);
    return { ok: true as const, id };
  }

  async retryJob(id: string) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if(job.progress?.publication)throw new BadRequestException('Use review actions');
    if (job.state === 'LINKED') return this.finishLinked(isTest(job), id);
    if (job.errorCode === 'archive_receipt_invalid') {
      throw new BadRequestException('Verify archive receipt before retrying');
    }
    // Recover older jobs left awaiting approval without a usable draft.
    if (job.state === 'AWAITING_APPROVAL' && !job.draftId && job.downloadLink) {
      await this.transitionJob(id, 'NEEDS_REVIEW', {
        message: 'missing channel draft',
        patch: { errorCode: 'draft_failed' },
      });
      return this.queueLinkedDraft(job, job.downloadLink);
    }
    if (
      job.state === 'NEEDS_REVIEW' &&
      job.errorCode === 'draft_failed' &&
      job.downloadLink
    ) {
      return this.queueLinkedDraft(job, job.downloadLink);
    }
    if (
      ![
        'FAILED',
        'NEEDS_REVIEW',
        'CANCELLED',
        'AWAITING_SELECTION',
        'AWAITING_MANUAL_ARCHIVE',
        'WAITING_FOR_SUBTITLE',
        'WAITING_FOR_RELEASE',
        'SEARCHING',
        'ELIGIBLE',
      ].includes(job.state)
    ) {
      throw new BadRequestException('Job is not retryable from current state');
    }
    const eligible = await this.checkEligibility(job.animeId, Number(job.episodeNumber));
    if (!eligible.ok) throw new BadRequestException(eligible.reason);
    job.attemptCount += 1;
    job.errorMessage = null;
    job.errorCode = null;
    job.claimedAt = null;
    job.claimedBy = null;
    job.claimId = null;

    if (job.state === 'WAITING_FOR_SUBTITLE' && job.downloadPath) {
      await this.jobRepo.save(job);
      return this.transitionJob(id, 'MUXING', {
        message: 'retry subtitle lookup',
      });
    }
    if (job.state === 'AWAITING_MANUAL_ARCHIVE' && job.outputPath) {
      await this.jobRepo.save(job);
      return this.transitionJob(id, 'ARCHIVING', {
        message: 'retry archive upload',
      });
    }
    const hadMagnet = Boolean(job.selectedMagnet?.trim());
    const forceResearch =
      job.state === 'AWAITING_SELECTION' ||
      job.state === 'WAITING_FOR_RELEASE' ||
      job.state === 'SEARCHING' ||
      job.state === 'ELIGIBLE' ||
      !hadMagnet;

    // Re-search when stuck on Nyaa / selection, or never had a magnet.
    // Keep magnet after qB / mux failures so Retry skips flaky Nyaa.
    if (forceResearch) {
      job.releaseCandidates = [];
      job.selectedMagnet = null;
      job.selectedReleaseName = null;
      job.torrentHash = null;
      // Clear worker Nyaa cooldown so next claim searches immediately
      job.progress = {
        ...(job.progress ?? {}),
        nyaa_last_attempt_at: 0,
        nyaa_next_at: 0,
        nyaa_misses:
          job.state === 'WAITING_FOR_RELEASE' ? job.progress?.nyaa_misses : 0,
      };
    } else {
      job.releaseCandidates = [];
    }

    await this.jobRepo.save(job);

    if (hadMagnet && !forceResearch) {
      return this.transitionJob(id, 'DOWNLOAD_QUEUED', {
        message: `retry #${job.attemptCount} — resume with existing magnet`,
      });
    }

    return this.transitionJob(id, 'ELIGIBLE', {
      message: `retry #${job.attemptCount}`,
    });
  }

  async selectRelease(
    id: string,
    body: { release_name?: string; magnet?: string; torrent_hash?: string },
  ) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (
      ![
        'AWAITING_SELECTION',
        'NEEDS_REVIEW',
        'SEARCHING',
        'WAITING_FOR_RELEASE',
        'ELIGIBLE',
      ].includes(job.state)
    ) {
      throw new BadRequestException('Job not awaiting release selection');
    }
    return this.transitionJob(id, 'DOWNLOAD_QUEUED', {
      message: 'release selected',
      patch: {
        selectedReleaseName: body.release_name ?? job.selectedReleaseName,
        selectedMagnet: body.magnet ?? job.selectedMagnet,
        torrentHash: body.torrent_hash ?? job.torrentHash,
      },
    });
  }

  async createManualJob(body: {
    anime_id?: string;
    animeId?: string;
    episode_number?: number;
    episodeNumber?: number;
  }) {
    const animeId = String(body.anime_id ?? body.animeId ?? '').trim();
    const episodeNumber = Number(body.episode_number ?? body.episodeNumber);
    if (!animeId) throw new BadRequestException('anime_id required');
    if (!Number.isFinite(episodeNumber) || episodeNumber <= 0) {
      throw new BadRequestException('episode_number required');
    }
    await this.requireAnime(animeId);
    const eligible = await this.checkEligibility(animeId, episodeNumber);
    if (!eligible.ok) throw new BadRequestException(eligible.reason);
    await this.ensureProfile(animeId);

    const key = `manual:${animeId}:${episodeNumber}`;
    const existing = await this.jobRepo.findOne({
      where: { idempotencyKey: key },
    });
    if (
      existing &&
      !['PUBLISHED', 'CANCELLED', 'FAILED'].includes(existing.state)
    ) {
      return this.toJobDto(existing);
    }

    const job = await this.jobRepo.save(
      this.jobRepo.create({
        idempotencyKey: existing ? `${key}:${Date.now()}` : key,
        animeId,
        episodeNumber,
        state: 'ELIGIBLE',
        triggerSource: 'manual',
      }),
    );
    await this.eventRepo.save(
      this.eventRepo.create({
        jobId: job.id,
        fromState: null,
        toState: 'ELIGIBLE',
        message: 'manual job created',
        meta: {},
      }),
    );
    await this.touchConfigJob(animeId, episodeNumber);
    return this.toJobDto(job);
  }

  // ── Subtitle intake (bot) ───────────────────────────────────────

  private scoped(manager: import('typeorm').EntityManager) {
    return new AutomationService(
      manager.getRepository(Anime),
      manager.getRepository(AnimeAutomationConfig),
      manager.getRepository(AnimeSourceProfile),
      manager.getRepository(AutomationJob),
      manager.getRepository(AutomationJobEvent),
      manager.getRepository(SubtitleSubmission),
      this.channelDrafts,
      this.config,
    );
  }

  // ASS and ZIP can arrive as concurrent updates from separate bot instances.
  // Keep the lookup and all writes on one transaction-scoped connection.
  async serializeIntake<T>(
    run: (service: AutomationService) => Promise<T>,
  ): Promise<T> {
    return this.subRepo.manager.transaction(async (manager) => {
      await manager.query(
        "SELECT pg_advisory_xact_lock(hashtext('shiori.subtitle.intake'))",
      );
      return run(this.scoped(manager));
    });
  }

  async ingestSubtitleSubmission(
    body: {
      telegram_chat_id?: string;
      telegramChatId?: string;
      telegram_message_id?: string | number;
      telegramMessageId?: string | number;
      telegram_file_id?: string;
      telegramFileId?: string;
      original_file_name?: string;
      originalFileName?: string;
      filename_title?: string;
      filenameTitle?: string;
      episode_number?: number;
      episodeNumber?: number;
      content_hash?: string;
      contentHash?: string;
      stored_path?: string;
      storedPath?: string;
      extracted_meta?: Record<string, unknown>;
      extractedMeta?: Record<string, unknown>;
      anime_id?: string;
      animeId?: string;
    },
    testMode = false,
  ) {
    const chatId = String(
      body.telegram_chat_id ?? body.telegramChatId ?? '',
    ).trim();
    const messageId = String(
      body.telegram_message_id ?? body.telegramMessageId ?? '',
    ).trim();
    const fileName = String(
      body.original_file_name ?? body.originalFileName ?? '',
    ).trim();
    if (!chatId || !messageId || !fileName) {
      throw new BadRequestException(
        'telegram_chat_id, telegram_message_id, original_file_name required',
      );
    }

    const existing = await this.subRepo.findOne({
      where: { telegramChatId: chatId, telegramMessageId: messageId },
    });
    if (existing) {
      if (testMode || existing.extractedMeta?.test_mode === true) {
        // A crash after commit can lose the response. Acknowledge only the
        // original queued test delivery, never a new test or a mode change.
        const intakeId = (body.extracted_meta ?? body.extractedMeta)?.intake_id;
        if (testMode && existing.extractedMeta?.test_mode === true &&
            typeof intakeId === 'string' && isUUID(intakeId) &&
            existing.extractedMeta.intake_id === intakeId &&
            existing.telegramFileId === (body.telegram_file_id ?? body.telegramFileId) &&
            existing.originalFileName === fileName) {
          return { ok: true as const, duplicate: true as const,
            submission: this.toSubmissionDto(existing), job: null };
        }
        throw new BadRequestException('Duplicate test submission. Use a new Telegram post.');
      }
      if (existing.status === 'archived') {
        return {
          ok: true as const,
          duplicate: true as const,
          submission: this.toSubmissionDto(existing),
          job: null,
          reason: 'archived',
        };
      }
      // Delivery is not a retry command. Only follow the original association,
      // never a different job that happens to share the same episode.
      const pairedId = existing.matchNote?.match(/^paired:([^;]+)/)?.[1];
      const job = await this.jobRepo.findOne({
        where: {
          idempotencyKey: Not(Like('test:%')),
          ...(pairedId && isUUID(pairedId) && existing.animeId && existing.episodeNumber
            ? { id: pairedId, animeId: existing.animeId, episodeNumber: existing.episodeNumber }
            : { subtitleSubmissionId: existing.id }),
        },
        order: { createdAt: 'DESC' },
      });
      return {
        ok: true as const,
        duplicate: true as const,
        submission: this.toSubmissionDto(existing),
        job: job ? this.toJobDto(job) : null,
        ...(!existing.animeId || !existing.episodeNumber
          ? { needs_review: true as const, reason: 'anime_or_episode_unresolved' }
          : {}),
      };
    }

    let animeId = String(body.anime_id ?? body.animeId ?? '').trim() || null;
    const filenameTitle = String(
      body.filename_title ?? body.filenameTitle ?? '',
    ).trim();
    const sourceEpisode = Number(body.episode_number ?? body.episodeNumber);
    let episodeNumber = sourceEpisode;
    let matchNote: string | null = null;

    if (!animeId && filenameTitle) {
      const resolved = await this.resolveAnimeByTitle(
        filenameTitle,
        sourceEpisode,
      );
      if (resolved.anime) {
        animeId = resolved.anime.id;
        if ('localEpisode' in resolved && resolved.localEpisode != null) {
          episodeNumber = resolved.localEpisode;
        }
        matchNote = resolved.note;
      } else {
        matchNote = resolved.note;
      }
    }

    const submission = await this.subRepo.save(
      this.subRepo.create({
        animeId,
        episodeNumber: Number.isFinite(episodeNumber) ? episodeNumber : null,
        filenameTitle: filenameTitle || null,
        originalFileName: fileName,
        telegramFileId:
          String(body.telegram_file_id ?? body.telegramFileId ?? '').trim() ||
          null,
        telegramMessageId: messageId,
        telegramChatId: chatId,
        contentHash:
          String(body.content_hash ?? body.contentHash ?? '').trim() || null,
        storedPath:
          String(body.stored_path ?? body.storedPath ?? '').trim() || null,
        extractedMeta: {
          ...(body.extracted_meta ?? body.extractedMeta ?? {}),
          test_mode: testMode,
          source_episode: Number.isFinite(sourceEpisode) ? sourceEpisode : null,
        },
        status:
          animeId && Number.isFinite(episodeNumber) ? 'matched' : 'ambiguous',
        matchNote,
        revision: 1,
      }),
    );

    if (!animeId || !Number.isFinite(episodeNumber) || episodeNumber <= 0) {
      return {
        ok: true as const,
        duplicate: false as const,
        submission: this.toSubmissionDto(submission),
        job: null,
        needs_review: true as const,
        reason: 'anime_or_episode_unresolved',
      };
    }

    return this.processMatchedSubmission(submission);
  }

  archiveSubmissions(body: unknown, actor: string) {
    return subtitleArchive(this.subRepo, body, actor);
  }

  /** List subtitle submissions for admin inbox (ambiguous / ineligible / …). */
  async listSubtitleSubmissions(opts: {
    status?: string;
    limit?: number;
    offset?: number;
  }) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const offset = Math.max(opts.offset ?? 0, 0);
    const qb = this.subRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.anime', 'a')
      .orderBy('s.createdAt', 'DESC')
      .take(limit)
      .skip(offset);
    if (opts.status === 'inbox') {
      qb.andWhere("s.status IN ('ambiguous', 'ineligible')");
    } else if (opts.status && opts.status !== 'all') {
      qb.andWhere('s.status = :st', { st: opts.status });
    }
    const inbox =
      opts.status === 'inbox'
        ? await qb
            .clone()
            .select('COUNT(*)::int', 'total')
            .addSelect('MIN(s.createdAt)', 'oldest')
            .orderBy()
            .take(undefined)
            .skip(undefined)
            .getRawOne<{ total: number; oldest: Date | null }>()
        : undefined;
    const [rows, total] = inbox
      ? [await qb.getMany(), inbox.total]
      : await qb.getManyAndCount();
    return {
      total,
      ...(inbox && { oldest_at: inbox.oldest }),
      items: rows.map((s) => ({
        ...this.toSubmissionDto(s),
        anime_title: s.anime?.title ?? null,
        anime_slug: s.anime?.slug ?? null,
      })),
    };
  }

  async resolveSubtitleSubmission(
    id: string,
    body: {
      activate?: boolean;
      remember_alias?: boolean;
      anime_id?: string;
      animeId?: string;
      episode_number?: number;
      episodeNumber?: number;
    },
  ) {
    const submission = await this.subRepo.findOne({ where: { id } });
    if (!submission) throw new NotFoundException('Submission not found');

    const animeId = String(body.anime_id ?? body.animeId ?? '').trim();
    const episodeNumber = Number(body.episode_number ?? body.episodeNumber);
    if (!animeId) throw new BadRequestException('anime_id required');
    if (!Number.isFinite(episodeNumber) || episodeNumber <= 0) {
      throw new BadRequestException('episode_number required');
    }
    await this.requireAnime(animeId);

    if (
      submission.status !== 'ambiguous' &&
      submission.status !== 'ineligible'
    ) {
      throw new BadRequestException(
        'This submission has already been processed',
      );
    }
    if (body.activate === true) {
      if (
        submission.animeId !== animeId ||
        submission.status !== 'ineligible' ||
        submission.matchNote !== 'automation_disabled'
      ) {
        throw new BadRequestException(
          'Refresh the subtitle inbox before activation',
        );
      }
      const config = await this.configRepo.findOne({
        where: { animeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!config || config.status !== 'disabled')
        throw new BadRequestException('Automation status changed');
      await this.requireApproved(animeId);
      config.status = 'active';
      await this.configRepo.save(config);
      await this.ensureProfile(animeId);
    }
    if (body.remember_alias === true) {
      const alias = submission.filenameTitle?.trim();
      const source = Number(
        submission.extractedMeta?.source_episode ?? submission.episodeNumber,
      );
      if (
        !alias ||
        source !== episodeNumber ||
        submission.extractedMeta?.test_mode === true
      ) {
        throw new BadRequestException(
          'Only same-number production titles can be remembered',
        );
      }
      const match = await this.resolveAnimeByTitle(alias, source);
      if (
        (match.anime && match.anime.id !== animeId) ||
        match.note.startsWith('ambiguous')
      ) {
        throw new BadRequestException(
          'Conflicting title. Resolve without saving the alias.',
        );
      }
      const profile = await this.ensureProfile(animeId);
      if (Number(profile.extra?.episode_search_offset)) {
        throw new BadRequestException(
          'Set split-season aliases in the source profile',
        );
      }
      if (
        !profile.altTitles.some(
          (t) =>
            this.normalizeMatchTitle(t) === this.normalizeMatchTitle(alias),
        )
      ) {
        profile.altTitles = [...profile.altTitles, alias];
        await this.profileRepo.save(profile);
      }
    }
    submission.animeId = animeId;
    submission.episodeNumber = episodeNumber;
    submission.status = 'matched';
    submission.matchNote = 'resolved_by_admin';
    submission.revision = (submission.revision ?? 1) + 1;
    await this.subRepo.save(submission);

    const result = await this.processMatchedSubmission(submission);
    if (result.job && submission.filenameTitle)
      await this.attachPendingPair(submission, result.job.id);
    return result;
  }

  // Replay only the current delivery; never sweep an entire historical inbox.
  private async attachPendingPair(sub: SubtitleSubmission, jobId: string) {
    const other = sub.originalFileName.replace(/\.(ass|zip)$/i, (_, ext) =>
      ext.toLowerCase() === 'ass' ? '.zip' : '.ass',
    );
    if (other === sub.originalFileName) return;
    const pending = await this.subRepo
      .createQueryBuilder('s')
      .where("s.status = 'ambiguous' AND s.anime_id IS NULL")
      .andWhere('s.telegram_chat_id = :chat', { chat: sub.telegramChatId })
      .andWhere('LOWER(s.original_file_name) = LOWER(:other)', { other })
      .setLock('pessimistic_write')
      .getMany();
    for (const pair of pending) {
      if (
        (pair.extractedMeta?.test_mode === true) !==
        (sub.extractedMeta?.test_mode === true)
      )
        continue;
      pair.animeId = sub.animeId;
      pair.episodeNumber = sub.episodeNumber;
      pair.status = 'matched';
      pair.matchNote = 'paired:' + jobId;
      pair.revision++;
      await this.subRepo.save(pair);
    }
  }

  async rematchPendingTest(id: string) {
    const sub = await this.subRepo.findOneByOrFail({ id });
    if (
      sub.status !== 'ambiguous' ||
      sub.extractedMeta?.test_mode !== true ||
      !sub.filenameTitle
    ) {
      throw new BadRequestException('Expected an unresolved test submission');
    }
    const source = Number(
      sub.extractedMeta.source_episode ?? sub.episodeNumber,
    );
    const match = await this.resolveAnimeByTitle(sub.filenameTitle, source);
    if (!match.anime) throw new BadRequestException(match.note);
    return this.resolveSubtitleSubmission(id, {
      anime_id: match.anime.id,
      episode_number: match.localEpisode ?? source,
    });
  }

  async rejectSubtitleSubmission(id: string) {
    const submission = await this.subRepo.findOne({ where: { id } });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.status === 'archived')
      throw new BadRequestException('Restore archived submission first');
    submission.status = 'rejected';
    submission.matchNote = submission.matchNote
      ? `${submission.matchNote};rejected_by_admin`
      : 'rejected_by_admin';
    await this.subRepo.save(submission);
    return { ok: true as const, submission: this.toSubmissionDto(submission) };
  }

  // Telegram file_id can rotate. Keep a single pending test per filename,
  // including old submissions without file_unique_id. Preserve real revisions.
  private async findPairedJob(sub: SubtitleSubmission) {
    if (!/\.(ass|zip)$/i.test(sub.originalFileName)) return null;
    const unique = sub.extractedMeta?.file_unique_id;
    const other = sub.originalFileName.replace(/\.(ass|zip)$/i, (_, ext) =>
      ext.toLowerCase() === 'ass' ? '.zip' : '.ass',
    );
    return this.jobRepo
      .createQueryBuilder('j')
      .innerJoin(SubtitleSubmission, 's', 's.id = j.subtitle_submission_id')
      .where('j.anime_id = :anime AND j.episode_number = :ep', {
        anime: sub.animeId,
        ep: sub.episodeNumber,
      })
      .andWhere('s.telegram_chat_id = :chat', { chat: sub.telegramChatId })
      .andWhere("(j.idempotency_key LIKE 'test:%') = :test", { test: sub.extractedMeta?.test_mode === true })
      // A new message can carry the same production file. A matching name
      // or sibling extension alone must never block a corrected revision.
      .andWhere(
        `((j.state NOT IN ('CANCELLED', 'FAILED') AND (
            s.id = :id OR LOWER(s.original_file_name) = LOWER(:other)
            OR (:test AND j.state = 'ELIGIBLE' AND LOWER(s.original_file_name) = LOWER(:sameName))
          ))
          OR (LOWER(s.original_file_name) = LOWER(:sameName) AND (
            s.telegram_file_id = :fileId
            OR s.extracted_meta->>'file_unique_id' = :uniqueId
          ) AND (NOT :test OR j.state NOT IN ('CANCELLED', 'FAILED'))))`,
        {
          id: sub.id,
          other,
          fileId: sub.telegramFileId || null,
          uniqueId: typeof unique === 'string' ? unique.trim() || null : null,
          sameName: sub.originalFileName,
        },
      )
      .orderBy('j.createdAt', 'DESC')
      .getOne();
  }

  private async processMatchedSubmission(submission: SubtitleSubmission) {
    const animeId = String(submission.animeId ?? '').trim();
    const episodeNumber = Number(submission.episodeNumber);
    if (!animeId || !Number.isFinite(episodeNumber) || episodeNumber <= 0) {
      return {
        ok: true as const,
        duplicate: false as const,
        submission: this.toSubmissionDto(submission),
        job: null,
        needs_review: true as const,
        reason: 'anime_or_episode_unresolved',
      };
    }

    const sibling = await this.findPairedJob(submission);
    if (sibling) {
      submission.status = 'matched';
      submission.matchNote = 'paired:' + sibling.id;
      await this.subRepo.save(submission);
      return {
        ok: true as const,
        duplicate: true as const,
        reattached: true as const,
        submission: this.toSubmissionDto(submission),
        job: this.toJobDto(sibling),
      };
    }
    const eligibility = await this.checkEligibility(animeId, episodeNumber);
    if (!eligibility.ok) {
      submission.status = 'ineligible';
      submission.matchNote = eligibility.reason;
      await this.subRepo.save(submission);
      return {
        ok: true as const,
        duplicate: false as const,
        submission: this.toSubmissionDto(submission),
        job: null,
        ineligible: true as const,
        reason: eligibility.reason,
      };
    }

    const anime = await this.requireAnime(animeId);

    if (submission.extractedMeta?.test_mode === true) {
      // Never reuse, cancel or inherit a production job for the same episode.
      const idempotencyKey = 'test:' + submission.id;
      let job = await this.jobRepo.findOne({ where: { idempotencyKey } });
      if (!job) {
        job = await this.jobRepo.save(
          this.jobRepo.create({
            idempotencyKey,
            animeId,
            episodeNumber,
            triggerSource: 'subtitle',
            state: eligibility.mode === 'manual' ? 'NEEDS_REVIEW' : 'ELIGIBLE',
            subtitleSubmissionId: submission.id,
            progress: {},
          }),
        );
        await this.eventRepo.save(
          this.eventRepo.create({
            jobId: job.id,
            fromState: null,
            toState: job.state,
            message: 'Test subtitle received',
          }),
        );
      }
      return {
        ok: true as const,
        duplicate: false as const,
        submission: this.toSubmissionDto(submission),
        job: this.toJobDto(job, anime),
      };
    }
    if (eligibility.mode === 'manual') {
      const created = await this.createJobFromSubtitle(
        animeId,
        episodeNumber,
        submission.id,
        'NEEDS_REVIEW',
        'manual_mode_awaits_admin',
      );
      const job = await this.queueLiveStatus(created.job, {
        message: 'حالت دستی — منتظر اقدام ادمین',
      });
      return {
        ok: true as const,
        duplicate: false as const,
        submission: this.toSubmissionDto(submission),
        job: this.toJobDto(job, anime),
        awaits_admin: true as const,
        reattached: created.reattached,
      };
    }

    const created = await this.createJobFromSubtitle(
      animeId,
      episodeNumber,
      submission.id,
      'ELIGIBLE',
      'subtitle triggered',
    );
    const job = await this.queueLiveStatus(created.job, {
      message: created.reattached
        ? 'ساب به جاب موجود وصل شد'
        : 'ساب دریافت شد — جاب شروع شد',
    });
    return {
      ok: true as const,
      duplicate: false as const,
      submission: this.toSubmissionDto(submission),
      job: this.toJobDto(job, anime),
      reattached: created.reattached,
    };
  }

  /** Dash: queue channel publish via tel-bot poller (API cannot reach Telegram). */
  async requestPublish(jobId: string) {
    const job = await this.jobRepo.findOne({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Job not found');
    if (isTest(job)) throw new BadRequestException('Test jobs cannot publish');
    if (job.state !== 'AWAITING_APPROVAL') {
      throw new BadRequestException(
        `Job must be AWAITING_APPROVAL (got ${job.state})`,
      );
    }
    if (!job.draftId) {
      throw new BadRequestException('Job has no draft_id — cannot publish');
    }
    const progress = { ...(job.progress ?? {}) };
    delete progress.publish_claimed_at;
    progress.publish_requested_at = new Date().toISOString();
    job.progress = progress;
    job.updatedAt = new Date();
    await this.jobRepo.save(job);
    await this.eventRepo.save(
      this.eventRepo.create({
        jobId: job.id,
        fromState: job.state,
        toState: job.state,
        message: 'publish requested from dash — awaiting tel-bot',
        meta: { draft_id: job.draftId },
      }),
    );
    return this.toJobDto(job);
  }

  /** Tel-bot: claim jobs whose dash publish was requested. */
  async claimPendingPublish(limitRaw?: number) {
    const limit = Math.min(Math.max(Number(limitRaw) || 5, 1), 20);
    const rows = await this.jobRepo
      .createQueryBuilder('j')
      .leftJoinAndSelect('j.anime', 'a')
      .where('j.state = :st', { st: 'AWAITING_APPROVAL' })
      .andWhere("j.idempotency_key NOT LIKE 'test:%'")
      .andWhere('j.draft_id IS NOT NULL')
      .andWhere("NULLIF(j.progress->>'publish_requested_at', '') IS NOT NULL")
      .andWhere("NULLIF(j.progress->>'publish_claimed_at', '') IS NULL")
      .orderBy('j.updatedAt', 'ASC')
      .take(limit)
      .getMany();

    const items: Array<{
      job_id: string;
      draft_id: string;
      anime_title: string | null;
      episode_number: number;
    }> = [];

    for (const job of rows) {
      job.progress = {
        ...(job.progress ?? {}),
        publish_claimed_at: new Date().toISOString(),
      };
      await this.jobRepo.save(job);
      items.push({
        job_id: job.id,
        draft_id: String(job.draftId),
        anime_title: job.anime?.title ?? null,
        episode_number: Number(job.episodeNumber),
      });
    }
    return { items };
  }

  /** Called after channel draft mark-published — close automation job. */
  async markPublishedByDraftId(draftId: string) {
    const job = await this.jobRepo.findOne({
      where: { draftId, state: 'AWAITING_APPROVAL' as AutomationJobState },
    });
    if (!job) return null;
    return this.transitionJob(job.id, 'PUBLISHED', {
      message: 'published via channel draft',
      patch: {
        progress: {
          ...(job.progress ?? {}),
          publish_completed_at: new Date().toISOString(),
        },
      },
    });
  }

  async bulkRetryJobs(opts: {
    test_mode?: boolean;
    jobs?: { id: string; updated_at: string }[];
  }) {
    const jobs = opts?.jobs;
    if (
      typeof opts?.test_mode !== 'boolean' ||
      !Array.isArray(jobs) ||
      !jobs.length ||
      jobs.length > 20 ||
      jobs.some(
        (j) =>
          typeof j?.id !== 'string' ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(j.id) ||
          typeof j.updated_at !== 'string' ||
          !Number.isFinite(Date.parse(j.updated_at)),
      ) ||
      new Set(jobs.map((j) => j.id.toLowerCase())).size !== jobs.length
    ) {
      throw new BadRequestException(
        'محیط و یک تا بیست جاب مشخص را انتخاب کنید.',
      );
    }
    const results: Array<{ id: string; ok: boolean; error?: string }> = [];
    for (const { id, updated_at } of jobs) {
      try {
        const outcome = await this.jobRepo.manager.transaction(
          async (manager) => {
            const row = await manager.findOne(AutomationJob, {
              where: { id },
              lock: { mode: 'pessimistic_write' },
            });
            if (
              !row ||
              isTest(row) !== opts.test_mode ||
              row.state !== 'NEEDS_REVIEW' ||
              row.updatedAt.toISOString() !== updated_at ||
              row.progress?.publication
            ) {
              throw new BadRequestException(
                'وضعیت یا محیط تغییر کرده است. دوباره بررسی کنید.',
              );
            }
            return this.scoped(manager).retryJob(id);
          },
        );
        results.push(
          outcome.state === 'NEEDS_REVIEW'
            ? {
                id,
                ok: false,
                error: 'هنوز به بررسی نیاز دارد. جزئیات جاب را ببینید.',
              }
            : { id, ok: true },
        );
      } catch (error) {
        results.push({
          id,
          ok: false,
          error:
            error instanceof BadRequestException
              ? error.message
              : 'تلاش ناموفق بود. جزئیات جاب را بررسی کنید.',
        });
      }
    }
    return {
      ok: true,
      attempted: results.length,
      succeeded: results.filter((r) => r.ok).length,
      results,
    };
  }

  /** Escalate jobs stuck mid-pipeline with no updates. */
  async escalateStaleJobs(opts?: {
    olderThanMinutes?: number;
    limit?: number;
  }) {
    const minutes = Math.max(Number(opts?.olderThanMinutes) || 180, 30);
    const limit = Math.min(Math.max(Number(opts?.limit) || 40, 1), 100);
    const staleStates: AutomationJobState[] = [
      'DOWNLOADING',
      'MUXING',
      'ARCHIVING',
      'ENCODING',
      'VALIDATING',
      'SEARCHING',
    ];
    const rows = await this.jobRepo
      .createQueryBuilder('j')
      .where('j.state IN (:...states)', { states: staleStates })
      .andWhere(`j.updated_at < now() - make_interval(mins => :m)`, {
        m: minutes,
      })
      .orderBy('j.updatedAt', 'ASC')
      .take(limit)
      .getMany();

    let escalated = 0;
    for (const job of rows) {
      await this.transitionJob(job.id, 'NEEDS_REVIEW', {
        message: `pipeline stale — no update for ${minutes}+ minutes`,
        patch: {
          errorCode: 'pipeline_stale',
          errorMessage: `stale in ${job.state}`,
          claimedAt: null,
          claimedBy: null,
        },
      });
      escalated += 1;
    }
    return { ok: true as const, checked: rows.length, escalated, minutes };
  }

  private async createJobFromSubtitle(
    animeId: string,
    episodeNumber: number,
    submissionId: string,
    state: AutomationJobState,
    message: string,
  ): Promise<{ job: AutomationJob; reattached: boolean }> {
    const key = `sub:${animeId}:${episodeNumber}:${submissionId}`;
    let job = await this.jobRepo.findOne({ where: { idempotencyKey: key } });
    if (job) return { job, reattached: false };

    // Re-attach subtitle to a job already waiting mid-pipeline (don't spawn a twin)
    if (state === 'ELIGIBLE') {
      const attachable = await this.jobRepo.find({
        where: {
          idempotencyKey: Not(Like('test:%')),
          animeId,
          episodeNumber,
          state: In(['WAITING_FOR_SUBTITLE', 'DOWNLOADED']),
        },
        order: { updatedAt: 'DESC' },
        take: 1,
      });
      if (attachable.length) {
        const target = attachable[0];
        const from = target.state;
        target.subtitleSubmissionId = submissionId;
        target.claimedAt = null;
        target.claimedBy = null;
        target.claimId = null;
        target.errorMessage = null;
        target.errorCode = null;
        // Keep WAITING_FOR_SUBTITLE so worker reclaims and retries mux with new file_id
        if (target.state === 'DOWNLOADED') {
          target.state = 'WAITING_FOR_SUBTITLE';
        }
        target.updatedAt = new Date();
        job = await this.jobRepo.save(target);
        await this.eventRepo.save(
          this.eventRepo.create({
            jobId: job.id,
            fromState: from,
            toState: job.state,
            message: 'subtitle reattached — resume mux',
            meta: { submission_id: submissionId },
          }),
        );
        await this.touchConfigJob(animeId, episodeNumber);
        return { job, reattached: true };
      }
    }

    // supersede older open jobs for same ep (full restart when new subtitle arrives)
    const open = await this.jobRepo.find({
      where: {
        idempotencyKey: Not(Like('test:%')),
        animeId,
        episodeNumber,
        state: In([
          'ELIGIBLE',
          'SEARCHING',
          'WAITING_FOR_RELEASE',
          'AWAITING_SELECTION',
          'DOWNLOAD_QUEUED',
          'DOWNLOADING',
          'DOWNLOADED',
          'WAITING_FOR_SUBTITLE',
          'ENCODING',
          'MUXING',
          'VALIDATING',
          'READY_FOR_ARCHIVE',
          'AWAITING_MANUAL_ARCHIVE',
          'ARCHIVING',
          'LINKED',
          'DRAFT_QUEUED',
          'AWAITING_APPROVAL',
          'NEEDS_REVIEW',
          'FAILED',
        ]),
      },
    });
    const inheritedMessages: Record<string, number> = {};
    for (const j of open) {
      if (j.progress?.publication) return { job: j, reattached: true };
      const live = (j.progress?.tg_live ?? {}) as Record<string, unknown>;
      const msgs = live.messages;
      if (msgs && typeof msgs === 'object') {
        for (const [chatId, msgId] of Object.entries(
          msgs as Record<string, number>,
        )) {
          const n = Number(msgId);
          if (chatId && Number.isFinite(n) && n > 0)
            inheritedMessages[chatId] = n;
        }
      }
      j.state = 'CANCELLED';
      j.errorMessage = 'superseded by newer subtitle submission';
      await this.jobRepo.save(j);
    }

    job = await this.jobRepo.save(
      this.jobRepo.create({
        idempotencyKey: key,
        animeId,
        episodeNumber,
        state,
        triggerSource: 'subtitle',
        subtitleSubmissionId: submissionId,
        progress:
          Object.keys(inheritedMessages).length > 0
            ? {
                tg_live: {
                  html: '',
                  rev: 0,
                  delivered_rev: 0,
                  messages: inheritedMessages,
                },
              }
            : {},
      }),
    );
    await this.eventRepo.save(
      this.eventRepo.create({
        jobId: job.id,
        fromState: null,
        toState: state,
        message,
        meta: { submission_id: submissionId },
      }),
    );
    await this.touchConfigJob(animeId, episodeNumber);
    return { job, reattached: false };
  }

  async checkEligibility(animeId: string, episodeNumber: number) {
    const config = await this.ensureConfig(animeId);
    if (!await this.seasonApproved(animeId))
      return { ok: false as const, reason: 'season_pending' };
    if (config.status === 'disabled') {
      return { ok: false as const, reason: 'automation_disabled' };
    }
    if (config.status === 'paused') {
      return { ok: false as const, reason: 'automation_paused' };
    }
    if (
      config.startEpisode != null &&
      episodeNumber < Number(config.startEpisode)
    ) {
      return { ok: false as const, reason: 'before_start_episode' };
    }
    if (
      config.endEpisode != null &&
      episodeNumber > Number(config.endEpisode)
    ) {
      return { ok: false as const, reason: 'after_end_episode' };
    }
    const excluded = (config.excludedEpisodes ?? []).map(Number);
    if (excluded.includes(Number(episodeNumber))) {
      return { ok: false as const, reason: 'episode_excluded' };
    }
    return {
      ok: true as const,
      mode: config.status as 'active' | 'manual',
    };
  }

  // ── Worker claim / progress ─────────────────────────────────────

  async claimJobs(
    workerId: string,
    limitRaw?: number,
    testMode = false,
    target?: { id: string; animeId: string; episodeNumber: number },
  ) {
    if (target !== undefined) {
      const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
      if (
        testMode !== true ||
        typeof workerId !== 'string' ||
        !workerId.trim() ||
        workerId.length > 120 ||
        typeof target?.id !== 'string' ||
        !uuid.test(target.id) ||
        typeof target.animeId !== 'string' ||
        !uuid.test(target.animeId) ||
        !Number.isSafeInteger(target.episodeNumber) ||
        target.episodeNumber < 1
      )
        throw new BadRequestException('Invalid single test claim');
    }
    const limit = target ? 1 : Math.min(10, Math.max(1, Number(limitRaw) || 3));
    const worker = String(workerId || '').trim();
    if (!worker || worker.length > 120) throw new BadRequestException('Invalid worker ID');
    if (!testMode) {
      this.lastWorkerSeenAt = new Date().toISOString();
      this.lastWorkerId = worker;
    }
    const started = new Date();
    const staleBefore = new Date(started.getTime() - CLAIM_TTL_MS);

    // Repair one interrupted receipt per poll, even when the runnable queue
    // is empty. Never return LINKED to the worker or re-enter the upload path.
    try {
      if (!target) await this.finishLinked(testMode);
    } catch (error) {
      this.logger.warn(`LINKED recovery deferred: ${error instanceof Error ? error.name : 'error'}`);
    }

    // Apply the schedule before LIMIT so sleeping jobs cannot starve the queue.
    const idempotencyKey = testMode ? Like('test:%') : Not(Like('test:%'));
    // Keep affinity for local files. Even the same worker must finish its
    // previous step before acquiring a new generation of the lease.
    const claimedAt = Raw(
      alias => `(${alias} IS NULL OR "claimed_by" IS NULL OR ${alias} < :staleBefore
        OR ("claimed_by" = :worker AND "claim_id" IS NULL AND ${alias} < :started))`,
      { staleBefore, worker, started },
    );
    const animeId = Raw(column => seasonClaimFilter(column) +
      (target ? ' AND ' + column + ' = :targetAnime' : ''), {
        ...scopeParams(), targetAnime: target?.animeId,
      });
    const claimed = await this.jobRepo.manager.transaction(async manager => {
      const repo = manager.getRepository(this.jobRepo.target);
      const jobs = await repo.find({
        where: [
          { ...target, animeId, state: In(WORKER_CLAIMABLE_STATES.filter(s => s !== 'WAITING_FOR_RELEASE')), idempotencyKey, claimedAt },
          {
            ...target, animeId, state: 'WAITING_FOR_RELEASE', idempotencyKey, claimedAt,
            progress: Raw(alias => `COALESCE((${alias} ->> 'nyaa_next_at')::bigint, 0) <= :due`, { due: started.getTime() }),
          },
        ],
        order: { updatedAt: 'ASC', id: 'ASC' },
        take: limit,
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
        // PostgreSQL cannot lock the nullable side of a LEFT JOIN.
        relationLoadStrategy: 'query',
        relations: { anime: true },
      });
      if (!jobs.length) return jobs;
      const now = new Date();
      for (const job of jobs) {
        const lease = { claimedBy: worker, claimedAt: now, updatedAt: now, claimId: randomUUID() };
        await repo.update({ id: job.id }, lease);
        Object.assign(job, lease);
      }
      return jobs;
    });

    const profiles = new Map<string, AnimeSourceProfile>();
    const submissions = new Map<string, SubtitleSubmission>();
    for (const j of claimed) {
      j.anime = await this.requireAnime(j.animeId);
      if (!profiles.has(j.animeId)) {
        const p = await this.profileRepo.findOne({
          where: { animeId: j.animeId },
        });
        if (p) profiles.set(j.animeId, p);
      }
      if (j.subtitleSubmissionId && !submissions.has(j.subtitleSubmissionId)) {
        const s = await this.subRepo.findOne({
          where: { id: j.subtitleSubmissionId },
        });
        if (s) submissions.set(j.subtitleSubmissionId, s);
      }
    }

    return {
      items: claimed.map((j) => {
        const sub = j.subtitleSubmissionId
          ? submissions.get(j.subtitleSubmissionId)
          : null;
        return {
          ...this.toJobDto(j, j.anime),
          claim_id: j.claimId,
          source_profile: profiles.get(j.animeId)
            ? this.toProfileDto(profiles.get(j.animeId)!)
            : null,
          subtitle: sub
            ? {
                id: sub.id,
                telegram_file_id: sub.telegramFileId,
                original_file_name: sub.originalFileName,
                telegram_chat_id: sub.telegramChatId,
                telegram_message_id: sub.telegramMessageId,
                stored_path: sub.storedPath,
              }
            : null,
        };
      }),
    };
  }

  private async lockedLease(id: string, body: WorkerLease) {
    const job = await this.jobRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!job) throw new NotFoundException('Job not found');
    if (isTest(job) !== (body.test_mode === true)) throw new BadRequestException('Worker mode mismatch');
    if (!job.claimId || job.claimId !== body.claim_id || !job.claimedBy || job.claimedBy !== body.worker_id ||
        !job.claimedAt || job.claimedAt.getTime() + CLAIM_TTL_MS <= Date.now() ||
        !WORKER_CLAIMABLE_STATES.includes(job.state) || job.progress?.publication) {
      throw new ConflictException('Worker lease lost');
    }
    return job;
  }

  // Resume only the receipt already committed by a valid lease. A recovery
  // request must never supply a new link, select a job or change ownership.
  async recoverLinked(id: string, body: WorkerProgress) {
    if (body.state !== 'LINKED' || typeof body.test_mode !== 'boolean' ||
        !body.archive_file_key || !body.download_link)
      throw new BadRequestException('Stored receipt required');
    const job = await this.finishLinked(body.test_mode, id, body);
    return { ok: true, job };
  }

  async heartbeat(id: string, body: WorkerLease & { release?: boolean }) {
    return this.jobRepo.manager.transaction(async manager => {
      const service = this.scoped(manager);
      const job = await service.lockedLease(id, body);
      job.claimedAt = new Date();
      if (body.release === true) job.claimId = null;
      await service.jobRepo.save(job);
      return { ok: true, released: body.release === true };
    });
  }

  async workerProgress(id: string, body: WorkerProgress) {
    const { result, from } = await this.jobRepo.manager.transaction(async manager => {
      const service = this.scoped(manager);
      const job = await service.lockedLease(id, body);
      const from = job.state;
      return { result: await service.applyProgress(job, body), from };
    });
    if (body.state !== 'LINKED') {
      return {
        ...result,
        lease_active: WORKER_CLAIMABLE_STATES.includes(result.job.state) &&
          result.job.state !== 'WAITING_FOR_RELEASE',
      };
    }
    await this.eventRepo.save(this.eventRepo.create({
      jobId: id, fromState: from, toState: 'LINKED', message: body.message ?? 'state → LINKED', meta: {},
    }));
    return { ok: true as const, lease_active: false, job: await this.finishLinked(body.test_mode === true, id) };
  }

  private async applyProgress(
    job: AutomationJob,
    body: WorkerProgress,
  ) {
    const id = job.id;
    if (body.progress && 'publication' in Object(body.progress))
      throw new BadRequestException('Publication is server managed');
    if (body.state === 'TEST_COMPLETED') {
      throw new BadRequestException('Test completion is server managed');
    }
    if (isTest(job) && body.state === 'LINKED' && !body.download_link?.trim()) {
      throw new BadRequestException('Test preview requires an archive link');
    }
    const patch: Partial<AutomationJob> = {};
    if (body.progress) {
      if (
        typeof body.progress !== 'object' ||
        Array.isArray(body.progress) ||
        'test_poster' in body.progress ||
        'test_preview' in body.progress
      ) {
        throw new BadRequestException('Test preview is server managed');
      }
      const prevLive = job.progress?.tg_live;
      patch.progress = { ...(job.progress ?? {}), ...body.progress };
      // Worker patches must not wipe the live Telegram card bookkeeping.
      if (
        prevLive &&
        !(body.progress as { tg_live?: unknown }).tg_live &&
        patch.progress
      ) {
        (patch.progress as Record<string, unknown>).tg_live = prevLive;
      }
    }
    if (body.selected_release_name != null)
      patch.selectedReleaseName = body.selected_release_name;
    if (body.selected_magnet != null)
      patch.selectedMagnet = body.selected_magnet;
    if (body.torrent_hash != null) patch.torrentHash = body.torrent_hash;
    if (body.download_path != null) patch.downloadPath = body.download_path;
    if (body.output_path != null) patch.outputPath = body.output_path;
    if (body.output_file_name != null)
      patch.outputFileName = body.output_file_name;
    if (body.archive_file_key != null)
      patch.archiveFileKey = body.archive_file_key;
    if (body.download_link != null) patch.downloadLink = body.download_link;
    if (body.release_candidates)
      patch.releaseCandidates = body.release_candidates;
    if (body.error_message != null) patch.errorMessage = body.error_message;
    if (body.error_code != null) patch.errorCode = body.error_code;

    let result;
    if (body.state) {
      result = await this.transitionJob(id, body.state, {
        deferLinkedEvent: true,
        message: body.message,
        patch,
      });
    } else {
      Object.assign(job, patch);
      job.updatedAt = new Date();
      result = this.toJobDto(await this.jobRepo.save(job));
      if (body.message) {
        await this.eventRepo.save(
          this.eventRepo.create({
            jobId: id,
            fromState: job.state,
            toState: job.state,
            message: body.message,
            meta: body.progress ?? {},
          }),
        );
      }
    }

    return { ok: true as const, job: result };
  }

  private async finishLinked(testMode: boolean, id: string, receipt?: WorkerProgress): Promise<ReturnType<AutomationService['toJobDto']>>;
  private async finishLinked(testMode: boolean): Promise<ReturnType<AutomationService['toJobDto']> | null>;
  private async finishLinked(testMode: boolean, id?: string, receipt?: WorkerProgress) {
    return this.jobRepo.manager.transaction(async manager => {
      const repo = manager.getRepository(this.jobRepo.target);
      const job = await repo.findOne({
        where: {
          ...(id ? { id } : {}),
          state: 'LINKED',
          idempotencyKey: testMode ? Like('test:%') : Not(Like('test:%')),
          draftId: IsNull(),
          progress: Raw(alias => `(${alias} ->> 'publication') IS NULL`),
        },
        order: { updatedAt: 'ASC', id: 'ASC' },
        lock: { mode: 'pessimistic_write', ...(id ? {} : { onLocked: 'skip_locked' as const }) },
      });
      if (!job) {
        if (!id) return null;
        const latest = await repo.findOneBy({ id });
        if (latest && (!receipt || (latest.archiveFileKey === receipt.archive_file_key &&
            latest.downloadLink === receipt.download_link)) && isTest(latest) === testMode &&
            (latest.state === 'TEST_COMPLETED' || latest.progress?.publication)) {
          return this.toJobDto(latest);
        }
        throw new BadRequestException('Archive state changed');
      }
      if (receipt && (job.archiveFileKey !== receipt.archive_file_key ||
          job.downloadLink !== receipt.download_link))
        throw new ConflictException('Archive receipt mismatch');
      const service = this.scoped(manager);
      const link = job.downloadLink?.trim();
      if (!link || (!testMode && (!job.archiveFileKey || !link.endsWith('get_' + job.archiveFileKey)))) {
        return service.transitionJob(job.id, 'NEEDS_REVIEW', {
          message: 'Archive receipt missing or inconsistent',
          patch: { errorCode: 'archive_receipt_invalid', errorMessage: 'Verify archive link and key' },
        });
      }
      // Refresh the existing status card under the same lock. Saving it from
      // the original worker request could overwrite a concurrently built preview.
      if (!testMode) await service.queueLiveStatus(job, {});
      return service.queueLinkedDraft(job, link);
    });
  }

  private async queueLinkedDraft(job: AutomationJob, link: string) {
    return this.jobRepo.manager.transaction(async (manager) => {
      const service = this.scoped(manager);
      const current = await service.jobRepo.findOne({
        where: { id: job.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) throw new NotFoundException('Job not found');
      if (current.progress?.publication || current.state === 'TEST_COMPLETED')
        return service.toJobDto(current);
      if (
        current.downloadLink !== link ||
        !(
          current.state === 'LINKED' ||
          (current.state === 'NEEDS_REVIEW' &&
            current.errorCode === 'draft_failed')
        )
      )
        throw new BadRequestException('Linked job changed');
      return service.renderLinkedDraft(current, link);
    });
  }

  private async renderLinkedDraft(job: AutomationJob, link: string) {
    const id = job.id;
    try {
      if (isTest(job)) {
        const rendered = await this.channelDrafts.createFromEpisode(
          job.animeId,
          Number(job.episodeNumber),
          { testLink: link },
        );
        if (!rendered.preview)
          throw new Error(rendered.reason || 'missing_preview');
        const latest = await this.jobRepo.findOne({ where: { id } });
        if (!latest || !isTest(latest)) throw new Error('missing_test_job');
        return this.transitionJob(id, 'TEST_COMPLETED', {
          message: 'Test preview ready (admin dashboard only)',
          patch: {
            draftId: null,
            errorCode: null,
            errorMessage: null,
            progress: {
              ...latest.progress,
              test_preview: rendered.preview,
              test_poster: rendered.poster ?? null,
              test_completed_at: new Date().toISOString(),
            },
          },
        });
      }
      // Render against the existing archive link without exposing an episode or a legacy publishable draft.
      const rendered = await this.channelDrafts.createFromEpisode(
        job.animeId,
        Number(job.episodeNumber),
        { testLink: link },
      );
      if (!rendered.preview || !rendered.poster?.media_id)
        throw new Error(
          rendered.reason === 'test_preview'
            ? 'missing_channel_poster'
            : rendered.reason || 'missing_preview',
        );
      const latest = await this.jobRepo.findOne({ where: { id } });
      if (
        !latest?.archiveFileKey ||
        !link.endsWith('get_' + latest.archiveFileKey)
      )
        throw new Error('archive_key_mismatch');
      return await this.transitionJob(id, 'DRAFT_QUEUED', {
        message: 'در صف پیش‌نمایش خصوصی',
        patch: {
          draftId: null,
          downloadLink: link,
          errorCode: null,
          errorMessage: null,
          progress: {
            ...latest.progress,
            publication: {
              id: randomUUID(),
              phase: 'preview',
              caption: rendered.preview,
              poster: rendered.poster,
            },
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`draft queue failed job=${id}: ${msg}`);
      return this.transitionJob(id, 'NEEDS_REVIEW', {
        message: `linked but draft failed: ${msg}`,
        patch: {
          draftId: null,
          errorCode: 'draft_failed',
          errorMessage: msg,
          downloadLink: link,
        },
      });
    }
  }

  // ── helpers ─────────────────────────────────────────────────────

  private async requireAnime(id: string) {
    const anime = await this.animeRepo.findOne({ where: { id } });
    if (!anime) throw new NotFoundException('Anime not found');
    return anime;
  }

  private async ensureConfig(animeId: string) {
    let config = await this.configRepo.findOne({ where: { animeId } });
    if (!config) {
      config = await this.configRepo.save(
        this.configRepo.create({ animeId, status: 'disabled' }),
      );
    }
    return config;
  }

  /**
   * Default ordered chain: ASW first, then Judas.
   * Other encoders only via per-anime profile (streaming / self-encode titles).
   */
  private static readonly DEFAULT_PREFERRED_GROUPS = ['ASW', 'Judas'];

  private static readonly DEFAULT_FALLBACK_GROUPS: string[] = [];

  private buildDefaultAltTitles(anime: Anime): string[] {
    const out: string[] = [];
    const push = (raw: string | null | undefined) => {
      const s = String(raw ?? '')
        .trim()
        .replace(/\s+/g, ' ');
      if (!s) return;
      if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    };

    push(anime.titleRomaji);
    if (anime.slug) {
      const fromSlug = anime.slug
        .replace(/-/g, ' ')
        .replace(/\s+season\s+\d+/gi, '')
        .replace(/\s+s\d+\b/gi, '')
        .trim();
      if (fromSlug) {
        push(fromSlug.replace(/\b\w/g, (c) => c.toUpperCase()));
      }
    }
    const title = String(anime.title ?? '').trim();
    if (title && title.split(/\s+/).length <= 6) push(title);
    // Shorten very long English titles to first 4 words as a search hint
    if (title && title.split(/\s+/).length > 6) {
      push(title.split(/\s+/).slice(0, 4).join(' '));
    }
    return out;
  }

  private profileDefaults(a: Anime) {
    return this.profileRepo.create({
      animeId: a.id,
      canonicalTitle: a.titleRomaji || a.title,
      extra: { automation_draft: true },
      altTitles: this.buildDefaultAltTitles(a),
      preferredGroups: [...AutomationService.DEFAULT_PREFERRED_GROUPS],
      fallbackGroups: [...AutomationService.DEFAULT_FALLBACK_GROUPS],
      preferredResolution: '1080p',
      preferredCodec: 'hevc',
      selectionMode: 'prefer_group',
    });
  }

  private async ensureProfile(animeId: string, anime?: Anime) {
    let profile = await this.profileRepo.findOne({ where: { animeId } });
    const a = anime ?? (await this.requireAnime(animeId));
    if (!profile) return this.profileRepo.save(this.profileDefaults(a));

    // Fill thin profiles without overwriting admin-tuned fields
    let dirty = false;
    if (!profile.canonicalTitle) {
      profile.canonicalTitle = a.titleRomaji || a.title;
      dirty = true;
    }
    if (!profile.altTitles?.length) {
      profile.altTitles = this.buildDefaultAltTitles(a);
      dirty = true;
    }
    if (!profile.preferredGroups?.length) {
      profile.preferredGroups = [...AutomationService.DEFAULT_PREFERRED_GROUPS];
      dirty = true;
    }
    if (!profile.fallbackGroups?.length) {
      profile.fallbackGroups = [...AutomationService.DEFAULT_FALLBACK_GROUPS];
      dirty = true;
    }
    if (dirty) {
      profile = await this.profileRepo.save(profile);
    }
    return profile;
  }

  private async touchConfigJob(animeId: string, episodeNumber: number) {
    const config = await this.ensureConfig(animeId);
    config.lastJobAt = new Date();
    config.lastProcessedEpisode = episodeNumber;
    config.lastError = null;
    await this.configRepo.save(config);
  }

  /** Normalize titles for subtitle ↔ profile matching (case/spaces/dashes). */
  private normalizeMatchTitle(raw: string): string {
    return String(raw || '')
      .toLowerCase()
      .replace(/[\u2010-\u2015\u2212－]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async resolveAnimeByTitle(title: string, sourceEpisode: number) {
    const tRaw = title.trim();
    const t = this.normalizeMatchTitle(tRaw);
    if (!t) return { anime: null, note: 'empty_title' };

    const exact = await this.animeRepo
      .createQueryBuilder('a')
      .where(
        '(LOWER(TRIM(a.title)) = LOWER(:t) OR LOWER(TRIM(a.title_romaji)) = LOWER(:t))',
        { t: tRaw },
      )
      .getMany();
    // Prefer in-memory normalize so hyphen/spacing variants still match
    const profiles = await this.profileRepo.find({
      relations: { anime: true },
    });
    const byAlt = profiles.filter((p) => {
      const extra = (p.extra ?? {}) as Record<string, unknown>;
      const candidates = [
        extra.subtitle_title,
        p.canonicalTitle,
        ...(Array.isArray(p.altTitles) ? p.altTitles : []),
      ]
        .map((v) => this.normalizeMatchTitle(String(v ?? '')))
        .filter(Boolean);
      return candidates.includes(t);
    });

    // A configured base-title alias plus absolute numbering can disambiguate split cours.
    const mapped = byAlt
      .map((p) => ({ p, offset: Number(p.extra?.episode_search_offset) }))
      .filter(
        ({ p, offset }) =>
          Number.isInteger(offset) &&
          offset > 0 &&
          sourceEpisode > offset &&
          !exact.some((a) => a.id === p.animeId),
      );
    if (mapped.length) {
      const highest = Math.max(...mapped.map((m) => m.offset));
      const matches = mapped.filter((m) => m.offset === highest);
      if (matches.length !== 1)
        return { anime: null, note: 'ambiguous_offset' };
      return {
        anime: matches[0].p.anime,
        localEpisode: sourceEpisode - highest,
        note: 'absolute_episode',
      };
    }
    if (exact.length === 1) return { anime: exact[0], note: 'exact_title' };
    if (exact.length > 1) return { anime: null, note: 'ambiguous_exact' };
    if (
      byAlt.length === 1 &&
      Number(byAlt[0].extra?.episode_search_offset) > 0
    ) {
      return { anime: null, note: 'ambiguous_offset' };
    }
    if (byAlt.length === 1) {
      return { anime: byAlt[0].anime, note: 'source_profile_alt' };
    }
    if (byAlt.length > 1) {
      return { anime: null, note: `ambiguous_alt:${byAlt.length}` };
    }

    // Never auto-select a substring (e.g. a different season with a similar title).
    const history: {
      anime_id: string;
      episode_number: string;
      name: string;
    }[] = await this.animeRepo.query(
      `
        SELECT DISTINCT e.anime_id, e.episode_number, names.name
        FROM episodes e
        LEFT JOIN files f ON f.is_active AND f.key = substring(e.download_link FROM '[?&]start=get_([^&#]+)')
          AND e.download_link ~* '^https://t[.]me/ShioriUploadBot[?]'
        CROSS JOIN LATERAL (VALUES (e.title), (f.file_name)) names(name)
        WHERE names.name ILIKE '[Shiori] %'
          AND strpos(lower(regexp_replace(translate(names.name, '‐‑‒–−－', '------'), '[[:space:]]+', ' ', 'g')), $1) > 0
      `,
      [t],
    );
    const ids = new Set<string>();
    const offsets = new Set<number>();
    for (const row of history) {
      const parsed = row.name
        .trim()
        .match(/^\[Shiori\]\s+(.+?)\s+-\s+(\d{1,4})\s+\[.*\]\.(?:mkv|mp4)$/i);
      if (!parsed || this.normalizeMatchTitle(parsed[1]) !== t) continue;
      ids.add(row.anime_id);
      offsets.add(Number(parsed[2]) - Number(row.episode_number));
    }
    if (!ids.size) return { anime: null, note: 'not_found' };
    if (ids.size !== 1 || offsets.size !== 1)
      return { anime: null, note: 'ambiguous_history' };
    const [id] = ids;
    const [offset] = offsets;
    const profile = profiles.find((p) => p.animeId === id);
    if (
      offset !== Number(profile?.extra?.episode_search_offset ?? 0) ||
      sourceEpisode <= offset
    ) {
      return { anime: null, note: 'ambiguous_history_offset' };
    }
    return {
      anime: await this.requireAnime(id),
      localEpisode: sourceEpisode - offset,
      note: 'episode_history',
    };
  }

  /**
   * Bump a single editable Telegram status card (tel-bot sends/edits + ack).
   * Stored on job.progress.tg_live — not a flood of new DMs.
   */
  private async queueLiveStatus(
    job: AutomationJob,
    opts: { message?: string; fromState?: AutomationJobState | null } = {},
  ): Promise<AutomationJob> {
    if (isTest(job)) return job;
    const anime =
      (await this.animeRepo.findOne({ where: { id: job.animeId } })) ?? null;
    const html = this.buildLiveStatusHtml(job, anime, opts);
    const prev = (job.progress?.tg_live ?? {}) as Record<string, unknown>;
    const prevRev = Number(prev.rev) || 0;
    const messages =
      prev.messages && typeof prev.messages === 'object' && prev.messages
        ? (prev.messages as Record<string, number>)
        : {};
    const deliveredRev = Number(prev.delivered_rev) || 0;

    job.progress = {
      ...(job.progress ?? {}),
      tg_live: {
        html,
        rev: prevRev + 1,
        delivered_rev: deliveredRev,
        messages,
        updated_at: new Date().toISOString(),
      },
    };
    job.updatedAt = new Date();
    return this.jobRepo.save(job);
  }

  private buildLiveStatusHtml(
    job: AutomationJob,
    anime: Anime | null,
    opts: { message?: string; fromState?: AutomationJobState | null } = {},
  ) {
    const state = job.state;
    const stateFa = JOB_STATE_FA[state] || state;
    const title = anime?.title || anime?.titleRomaji || anime?.slug || '—';
    const pct = STAGE_PCT[state] ?? 10;
    const filled = Math.round(Math.min(10, Math.max(0, pct) / 10));
    const bar = '▓'.repeat(filled) + '░'.repeat(10 - filled);
    const trigger = TRIGGER_FA[String(job.triggerSource ?? '')] || 'اتوماسیون';
    const overdue =
      state === 'WAITING_FOR_RELEASE' &&
      Date.now() - Number(job.progress?.nyaa_wait_started_at) >= 86400000;
    const hint = overdue
      ? '⚠️ بیش از ۲۴ ساعت در انتظار ریلیز. جست‌وجو هر ساعت ادامه دارد.'
      : STAGE_HINT_FA[state] ||
        this.persianizeWorkerMessage(opts.message) ||
        '';

    const epNum = Number(job.episodeNumber);
    const epLabel = Number.isFinite(epNum)
      ? Math.round(epNum * 100) % 100 === 0
        ? String(Math.round(epNum))
        : String(epNum)
      : String(job.episodeNumber ?? '');

    const lines = [
      `🎬 <b>اتوماسیون سافت‌ساب</b>`,
      `<b>${this.escapeHtml(title)}</b> — قسمت ${this.escapeHtml(epLabel)}`,
      ``,
      `<b>${this.escapeHtml(stateFa)}</b>`,
      `<code>${bar}</code> ${pct}٪`,
    ];
    if (hint) lines.push(this.escapeHtml(hint));
    lines.push(`منبع: ${this.escapeHtml(trigger)}`);
    if (job.selectedReleaseName) {
      lines.push(
        `ریلیز: <code>${this.escapeHtml(job.selectedReleaseName)}</code>`,
      );
    }
    if (job.outputFileName) {
      lines.push(`خروجی: <code>${this.escapeHtml(job.outputFileName)}</code>`);
    }
    if (job.errorMessage) {
      lines.push(
        `⚠️ ${this.escapeHtml(this.persianizeWorkerMessage(job.errorMessage) || job.errorMessage)}`,
      );
    }
    return lines.join('\n');
  }

  /** Soften common English worker/API messages for admin DMs. */
  private persianizeWorkerMessage(raw?: string | null): string | null {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    if (/local bot api|telegramApiRoot|>\s*50\s*mb/i.test(s)) {
      return 'فایل حجیم است — آپلود دستی به کانال آرشیو لازم است';
    }
    if (/awaiting admin approval/i.test(s)) {
      return 'پیش‌نویس آماده است — منتظر تأیید شما';
    }
    if (/searching releases|subtitle triggered/i.test(s)) {
      return null;
    }
    if (/nyaa/i.test(s) && /miss|exhaust|0 magnet/i.test(s)) {
      return 'ریلیز مناسب روی Nyaa پیدا نشد';
    }
    if (/channel draft queued/i.test(s)) return 'پیش‌نویس کانال در صف است';
    if (/manual_mode/i.test(s)) return 'حالت دستی — منتظر ادمین';
    // Drop raw English transition noise
    if (/^[A-Z_]+$/.test(s) || /^state →/i.test(s)) return null;
    if (/^[A-Za-z0-9 _\-→>.]+$/.test(s) && /[A-Z]{3,}/.test(s)) {
      return null;
    }
    return s;
  }

  /**
   * Tel-bot: atomically claim live-status updates so intake sync + poller
   * cannot both send a fresh Telegram message for the same rev.
   */
  async claimPendingLiveStatus(opts?: { limit?: number; jobId?: string }) {
    const limit = Math.min(Math.max(Number(opts?.limit) || 15, 1), 40);
    const onlyJobId = String(opts?.jobId ?? '').trim() || null;

    return this.jobRepo.manager.transaction(async (manager) => {
      // Lock jobs only (no outer join — Postgres rejects FOR UPDATE with LEFT JOIN).
      const qb = manager
        .getRepository(AutomationJob)
        .createQueryBuilder('j')
        .setLock('pessimistic_write')
        .where("j.progress->'tg_live'->>'rev' IS NOT NULL")
        .andWhere("j.idempotency_key NOT LIKE 'test:%'")
        .andWhere(
          `(
            j.progress->'tg_live'->>'delivered_rev' IS NULL
            OR NULLIF(j.progress->'tg_live'->>'delivered_rev', '') IS NULL
            OR (j.progress->'tg_live'->>'rev')::int >
               COALESCE((j.progress->'tg_live'->>'delivered_rev')::int, 0)
          )`,
        )
        .orderBy('j.updatedAt', 'ASC')
        .take(limit);

      if (onlyJobId) {
        qb.andWhere('j.id = :onlyJobId', { onlyJobId });
      }

      const rows = await qb.getMany();
      const animeIds = [...new Set(rows.map((j) => j.animeId).filter(Boolean))];
      const animes = animeIds.length
        ? await manager.getRepository(Anime).find({
            where: { id: In(animeIds) },
          })
        : [];
      const animeById = new Map(animes.map((a) => [a.id, a]));

      const items: Array<{
        job_id: string;
        rev: number;
        html: string;
        messages: Record<string, number>;
        restore_delivered_rev: number;
        anime_title: string | null;
        anime_id: string | null;
        episode_number: number;
        state: string;
        draft_id: string | null;
      }> = [];

      for (const j of rows) {
        const live = {
          ...((j.progress?.tg_live ?? {}) as Record<string, unknown>),
        };
        const rev = Number(live.rev) || 0;
        const prevDelivered = Number(live.delivered_rev) || 0;
        if (rev < 1 || rev <= prevDelivered) continue;

        live.delivered_rev = rev; // claim — concurrent callers skip this rev
        j.progress = { ...(j.progress ?? {}), tg_live: live };
        j.updatedAt = new Date();
        await manager.save(j);

        items.push({
          job_id: j.id,
          rev,
          html: String(live.html ?? ''),
          messages:
            live.messages && typeof live.messages === 'object'
              ? { ...(live.messages as Record<string, number>) }
              : {},
          restore_delivered_rev: prevDelivered,
          anime_title: animeById.get(j.animeId)?.title ?? null,
          anime_id: j.animeId ?? null,
          episode_number: Number(j.episodeNumber),
          state: j.state,
          draft_id: j.draftId ?? null,
        });
      }

      return { items };
    });
  }

  /** Older tel-bot builds called GET pending-status — same claim semantics now. */
  async listPendingLiveStatus(limitRaw?: number) {
    return this.claimPendingLiveStatus({ limit: limitRaw });
  }

  async ackLiveStatus(
    id: string,
    body: {
      rev?: number;
      messages?: Record<string, number | string>;
      /** Roll back claim when Telegram send/edit failed. */
      release?: boolean;
      restore_delivered_rev?: number;
    },
  ) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    const live = {
      ...((job.progress?.tg_live ?? {}) as Record<string, unknown>),
    };
    const currentRev = Number(live.rev) || 0;
    const ackRev = Number(body.rev);
    if (!Number.isFinite(ackRev) || ackRev < 1) {
      throw new BadRequestException('rev required');
    }

    if (body.release) {
      const restore = Number(body.restore_delivered_rev);
      const delivered = Number(live.delivered_rev) || 0;
      // Only unwind if we still own this claimed rev and nothing newer arrived.
      if (delivered === ackRev && currentRev === ackRev) {
        live.delivered_rev = Number.isFinite(restore)
          ? Math.max(0, restore)
          : 0;
        job.progress = { ...(job.progress ?? {}), tg_live: live };
        job.updatedAt = new Date();
        await this.jobRepo
          .createQueryBuilder()
          .update(AutomationJob)
          .set({
            progress: () =>
              "jsonb_set(progress, '{tg_live}', CAST(:live AS jsonb))",
          })
          .where("id = :id AND progress->'tg_live'->>'rev' = :rev", {
            id,
            rev: String(currentRev),
            live: JSON.stringify(live),
          })
          .execute();
      }
      return { ok: true as const, released: true as const };
    }

    const prevMessages =
      live.messages && typeof live.messages === 'object'
        ? { ...(live.messages as Record<string, number>) }
        : {};
    const incoming = body.messages ?? {};
    for (const [chatId, msgId] of Object.entries(incoming)) {
      const n = Number(msgId);
      if (chatId && Number.isFinite(n) && n > 0)
        prevMessages[String(chatId)] = n;
    }

    // Claim already set delivered_rev; merge message ids. If a newer rev
    // landed mid-send, leave delivered behind current so poller retries.
    const delivered = Number(live.delivered_rev) || 0;
    live.messages = prevMessages;
    if (ackRev >= delivered) {
      live.delivered_rev = Math.min(ackRev, currentRev || ackRev);
    }
    job.progress = { ...(job.progress ?? {}), tg_live: live };
    await this.jobRepo
      .createQueryBuilder()
      .update(AutomationJob)
      .set({
        progress: () =>
          "jsonb_set(progress, '{tg_live}', CAST(:live AS jsonb))",
      })
      .where("id = :id AND progress->'tg_live'->>'rev' = :rev", {
        id,
        rev: String(currentRev),
        live: JSON.stringify(live),
      })
      .execute();
    return { ok: true as const, delivered_rev: live.delivered_rev };
  }

  private escapeHtml(s: string) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  private asNumberArray(v: unknown): number[] {
    if (!Array.isArray(v)) return [];
    return v.map(Number).filter((n) => Number.isFinite(n));
  }

  private asStringArray(v: unknown): string[] {
    if (!Array.isArray(v)) return [];
    return v.map((x) => String(x).trim()).filter(Boolean);
  }

  private toConfigDto(c: AnimeAutomationConfig, anime?: Anime | null) {
    return {
      id: c.id,
      anime_id: c.animeId,
      anime_title: anime?.title ?? anime?.titleRomaji ?? null,
      anime_slug: anime?.slug ?? null,
      anime_poster_url: anime?.coverImage ?? anime?.featuredImage ?? null,
      status: c.status,
      trigger_mode: c.triggerMode,
      new_episode_trigger_enabled: c.newEpisodeTriggerEnabled,
      start_episode: c.startEpisode,
      end_episode: c.endEpisode,
      excluded_episodes: c.excludedEpisodes ?? [],
      enabled_seasons: c.enabledSeasons ?? [],
      processing_method: c.processingMethod,
      last_error: c.lastError,
      last_processed_episode: c.lastProcessedEpisode,
      last_job_at: c.lastJobAt?.toISOString?.() ?? null,
      updated_at: c.updatedAt?.toISOString?.() ?? null,
    };
  }

  private toProfileDto(p: AnimeSourceProfile) {
    const extra = (p.extra ?? {}) as Record<string, unknown>;
    const offset = Number(extra.episode_search_offset);
    const season = Number(extra.search_season);
    const outputTitle = String(extra.output_title ?? '').trim();
    const subtitleTitle = String(extra.subtitle_title ?? '').trim();
    return {
      id: p.id,
      anime_id: p.animeId,
      canonical_title: p.canonicalTitle,
      alt_titles: p.altTitles ?? [],
      streaming_platform: p.streamingPlatform,
      preferred_groups: p.preferredGroups ?? [],
      fallback_groups: p.fallbackGroups ?? [],
      preferred_resolution: p.preferredResolution,
      preferred_codec: p.preferredCodec,
      preferred_bit_depth: p.preferredBitDepth,
      max_file_size_bytes: p.maxFileSizeBytes,
      allowed_providers: p.allowedProviders ?? [],
      search_patterns: p.searchPatterns ?? [],
      excluded_keywords: p.excludedKeywords ?? [],
      selection_mode: p.selectionMode,
      custom_encoding_enabled: p.customEncodingEnabled,
      handbrake_preset: p.handbrakePreset,
      subtitle_default: p.subtitleDefault,
      subtitle_forced: p.subtitleForced,
      episode_search_offset: Number.isFinite(offset) ? offset : 0,
      search_season: Number.isFinite(season) && season > 0 ? season : null,
      /** Expected translator-file title segment (e.g. BLEACH Sennen Kessen-hen P4). */
      subtitle_title: subtitleTitle || null,
      /** Title segment for [Shiori] {output_title} - {ep} [1080p …].mkv */
      output_title: outputTitle || null,
      extra,
    };
  }

  private normalizeJobProgress(
    progress: Record<string, unknown> | null | undefined,
  ) {
    const base =
      progress && typeof progress === 'object' ? { ...progress } : {};
    const pub = base.publication;
    if (pub && typeof pub === 'object' && !Array.isArray(pub)) {
      const p = pub as Record<string, unknown>;
      const existingLabel = String(p.target_label ?? '').trim();
      const ch = String(p.channel ?? '').trim();
      base.publication = {
        ...p,
        target_label:
          existingLabel || (ch ? `کانال اصلی (${ch})` : 'کانال اصلی'),
      };
    }
    return base;
  }

  private toJobDto(j: AutomationJob, anime?: Anime | null) {
    return {
      id: j.id,
      idempotency_key: j.idempotencyKey,
      test_mode: isTest(j),
      anime_id: j.animeId,
      anime_title: anime?.title ?? anime?.titleRomaji ?? null,
      anime_slug: anime?.slug ?? null,
      anime_poster_url: anime?.coverImage ?? anime?.featuredImage ?? null,
      episode_number: Number(j.episodeNumber),
      season_number: j.seasonNumber,
      state: j.state,
      trigger_source: j.triggerSource,
      subtitle_submission_id: j.subtitleSubmissionId,
      selected_release_name: j.selectedReleaseName,
      selected_magnet: j.selectedMagnet,
      torrent_hash: j.torrentHash,
      download_path: j.downloadPath,
      output_path: j.outputPath,
      output_file_name: j.outputFileName,
      archive_file_key: j.archiveFileKey,
      download_link: j.downloadLink,
      draft_id: j.draftId ?? null,
      release_candidates: j.releaseCandidates ?? [],
      progress: this.normalizeJobProgress(j.progress),
      error_message: j.errorMessage,
      error_code: j.errorCode,
      attempt_count: j.attemptCount,
      claimed_at: j.claimedAt?.toISOString?.() ?? null,
      claimed_by: j.claimedBy,
      created_at: j.createdAt?.toISOString?.() ?? null,
      updated_at: j.updatedAt?.toISOString?.() ?? null,
    };
  }

  private toSubmissionDto(s: SubtitleSubmission) {
    return {
      id: s.id,
      test_mode: s.extractedMeta?.test_mode === true,
      source_episode: s.extractedMeta?.source_episode ?? null,
      anime_id: s.animeId,
      episode_number: s.episodeNumber != null ? Number(s.episodeNumber) : null,
      filename_title: s.filenameTitle,
      original_file_name: s.originalFileName,
      telegram_file_id: s.telegramFileId,
      telegram_message_id: s.telegramMessageId,
      telegram_chat_id: s.telegramChatId,
      content_hash: s.contentHash,
      revision: s.revision,
      stored_path: s.storedPath,
      status: s.status,
      match_note: s.matchNote,
      created_at: s.createdAt?.toISOString?.() ?? null,
    };
  }
}
