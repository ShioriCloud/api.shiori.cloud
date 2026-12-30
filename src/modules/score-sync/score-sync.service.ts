import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Anime, BotSetting } from '../../entities';
import {
  AnilistClientError,
  fetchAnilistScoresByIds,
} from '../../common/anilist.client';
import { isAbortError } from '../../common/external-score.util';
import { fetchMalScoreById, JikanClientError } from '../../common/jikan.client';

export type ScoreSyncSource = 'mal' | 'anilist';
export type ScoreSyncTarget = 'all' | 'missing_score';
export type ScoreSyncLogLevel = 'info' | 'success' | 'warn' | 'error';

export type ScoreSyncLogEntry = {
  at: string;
  level: ScoreSyncLogLevel;
  anime_id?: string;
  title?: string;
  message: string;
};

export type ScoreSyncAttentionKind = 'error' | 'no_score';

export type ScoreSyncAttentionItem = {
  anime_id: string;
  title: string;
  title_romaji?: string | null;
  kind: ScoreSyncAttentionKind;
  reason: string;
  external_id?: number | null;
};

export type ScoreSyncChangeItem = {
  anime_id: string;
  title: string;
  title_romaji?: string | null;
  from: number | null;
  to: number;
};

export type ScoreSyncCounts = {
  updated: number;
  unchanged: number;
  no_score: number;
  errors: number;
};

export type ScoreSyncJobStatus =
  | 'running'
  | 'cancelling'
  | 'completed'
  | 'completed_with_errors'
  | 'cancelled'
  | 'failed'
  | 'interrupted';

export type ScoreSyncFilters = {
  year: number | null;
  season: string | null;
  target?: ScoreSyncTarget;
};

export type ScoreSyncJobSnapshot = {
  id: string;
  source: ScoreSyncSource;
  status: ScoreSyncJobStatus;
  total: number;
  done: number;
  current_title: string | null;
  current_title_romaji?: string | null;
  filters: ScoreSyncFilters;
  counts: ScoreSyncCounts;
  logs: ScoreSyncLogEntry[];
  logs_total?: number;
  attention: ScoreSyncAttentionItem[];
  top_changes: ScoreSyncChangeItem[];
  started_at: string;
  finished_at: string | null;
  elapsed_seconds: number;
  remaining_seconds: number | null;
  error: string | null;
  persistence_warning?: string | null;
};

export type ScoreSyncRunSummary = {
  id: string;
  source: ScoreSyncSource;
  status: ScoreSyncJobStatus;
  started_at: string;
  finished_at: string | null;
  duration_seconds: number;
  total: number;
  done: number;
  filters: ScoreSyncFilters;
  counts: ScoreSyncCounts;
  failed_count: number;
  remaining_count: number;
  error: string | null;
  has_logs: boolean;
  retry_of?: string | null;
  retry_mode?: 'errors' | 'remaining' | null;
};

export type ScoreSyncRunDetail = ScoreSyncRunSummary & {
  logs: ScoreSyncLogEntry[];
  changes: ScoreSyncChangeItem[];
  changes_total: number;
  attention: ScoreSyncAttentionItem[];
  failed_ids: string[];
  remaining_ids: string[];
};

export type ScoreSyncLastRun = {
  id?: string;
  source: ScoreSyncSource;
  started_at?: string;
  finished_at: string;
  status:
    | 'completed'
    | 'completed_with_errors'
    | 'cancelled'
    | 'failed'
    | 'interrupted';
  total: number;
  done: number;
  filters?: ScoreSyncFilters;
  counts: ScoreSyncCounts;
  top_changes: ScoreSyncChangeItem[];
  attention: ScoreSyncAttentionItem[];
};

export type ScoreSyncMissingItem = {
  anime_id: string;
  title: string;
  title_romaji: string | null;
  slug: string | null;
  year: number | null;
  season: string | null;
  other_external_id: number | null;
  mal_score: number | null;
  average_score: number | null;
};

type AnimeScoreTarget = {
  id: string;
  title: string;
  titleRomaji: string | null;
  externalId: number;
  currentScore: string | null;
};

type MutableJob = {
  id: string;
  source: ScoreSyncSource;
  status: ScoreSyncJobStatus;
  total: number;
  done: number;
  current_title: string | null;
  current_title_romaji: string | null;
  filters: ScoreSyncFilters;
  counts: ScoreSyncCounts;
  logs: ScoreSyncLogEntry[];
  logs_total: number;
  attention: ScoreSyncAttentionItem[];
  changes: ScoreSyncChangeItem[];
  changes_total: number;
  top_changes: ScoreSyncChangeItem[];
  failed_ids: Set<string>;
  processed_ids: Set<string>;
  all_target_ids: string[];
  started_at: string;
  finished_at: string | null;
  error: string | null;
  persistence_warning: string | null;
  cancelRequested: boolean;
  retry_of: string | null;
  retry_mode: 'errors' | 'remaining' | null;
};

const SETTING_KEYS: Record<ScoreSyncSource, string> = {
  mal: 'admin.score_sync.mal',
  anilist: 'admin.score_sync.anilist',
};
const HISTORY_KEY = 'admin.score_sync.history';
const RUN_KEY_PREFIX = 'admin.score_sync.run.';

const MAX_HISTORY_PER_SOURCE = 20;
const MAX_LOGS = 250;
const POLL_LOGS_LIMIT = 80;
const MAX_STORED_CHANGES = 500;
const MAX_TOP_CHANGES = 15;
const MAX_ATTENTION = 500;
const PERIODIC_PERSIST_MS = 10_000;

const MAL_GAP_MS = 1100;
const ANILIST_BATCH = 50;
const ANILIST_GAP_MS = 400;

const KNOWN_SEASONS = new Set(['WINTER', 'SPRING', 'SUMMER', 'FALL']);
const SEASON_FA: Record<string, string> = {
  WINTER: 'زمستان',
  SPRING: 'بهار',
  SUMMER: 'تابستان',
  FALL: 'پاییز',
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const interruptibleSleep = async (ms: number, shouldStop: () => boolean) => {
  const step = 100;
  let remaining = ms;
  while (remaining > 0) {
    if (shouldStop()) return;
    const chunk = Math.min(step, remaining);
    await sleep(chunk);
    remaining -= chunk;
  }
};

const parseScore = (raw: string | null | undefined): number | null => {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

const scoresEqual = (a: number | null, b: number | null): boolean => {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.abs(a - b) < 0.005;
};

const emptyCounts = (): ScoreSyncCounts => ({
  updated: 0,
  unchanged: 0,
  no_score: 0,
  errors: 0,
});

const emptyFilters = (): ScoreSyncFilters => ({
  year: null,
  season: null,
  target: 'all',
});

const formatFilterLabelFa = (filters: ScoreSyncFilters): string => {
  const parts: string[] = [];
  if (filters.season) parts.push(SEASON_FA[filters.season] ?? filters.season);
  if (filters.year != null) parts.push(String(filters.year));
  const scope = parts.length ? parts.join(' ') : 'کل کاتالوگ';
  if (filters.target === 'missing_score') return scope + ' · فقط بدون نمره';
  return scope;
};

const translateExternalErrorFa = (err: unknown): string => {
  const status =
    err instanceof JikanClientError || err instanceof AnilistClientError
      ? err.status
      : 0;
  const raw = err instanceof Error ? err.message : '';
  const low = raw.toLowerCase();

  if (status === 429 || low.includes('429') || low.includes('rate limit')) {
    return 'محدودیت تعداد درخواست‌های منبع';
  }
  if (status === 404 || low.includes('404') || low.includes('not found')) {
    return 'شناسه در منبع پیدا نشد';
  }
  if (
    status === 408 ||
    status === 504 ||
    low.includes('timeout') ||
    low.includes('timed out')
  ) {
    return 'منبع در زمان مقرر پاسخ نداد';
  }
  if (status >= 500 && status < 600) {
    return 'خطای داخلی سرور منبع';
  }
  if (
    status === 0 &&
    (low.includes('fetch') ||
      low.includes('network') ||
      low.includes('econn') ||
      low.includes('enotfound') ||
      low.includes('socket') ||
      low.includes('tls') ||
      low.includes('certificate'))
  ) {
    return 'ارتباط با منبع برقرار نشد';
  }
  if (raw.trim()) return raw.trim();
  return 'خطا در دریافت نمره از منبع';
};

const escapeCsvCell = (value: unknown): string => {
  const raw = value == null ? '' : String(value);
  if (/[",\r\n]/.test(raw)) {
    return '"' + raw.replace(/"/g, '""') + '"';
  }
  return raw;
};

const tehranDateTimeFa = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(dt);
};

@Injectable()
export class ScoreSyncService implements OnModuleInit {
  private readonly logger = new Logger(ScoreSyncService.name);
  private currentJob: MutableJob | null = null;
  private startingLock = false;
  private jobHttpAbort: AbortController | null = null;
  private lastPersistAt = 0;

  constructor(
    @InjectRepository(Anime)
    private readonly animeRepo: Repository<Anime>,
    @InjectRepository(BotSetting)
    private readonly settingsRepo: Repository<BotSetting>,
  ) {}

  async onModuleInit() {
    await this.markInterruptedRunsOnStartup().catch((err) => {
      this.logger.warn(
        'Failed to reconcile interrupted score-sync runs on startup: ' +
          (err instanceof Error ? err.message : String(err)),
      );
    });
  }

  private async markInterruptedRunsOnStartup(): Promise<void> {
    const history = await this.readHistorySummaries();
    let changed = false;
    const nowIso = new Date().toISOString();
    for (const item of history) {
      if (item.status === 'running' || item.status === 'cancelling') {
        item.status = 'interrupted';
        item.finished_at = item.finished_at ?? nowIso;
        item.duration_seconds = Math.max(
          0,
          Math.round(
            (Date.parse(item.finished_at) - Date.parse(item.started_at)) / 1000,
          ),
        );
        item.error = item.error ?? 'اجرا به‌دلیل راه‌اندازی مجدد سرور قطع شد';
        changed = true;
        const detail = await this.readRunDetail(item.id);
        if (detail) {
          detail.status = 'interrupted';
          detail.finished_at = item.finished_at;
          detail.duration_seconds = item.duration_seconds;
          detail.error = item.error;
          detail.logs.push({
            at: nowIso,
            level: 'warn',
            message: 'اجرا به‌دلیل راه‌اندازی مجدد سرور قطع شد',
          });
          await this.saveSetting(
            RUN_KEY_PREFIX + item.id,
            JSON.stringify(detail),
          );
        }
      }
    }
    if (changed) {
      await this.saveSetting(HISTORY_KEY, JSON.stringify(history));
    }
  }

  async getOverview(rawFilters?: {
    year?: unknown;
    season?: unknown;
    target?: unknown;
  }) {
    const filters = this.parseFilters(rawFilters ?? {});
    const [catalog, available, lastMal, lastAnilist] = await Promise.all([
      this.countCatalog(filters),
      this.loadAvailableFilters(),
      this.readLastRun('mal'),
      this.readLastRun('anilist'),
    ]);

    return {
      filters: {
        selected: filters,
        years: available.years,
        seasons: available.seasons,
      },
      catalog,
      last_runs: {
        mal: lastMal,
        anilist: lastAnilist,
      },
      job: this.snapshotJob(POLL_LOGS_LIMIT),
    };
  }

  getJob(query?: { since?: string; limit?: string }) {
    const limit = query?.limit
      ? Math.min(MAX_LOGS, Math.max(10, Number(query.limit) || POLL_LOGS_LIMIT))
      : POLL_LOGS_LIMIT;
    return { job: this.snapshotJob(limit, query?.since) };
  }

  async start(body: Record<string, unknown> = {}) {
    const source = this.parseSource(body.source ?? body.provider);
    const filters = this.parseFilters(body);
    const expectedCount =
      body.expected_count != null && body.expected_count !== ''
        ? Number(body.expected_count)
        : null;

    if (this.startingLock || this.isActiveJob()) {
      throw new ConflictException('یک همگام‌سازی در حال اجراست');
    }

    this.startingLock = true;
    try {
      const targets = await this.loadTargets(source, filters);
      if (targets.length === 0) {
        throw new BadRequestException(
          'عنوان آماده‌ای برای به‌روزرسانی در این محدوده نیست',
        );
      }
      if (
        expectedCount != null &&
        Number.isFinite(expectedCount) &&
        expectedCount !== targets.length
      ) {
        throw new ConflictException({
          message: 'تعداد عنوان‌های این محدوده تغییر کرده است',
          current_count: targets.length,
        });
      }

      const job = this.createMutableJob(source, filters, targets, null, null);
      this.currentJob = job;
      await this.persistRunState(job, false);
      void this.runJob(job, targets);
      return this.snapshotJob(POLL_LOGS_LIMIT);
    } finally {
      this.startingLock = false;
    }
  }

  async retryRun(runId: string, body: Record<string, unknown> = {}) {
    const modeRaw = String(body.mode ?? 'errors')
      .trim()
      .toLowerCase();
    if (modeRaw !== 'errors' && modeRaw !== 'remaining') {
      throw new BadRequestException(
        'حالت تلاش دوباره نامعتبر است (errors | remaining)',
      );
    }
    const mode: 'errors' | 'remaining' = modeRaw;
    const expectedCount =
      body.expected_count != null && body.expected_count !== ''
        ? Number(body.expected_count)
        : null;

    if (this.startingLock || this.isActiveJob()) {
      throw new ConflictException('یک همگام‌سازی در حال اجراست');
    }

    this.startingLock = true;
    try {
      const detail = await this.readRunDetail(runId);
      if (!detail) {
        throw new NotFoundException('اجرای مورد نظر پیدا نشد');
      }
      const idList =
        mode === 'errors' ? detail.failed_ids : detail.remaining_ids;
      if (!idList.length) {
        throw new BadRequestException(
          mode === 'errors'
            ? 'عنوان خطاداری برای تلاش دوباره وجود ندارد'
            : 'عنوان باقی‌مانده‌ای برای ادامه وجود ندارد',
        );
      }

      const targets = await this.loadTargetsByIds(detail.source, idList);
      if (targets.length === 0) {
        throw new BadRequestException(
          'هیچ عنوان معتبری با شناسهٔ خارجی برای این اجرا باقی نمانده است',
        );
      }
      if (
        expectedCount != null &&
        Number.isFinite(expectedCount) &&
        expectedCount !== targets.length
      ) {
        throw new ConflictException({
          message: 'تعداد عنوان‌های آماده برای تلاش دوباره تغییر کرده است',
          current_count: targets.length,
        });
      }

      const job = this.createMutableJob(
        detail.source,
        detail.filters,
        targets,
        detail.id,
        mode,
      );
      this.currentJob = job;
      await this.persistRunState(job, false);
      void this.runJob(job, targets);
      return this.snapshotJob(POLL_LOGS_LIMIT);
    } finally {
      this.startingLock = false;
    }
  }

  cancel(body?: Record<string, unknown>) {
    const job = this.currentJob;
    if (!job || (job.status !== 'running' && job.status !== 'cancelling')) {
      throw new BadRequestException('اجرای فعالی برای توقف وجود ندارد');
    }
    const reqJobId = body?.job_id ? String(body.job_id).trim() : '';
    if (reqJobId && reqJobId !== job.id) {
      throw new ConflictException('شناسهٔ اجرا با اجرای فعال مطابقت ندارد');
    }
    job.cancelRequested = true;
    job.status = 'cancelling';
    this.jobHttpAbort?.abort();
    this.pushLog(job, 'warn', 'درخواست توقف ثبت شد؛ اجرای فعلی متوقف می‌شود');
    return this.snapshotJob(POLL_LOGS_LIMIT);
  }

  async listHistory(query: {
    source?: string;
    status?: string;
    page?: string;
    limit?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    let items = await this.readHistorySummaries();

    const source = String(query.source ?? '')
      .trim()
      .toLowerCase();
    if (source === 'mal' || source === 'anilist') {
      items = items.filter((r) => r.source === source);
    }
    const status = String(query.status ?? '')
      .trim()
      .toLowerCase();
    if (status && status !== 'all') {
      items = items.filter((r) => r.status === status);
    }

    const total = items.length;
    return {
      items: items.slice((page - 1) * limit, page * limit),
      total,
    };
  }

  async getHistoryDetail(runId: string): Promise<ScoreSyncRunSummary> {
    if (this.currentJob && this.currentJob.id === runId) {
      return this.buildSummaryFromJob(this.currentJob);
    }
    const detail = await this.readRunDetail(runId);
    if (!detail) {
      throw new NotFoundException('اجرای مورد نظر پیدا نشد');
    }
    const {
      logs,
      changes,
      changes_total,
      attention,
      failed_ids,
      remaining_ids,
      ...summary
    } = detail;
    void logs;
    void changes;
    void changes_total;
    void attention;
    void failed_ids;
    void remaining_ids;
    return summary;
  }

  async getHistoryItems(
    runId: string,
    query: {
      type?: string;
      level?: string;
      search?: string;
      page?: string;
      limit?: string;
    },
  ) {
    const detail = await this.loadActiveOrStoredDetail(runId);
    if (!detail) {
      throw new NotFoundException('اجرای مورد نظر پیدا نشد');
    }
    const type = String(query.type ?? 'logs')
      .trim()
      .toLowerCase();
    const level = String(query.level ?? '')
      .trim()
      .toLowerCase();
    const search = String(query.search ?? '')
      .trim()
      .toLowerCase();
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(250, Math.max(1, Number(query.limit) || 25));

    if (type === 'changes') {
      let rows = [...detail.changes];
      if (search) {
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(search) ||
            String(r.title_romaji ?? '')
              .toLowerCase()
              .includes(search),
        );
      }
      const total = rows.length;
      return {
        type: 'changes',
        items: rows.slice((page - 1) * limit, page * limit),
        total,
        changes_total: detail.changes_total,
        has_logs: detail.has_logs,
      };
    }

    if (type === 'errors' || type === 'no_score' || type === 'attention') {
      let rows = [...detail.attention];
      if (type === 'errors') rows = rows.filter((r) => r.kind === 'error');
      else if (type === 'no_score')
        rows = rows.filter((r) => r.kind === 'no_score');
      if (search) {
        rows = rows.filter(
          (r) =>
            r.title.toLowerCase().includes(search) ||
            String(r.title_romaji ?? '')
              .toLowerCase()
              .includes(search) ||
            r.reason.toLowerCase().includes(search),
        );
      }
      const total = rows.length;
      return {
        type,
        items: rows.slice((page - 1) * limit, page * limit),
        total,
        has_logs: detail.has_logs,
      };
    }

    // default: logs (newest first)
    let rows = [...detail.logs].reverse();
    if (level && level !== 'all') {
      rows = rows.filter((r) => r.level === level);
    }
    if (search) {
      rows = rows.filter(
        (r) =>
          r.message.toLowerCase().includes(search) ||
          String(r.title ?? '')
            .toLowerCase()
            .includes(search),
      );
    }
    const total = rows.length;
    return {
      type: 'logs',
      items: rows.slice((page - 1) * limit, page * limit),
      total,
      has_logs: detail.has_logs,
    };
  }

  async exportHistoryCsv(runId: string, typeRaw?: string): Promise<string> {
    const detail = await this.loadActiveOrStoredDetail(runId);
    if (!detail) {
      throw new NotFoundException('اجرای مورد نظر پیدا نشد');
    }
    const type = String(typeRaw ?? 'logs')
      .trim()
      .toLowerCase();

    if (type === 'changes') {
      const header = ['anime_id', 'title', 'title_romaji', 'from', 'to'];
      const rows = detail.changes.map((c) =>
        [c.anime_id, c.title, c.title_romaji ?? '', c.from ?? '', c.to]
          .map(escapeCsvCell)
          .join(','),
      );
      return '\uFEFF' + header.join(',') + '\n' + rows.join('\n');
    }

    if (type === 'errors' || type === 'no_score' || type === 'attention') {
      const list =
        type === 'errors'
          ? detail.attention.filter((a) => a.kind === 'error')
          : type === 'no_score'
            ? detail.attention.filter((a) => a.kind === 'no_score')
            : detail.attention;
      const header = ['anime_id', 'title', 'kind', 'reason', 'external_id'];
      const rows = list.map((a) =>
        [a.anime_id, a.title, a.kind, a.reason, a.external_id ?? '']
          .map(escapeCsvCell)
          .join(','),
      );
      return '\uFEFF' + header.join(',') + '\n' + rows.join('\n');
    }

    const header = ['time_tehran', 'level', 'title', 'message'];
    const rows = detail.logs.map((l) =>
      [tehranDateTimeFa(l.at), l.level, l.title ?? '', l.message]
        .map(escapeCsvCell)
        .join(','),
    );
    return '\uFEFF' + header.join(',') + '\n' + rows.join('\n');
  }

  async listMissingIds(query: {
    source?: string;
    year?: string;
    season?: string;
    search?: string;
    page?: string;
    limit?: string;
  }): Promise<{ items: ScoreSyncMissingItem[]; total: number }> {
    const source = this.parseSource(query.source ?? 'mal');
    const filters = this.parseFilters({
      year: query.year,
      season: query.season,
    });
    const search = String(query.search ?? '').trim();
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));

    const qb = this.animeRepo
      .createQueryBuilder('a')
      .select('a.id', 'id')
      .addSelect('a.title', 'title')
      .addSelect('a.titleRomaji', 'title_romaji')
      .addSelect('a.slug', 'slug')
      .addSelect('a.year', 'year')
      .addSelect('a.season', 'season')
      .addSelect('a.malId', 'mal_id')
      .addSelect('a.anilistId', 'anilist_id')
      .addSelect('a.malScore', 'mal_score')
      .addSelect('a.averageScore', 'average_score');

    if (source === 'mal') {
      qb.andWhere('(a.malId IS NULL OR a.malId <= 0)');
    } else {
      qb.andWhere('(a.anilistId IS NULL OR a.anilistId <= 0)');
    }
    this.applyCatalogFilters(qb, filters);

    if (search) {
      qb.andWhere(
        '(a.title ILIKE :q OR a.titleRomaji ILIKE :q OR a.slug ILIKE :q)',
        { q: '%' + search + '%' },
      );
    }

    const total = await qb.clone().getCount();
    const raw = await qb
      .orderBy('a.year', 'DESC', 'NULLS LAST')
      .addOrderBy('a.title', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany<{
        id: string;
        title: string;
        title_romaji: string | null;
        slug: string | null;
        year: number | null;
        season: string | null;
        mal_id: number | null;
        anilist_id: number | null;
        mal_score: string | null;
        average_score: string | null;
      }>();

    const items: ScoreSyncMissingItem[] = raw.map((r) => ({
      anime_id: r.id,
      title: r.title,
      title_romaji: r.title_romaji,
      slug: r.slug,
      year: r.year != null ? Number(r.year) : null,
      season: r.season,
      other_external_id:
        source === 'mal'
          ? r.anilist_id && Number(r.anilist_id) > 0
            ? Number(r.anilist_id)
            : null
          : r.mal_id && Number(r.mal_id) > 0
            ? Number(r.mal_id)
            : null,
      mal_score: parseScore(r.mal_score),
      average_score: parseScore(r.average_score),
    }));

    return { items, total };
  }

  private isActiveJob(): boolean {
    return (
      this.currentJob != null &&
      (this.currentJob.status === 'running' ||
        this.currentJob.status === 'cancelling')
    );
  }

  private createMutableJob(
    source: ScoreSyncSource,
    filters: ScoreSyncFilters,
    targets: AnimeScoreTarget[],
    retryOf: string | null,
    retryMode: 'errors' | 'remaining' | null,
  ): MutableJob {
    const job: MutableJob = {
      id: source + '-' + Date.now(),
      source,
      status: 'running',
      total: targets.length,
      done: 0,
      current_title: null,
      current_title_romaji: null,
      filters,
      counts: emptyCounts(),
      logs: [],
      logs_total: 0,
      attention: [],
      changes: [],
      changes_total: 0,
      top_changes: [],
      failed_ids: new Set(),
      processed_ids: new Set(),
      all_target_ids: targets.map((t) => t.id),
      started_at: new Date().toISOString(),
      finished_at: null,
      error: null,
      persistence_warning: null,
      cancelRequested: false,
      retry_of: retryOf,
      retry_mode: retryMode,
    };

    const prefix =
      retryMode === 'errors'
        ? 'تلاش دوباره برای خطاها — '
        : retryMode === 'remaining'
          ? 'ادامهٔ عنوان‌های باقی‌مانده — '
          : '';
    this.pushLog(
      job,
      'info',
      prefix +
        'شروع به‌روزرسانی ' +
        (source === 'mal' ? 'MyAnimeList' : 'AniList') +
        ' · ' +
        formatFilterLabelFa(filters) +
        ' · ' +
        targets.length +
        ' عنوان',
    );
    return job;
  }

  private isJobStopError(err: unknown): boolean {
    if (isAbortError(err)) return true;
    if (err instanceof JikanClientError && err.message === 'Request aborted')
      return true;
    const msg = err instanceof Error ? err.message : '';
    return msg === 'Request aborted' || msg.toLowerCase().includes('aborted');
  }

  private parseSource(value: unknown): ScoreSyncSource {
    const raw = String(value ?? '')
      .trim()
      .toLowerCase();
    if (raw === 'mal' || raw === 'anilist') return raw;
    throw new BadRequestException('منبع نامعتبر است (mal | anilist)');
  }

  private parseFilters(raw: {
    year?: unknown;
    season?: unknown;
    target?: unknown;
  }): ScoreSyncFilters {
    const yearRaw = raw.year;
    let year: number | null = null;
    if (
      yearRaw != null &&
      String(yearRaw).trim() !== '' &&
      String(yearRaw).trim() !== 'all'
    ) {
      const n = Number(yearRaw);
      if (!Number.isFinite(n) || n < 1900 || n > 2100) {
        throw new BadRequestException('سال نامعتبر است');
      }
      year = Math.trunc(n);
    }

    const seasonRaw = String(raw.season ?? '')
      .trim()
      .toUpperCase();
    let season: string | null = null;
    if (seasonRaw && seasonRaw !== 'ALL') {
      if (!KNOWN_SEASONS.has(seasonRaw)) {
        throw new BadRequestException(
          'فصل نامعتبر است (WINTER|SPRING|SUMMER|FALL)',
        );
      }
      season = seasonRaw;
    }

    const targetRaw = String(raw.target ?? 'all')
      .trim()
      .toLowerCase();
    const target: ScoreSyncTarget =
      targetRaw === 'missing_score' ? 'missing_score' : 'all';

    return { year, season, target };
  }

  private computeLiveTiming(job: MutableJob): {
    elapsed_seconds: number;
    remaining_seconds: number | null;
  } {
    const startMs = Date.parse(job.started_at);
    const endMs = job.finished_at ? Date.parse(job.finished_at) : Date.now();
    const elapsedSec = Math.max(0, Math.round((endMs - startMs) / 1000));
    if (job.status !== 'running' && job.status !== 'cancelling') {
      return { elapsed_seconds: elapsedSec, remaining_seconds: 0 };
    }
    const left = Math.max(0, job.total - job.done);
    if (left === 0) {
      return { elapsed_seconds: elapsedSec, remaining_seconds: 0 };
    }
    if (job.done >= 2 && elapsedSec > 0) {
      const secPerItem = elapsedSec / job.done;
      return {
        elapsed_seconds: elapsedSec,
        remaining_seconds: Math.max(1, Math.round(left * secPerItem)),
      };
    }
    const staticEst =
      job.source === 'mal'
        ? left * Math.ceil(MAL_GAP_MS / 1000)
        : Math.ceil(left / ANILIST_BATCH) * 3;
    return { elapsed_seconds: elapsedSec, remaining_seconds: staticEst };
  }

  private snapshotJob(
    logsLimit = POLL_LOGS_LIMIT,
    sinceIso?: string,
  ): ScoreSyncJobSnapshot | null {
    const job = this.currentJob;
    if (!job) return null;
    const timing = this.computeLiveTiming(job);
    let logs = job.logs;
    if (sinceIso) {
      const sinceMs = Date.parse(sinceIso);
      if (Number.isFinite(sinceMs)) {
        logs = logs.filter((l) => Date.parse(l.at) > sinceMs);
      }
    }
    if (logs.length > logsLimit) {
      logs = logs.slice(logs.length - logsLimit);
    }
    return {
      id: job.id,
      source: job.source,
      status: job.status,
      total: job.total,
      done: job.done,
      current_title: job.current_title,
      current_title_romaji: job.current_title_romaji,
      filters: { ...job.filters },
      counts: { ...job.counts },
      logs: [...logs],
      logs_total: job.logs_total,
      attention: job.attention.slice(0, 40),
      top_changes: [...job.top_changes],
      started_at: job.started_at,
      finished_at: job.finished_at,
      elapsed_seconds: timing.elapsed_seconds,
      remaining_seconds: timing.remaining_seconds,
      error: job.error,
      persistence_warning: job.persistence_warning,
    };
  }

  private applyCatalogFilters(
    qb: ReturnType<Repository<Anime>['createQueryBuilder']>,
    filters: ScoreSyncFilters,
    alias = 'a',
  ) {
    if (filters.year != null) {
      qb.andWhere(alias + '.year = :year', { year: filters.year });
    }
    if (filters.season) {
      qb.andWhere('UPPER(' + alias + '.season) = :season', {
        season: filters.season,
      });
    }
  }

  private async loadAvailableFilters(): Promise<{
    years: number[];
    seasons: string[];
  }> {
    const [yearRows, seasonRows] = await Promise.all([
      this.animeRepo
        .createQueryBuilder('a')
        .select('DISTINCT a.year', 'year')
        .where('a.year IS NOT NULL')
        .orderBy('a.year', 'DESC')
        .getRawMany<{ year: string | number | null }>(),
      this.animeRepo
        .createQueryBuilder('a')
        .select('DISTINCT UPPER(a.season)', 'season')
        .where("a.season IS NOT NULL AND TRIM(a.season) <> ''")
        .getRawMany<{ season: string | null }>(),
    ]);

    const years = yearRows
      .map((row) => Number(row.year))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => b - a);

    const seasons = seasonRows
      .map((row) =>
        String(row.season ?? '')
          .trim()
          .toUpperCase(),
      )
      .filter((s) => KNOWN_SEASONS.has(s));

    const orderedSeasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL'].filter((s) =>
      seasons.includes(s),
    );

    return { years, seasons: orderedSeasons };
  }

  private async countCatalog(filters: ScoreSyncFilters) {
    const qb = this.animeRepo
      .createQueryBuilder('a')
      .select('COUNT(*)', 'total')
      .addSelect(
        'SUM(CASE WHEN a.malId IS NOT NULL AND a.malId > 0 THEN 1 ELSE 0 END)',
        'with_mal_id',
      )
      .addSelect(
        'SUM(CASE WHEN a.malId IS NULL OR a.malId <= 0 THEN 1 ELSE 0 END)',
        'without_mal_id',
      )
      .addSelect(
        'SUM(CASE WHEN a.anilistId IS NOT NULL AND a.anilistId > 0 THEN 1 ELSE 0 END)',
        'with_anilist_id',
      )
      .addSelect(
        'SUM(CASE WHEN a.anilistId IS NULL OR a.anilistId <= 0 THEN 1 ELSE 0 END)',
        'without_anilist_id',
      )
      .addSelect(
        'SUM(CASE WHEN a.malId IS NOT NULL AND a.malId > 0 AND a.malScore IS NULL THEN 1 ELSE 0 END)',
        'mal_missing_score',
      )
      .addSelect(
        'SUM(CASE WHEN a.anilistId IS NOT NULL AND a.anilistId > 0 AND a.averageScore IS NULL THEN 1 ELSE 0 END)',
        'anilist_missing_score',
      );
    this.applyCatalogFilters(qb, filters);

    const raw = await qb.getRawOne<{
      total: string;
      with_mal_id: string;
      without_mal_id: string;
      with_anilist_id: string;
      without_anilist_id: string;
      mal_missing_score: string;
      anilist_missing_score: string;
    }>();

    const total = Number(raw?.total) || 0;
    const withMal = Number(raw?.with_mal_id) || 0;
    const withoutMal = Number(raw?.without_mal_id) || 0;
    const withAnilist = Number(raw?.with_anilist_id) || 0;
    const withoutAnilist = Number(raw?.without_anilist_id) || 0;
    const malMissingScore = Number(raw?.mal_missing_score) || 0;
    const anilistMissingScore = Number(raw?.anilist_missing_score) || 0;

    const malTargetCount =
      filters.target === 'missing_score' ? malMissingScore : withMal;
    const anilistTargetCount =
      filters.target === 'missing_score' ? anilistMissingScore : withAnilist;

    return {
      total,
      with_mal_id: withMal,
      without_mal_id: withoutMal,
      with_anilist_id: withAnilist,
      without_anilist_id: withoutAnilist,
      mal_missing_score: malMissingScore,
      anilist_missing_score: anilistMissingScore,
      mal_target_count: malTargetCount,
      anilist_target_count: anilistTargetCount,
      mal_eta_seconds: malTargetCount * Math.ceil(MAL_GAP_MS / 1000),
      anilist_eta_seconds:
        Math.ceil(anilistTargetCount / ANILIST_BATCH) *
          Math.ceil(ANILIST_GAP_MS / 1000) +
        Math.ceil(anilistTargetCount / ANILIST_BATCH) * 2,
    };
  }

  private async loadTargets(
    source: ScoreSyncSource,
    filters: ScoreSyncFilters,
  ): Promise<AnimeScoreTarget[]> {
    const qb = this.animeRepo
      .createQueryBuilder('a')
      .select([
        'a.id',
        'a.title',
        'a.titleRomaji',
        'a.malId',
        'a.anilistId',
        'a.malScore',
        'a.averageScore',
        'a.year',
        'a.season',
      ])
      .orderBy('a.title', 'ASC');

    if (source === 'mal') {
      qb.andWhere('a.malId IS NOT NULL AND a.malId > 0');
      if (filters.target === 'missing_score') {
        qb.andWhere('a.malScore IS NULL');
      }
    } else {
      qb.andWhere('a.anilistId IS NOT NULL AND a.anilistId > 0');
      if (filters.target === 'missing_score') {
        qb.andWhere('a.averageScore IS NULL');
      }
    }
    this.applyCatalogFilters(qb, filters);

    const rows = await qb.getMany();
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      titleRomaji: row.titleRomaji,
      externalId: source === 'mal' ? Number(row.malId) : Number(row.anilistId),
      currentScore: source === 'mal' ? row.malScore : row.averageScore,
    }));
  }

  private async loadTargetsByIds(
    source: ScoreSyncSource,
    ids: string[],
  ): Promise<AnimeScoreTarget[]> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return [];
    const rows = await this.animeRepo.find({
      where: { id: In(unique) },
      order: { title: 'ASC' },
    });
    return rows
      .filter((r) =>
        source === 'mal'
          ? r.malId != null && Number(r.malId) > 0
          : r.anilistId != null && Number(r.anilistId) > 0,
      )
      .map((row) => ({
        id: row.id,
        title: row.title,
        titleRomaji: row.titleRomaji,
        externalId:
          source === 'mal' ? Number(row.malId) : Number(row.anilistId),
        currentScore: source === 'mal' ? row.malScore : row.averageScore,
      }));
  }

  private async runJob(job: MutableJob, targets: AnimeScoreTarget[]) {
    this.jobHttpAbort = new AbortController();
    this.lastPersistAt = Date.now();
    try {
      if (job.source === 'mal') {
        await this.runMal(job, targets);
      } else {
        await this.runAnilist(job, targets);
      }
      if (job.cancelRequested) {
        job.status = 'cancelled';
        this.pushLog(
          job,
          'warn',
          'اجرا متوقف شد — ' + job.done + ' از ' + job.total + ' عنوان',
        );
      } else if (job.counts.errors > 0) {
        job.status = 'completed_with_errors';
        this.pushLog(
          job,
          'warn',
          'تمام شد با خطا — به‌روز: ' +
            job.counts.updated +
            ' · بدون تغییر: ' +
            job.counts.unchanged +
            ' · بدون نمره: ' +
            job.counts.no_score +
            ' · خطا: ' +
            job.counts.errors,
        );
      } else {
        job.status = 'completed';
        this.pushLog(
          job,
          'success',
          'تمام شد — به‌روز: ' +
            job.counts.updated +
            ' · بدون تغییر: ' +
            job.counts.unchanged +
            ' · بدون نمره: ' +
            job.counts.no_score,
        );
      }
    } catch (err) {
      job.status = 'failed';
      job.error = translateExternalErrorFa(err);
      this.pushLog(job, 'error', job.error);
    } finally {
      job.current_title = null;
      job.current_title_romaji = null;
      job.finished_at = new Date().toISOString();
      this.jobHttpAbort = null;
      await this.persistRunState(job, true);
    }
  }

  private async maybePeriodicPersist(job: MutableJob): Promise<void> {
    const now = Date.now();
    if (now - this.lastPersistAt < PERIODIC_PERSIST_MS) return;
    this.lastPersistAt = now;
    await this.persistRunState(job, false);
  }

  private async runMal(job: MutableJob, targets: AnimeScoreTarget[]) {
    for (let i = 0; i < targets.length; i += 1) {
      if (job.cancelRequested) break;
      const target = targets[i]!;
      job.current_title = target.title;
      job.current_title_romaji = target.titleRomaji;

      try {
        const score = await fetchMalScoreById(target.externalId, {
          signal: this.jobHttpAbort?.signal,
        });
        if (job.cancelRequested) break;
        await this.applyScore(job, target, score, 'mal');
      } catch (err) {
        if (job.cancelRequested) break;
        if (this.isJobStopError(err)) {
          throw new Error('درخواست به‌طور غیرمنتظره قطع شد');
        }
        // Per user decision: do NOT write AniList score into MAL field when Jikan fails.
        // Leave MAL score unchanged and record an error item for retry.
        const reason = translateExternalErrorFa(err);
        job.counts.errors += 1;
        job.failed_ids.add(target.id);
        this.pushLog(job, 'error', reason, target.id, target.title);
        this.pushAttention(
          job,
          target.id,
          target.title,
          target.titleRomaji,
          'error',
          reason,
          target.externalId,
        );
      }

      job.processed_ids.add(target.id);
      job.done = job.processed_ids.size;
      await this.maybePeriodicPersist(job);
      if (i < targets.length - 1 && !job.cancelRequested) {
        await interruptibleSleep(MAL_GAP_MS, () => job.cancelRequested);
      }
    }
  }

  private async runAnilist(job: MutableJob, targets: AnimeScoreTarget[]) {
    for (let offset = 0; offset < targets.length; offset += ANILIST_BATCH) {
      if (job.cancelRequested) break;
      const chunk = targets.slice(offset, offset + ANILIST_BATCH);
      job.current_title = chunk[0]!.title;
      job.current_title_romaji = chunk[0]!.titleRomaji;

      const handledInChunk = new Set<string>();
      try {
        const rows = await fetchAnilistScoresByIds(
          chunk.map((t) => t.externalId),
          { signal: this.jobHttpAbort?.signal },
        );
        if (job.cancelRequested) break;
        const found = new Map(rows.map((r) => [r.anilist_id, r]));

        for (const target of chunk) {
          if (job.cancelRequested) break;
          job.current_title = target.title;
          job.current_title_romaji = target.titleRomaji;
          const remote = found.get(target.externalId);
          if (!remote) {
            const reason = 'شناسه در منبع پیدا نشد';
            job.counts.errors += 1;
            job.failed_ids.add(target.id);
            this.pushLog(job, 'error', reason, target.id, target.title);
            this.pushAttention(
              job,
              target.id,
              target.title,
              target.titleRomaji,
              'error',
              reason,
              target.externalId,
            );
          } else {
            await this.applyScore(job, target, remote.average_score, 'anilist');
          }
          handledInChunk.add(target.id);
          job.processed_ids.add(target.id);
          job.done = job.processed_ids.size;
        }
      } catch (err) {
        if (job.cancelRequested) break;
        if (this.isJobStopError(err)) {
          throw new Error('درخواست به‌طور غیرمنتظره قطع شد');
        }
        const reason = translateExternalErrorFa(err);
        for (const target of chunk) {
          if (job.cancelRequested) break;
          if (handledInChunk.has(target.id)) continue;
          job.counts.errors += 1;
          job.failed_ids.add(target.id);
          this.pushLog(job, 'error', reason, target.id, target.title);
          this.pushAttention(
            job,
            target.id,
            target.title,
            target.titleRomaji,
            'error',
            reason,
            target.externalId,
          );
          handledInChunk.add(target.id);
          job.processed_ids.add(target.id);
          job.done = job.processed_ids.size;
        }
      }

      await this.maybePeriodicPersist(job);
      if (offset + ANILIST_BATCH < targets.length && !job.cancelRequested) {
        await interruptibleSleep(ANILIST_GAP_MS, () => job.cancelRequested);
      }
    }
  }

  private async applyScore(
    job: MutableJob,
    target: AnimeScoreTarget,
    score: number | null,
    source: ScoreSyncSource,
  ) {
    const previous = parseScore(target.currentScore);

    if (score == null) {
      job.counts.no_score += 1;
      const reason =
        previous != null
          ? 'نمرهٔ قبلی حفظ شد: ' + previous
          : 'هنوز نمره‌ای ثبت نشده است';
      this.pushLog(
        job,
        'warn',
        'منبع نمره‌ای برنگرداند؛ ' + reason,
        target.id,
        target.title,
      );
      this.pushAttention(
        job,
        target.id,
        target.title,
        target.titleRomaji,
        'no_score',
        reason,
        target.externalId,
      );
      return;
    }

    if (scoresEqual(previous, score)) {
      job.counts.unchanged += 1;
      return;
    }

    const patch =
      source === 'mal'
        ? { malScore: String(score) }
        : { averageScore: String(score) };
    await this.animeRepo.update({ id: target.id }, patch);
    job.counts.updated += 1;
    this.pushLog(
      job,
      'success',
      previous == null
        ? 'نخستین نمره ثبت شد: ' + score
        : 'نمره از ' + previous + ' به ' + score + ' تغییر کرد',
      target.id,
      target.title,
    );
    this.pushChange(job, {
      anime_id: target.id,
      title: target.title,
      title_romaji: target.titleRomaji,
      from: previous,
      to: score,
    });
  }

  private pushLog(
    job: MutableJob,
    level: ScoreSyncLogLevel,
    message: string,
    animeId?: string,
    title?: string,
  ) {
    job.logs_total += 1;
    job.logs.push({
      at: new Date().toISOString(),
      level,
      anime_id: animeId,
      title,
      message,
    });
    if (job.logs.length > MAX_LOGS) {
      job.logs.splice(0, job.logs.length - MAX_LOGS);
    }
  }

  private pushAttention(
    job: MutableJob,
    animeId: string,
    title: string,
    titleRomaji: string | null,
    kind: ScoreSyncAttentionKind,
    reason: string,
    externalId: number | null,
  ) {
    if (job.attention.length >= MAX_ATTENTION) return;
    if (
      job.attention.some(
        (item) => item.anime_id === animeId && item.kind === kind,
      )
    ) {
      return;
    }
    job.attention.push({
      anime_id: animeId,
      title,
      title_romaji: titleRomaji,
      kind,
      reason,
      external_id: externalId,
    });
  }

  private pushChange(job: MutableJob, change: ScoreSyncChangeItem) {
    job.changes_total += 1;
    if (job.changes.length < MAX_STORED_CHANGES) {
      job.changes.push(change);
    }
    const deltaRank = (c: ScoreSyncChangeItem) =>
      c.from == null ? 100 + c.to : Math.abs(c.to - c.from);
    job.top_changes.push(change);
    job.top_changes.sort((a, b) => deltaRank(b) - deltaRank(a));
    if (job.top_changes.length > MAX_TOP_CHANGES) {
      job.top_changes.length = MAX_TOP_CHANGES;
    }
  }

  private buildSummaryFromJob(job: MutableJob): ScoreSyncRunSummary {
    const startMs = Date.parse(job.started_at);
    const endMs = job.finished_at ? Date.parse(job.finished_at) : Date.now();
    const remainingCount = Math.max(0, job.total - job.processed_ids.size);
    return {
      id: job.id,
      source: job.source,
      status: job.status,
      started_at: job.started_at,
      finished_at: job.finished_at,
      duration_seconds: Math.max(0, Math.round((endMs - startMs) / 1000)),
      total: job.total,
      done: job.done,
      filters: { ...job.filters },
      counts: { ...job.counts },
      failed_count: job.failed_ids.size,
      remaining_count: remainingCount,
      error: job.error,
      has_logs: job.logs.length > 0,
      retry_of: job.retry_of,
      retry_mode: job.retry_mode,
    };
  }

  private buildDetailFromJob(job: MutableJob): ScoreSyncRunDetail {
    const summary = this.buildSummaryFromJob(job);
    const remainingIds = job.all_target_ids.filter(
      (id) => !job.processed_ids.has(id),
    );
    return {
      ...summary,
      logs: [...job.logs],
      changes: [...job.changes],
      changes_total: job.changes_total,
      attention: [...job.attention],
      failed_ids: [...job.failed_ids],
      remaining_ids: remainingIds,
    };
  }

  private async loadActiveOrStoredDetail(
    runId: string,
  ): Promise<ScoreSyncRunDetail | null> {
    if (this.currentJob && this.currentJob.id === runId) {
      return this.buildDetailFromJob(this.currentJob);
    }
    return this.readRunDetail(runId);
  }

  private async saveSetting(key: string, value: string): Promise<void> {
    await this.settingsRepo.save({
      key,
      value,
      updatedAt: new Date(),
    });
  }

  private async readRunDetail(
    runId: string,
  ): Promise<ScoreSyncRunDetail | null> {
    const row = await this.settingsRepo.findOne({
      where: { key: RUN_KEY_PREFIX + runId },
    });
    if (!row?.value) return null;
    try {
      const parsed = JSON.parse(row.value) as ScoreSyncRunDetail;
      if (!parsed?.id) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private async readHistorySummaries(): Promise<ScoreSyncRunSummary[]> {
    const row = await this.settingsRepo.findOne({
      where: { key: HISTORY_KEY },
    });
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value) as ScoreSyncRunSummary[];
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fall through to legacy migration
      }
    }
    // Migrate legacy last runs if history is empty
    const [mal, ani] = await Promise.all([
      this.readLastRun('mal'),
      this.readLastRun('anilist'),
    ]);
    const seeded: ScoreSyncRunSummary[] = [];
    for (const lr of [mal, ani]) {
      if (!lr) continue;
      seeded.push({
        id: lr.id ?? 'legacy-' + lr.source + '-' + Date.parse(lr.finished_at),
        source: lr.source,
        status: lr.status,
        started_at: lr.started_at ?? lr.finished_at,
        finished_at: lr.finished_at,
        duration_seconds: 0,
        total: lr.total,
        done: lr.done,
        filters: lr.filters ?? emptyFilters(),
        counts: lr.counts,
        failed_count: lr.counts.errors,
        remaining_count: Math.max(0, lr.total - lr.done),
        error: null,
        has_logs: false,
      });
    }
    seeded.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
    return seeded;
  }

  private async readLastRun(
    source: ScoreSyncSource,
  ): Promise<ScoreSyncLastRun | null> {
    const row = await this.settingsRepo.findOne({
      where: { key: SETTING_KEYS[source] },
    });
    if (!row?.value) return null;
    try {
      const parsed = JSON.parse(row.value) as ScoreSyncLastRun;
      if (!parsed?.finished_at || parsed.source !== source) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private async persistRunState(
    job: MutableJob,
    isFinal: boolean,
  ): Promise<void> {
    try {
      const detail = this.buildDetailFromJob(job);
      const {
        logs,
        changes,
        changes_total,
        attention,
        failed_ids,
        remaining_ids,
        ...summary
      } = detail;
      void logs;
      void changes;
      void changes_total;
      void attention;
      void failed_ids;
      void remaining_ids;

      await this.saveSetting(RUN_KEY_PREFIX + job.id, JSON.stringify(detail));

      const history = await this.readHistorySummaries();
      const idx = history.findIndex((h) => h.id === job.id);
      if (idx >= 0) history[idx] = summary;
      else history.unshift(summary);

      // Keep last MAX_HISTORY_PER_SOURCE per source and prune older run details
      const kept: ScoreSyncRunSummary[] = [];
      const removedIds: string[] = [];
      const countsBySource: Record<ScoreSyncSource, number> = {
        mal: 0,
        anilist: 0,
      };
      history.sort(
        (a, b) => Date.parse(b.started_at) - Date.parse(a.started_at),
      );
      for (const item of history) {
        if (countsBySource[item.source] < MAX_HISTORY_PER_SOURCE) {
          countsBySource[item.source] += 1;
          kept.push(item);
        } else {
          removedIds.push(item.id);
        }
      }

      await this.saveSetting(HISTORY_KEY, JSON.stringify(kept));
      if (
        removedIds.length > 0 &&
        typeof this.settingsRepo.delete === 'function'
      ) {
        await this.settingsRepo.delete({
          key: In(removedIds.map((id) => RUN_KEY_PREFIX + id)),
        });
      }

      if (isFinal && job.status !== 'running' && job.status !== 'cancelling') {
        const lastRun: ScoreSyncLastRun = {
          id: job.id,
          source: job.source,
          started_at: job.started_at,
          finished_at: job.finished_at ?? new Date().toISOString(),
          status: job.status,
          total: job.total,
          done: job.done,
          filters: { ...job.filters },
          counts: { ...job.counts },
          top_changes: [...job.top_changes],
          attention: job.attention.slice(0, 40),
        };
        await this.saveSetting(
          SETTING_KEYS[job.source],
          JSON.stringify(lastRun),
        );
      }
      job.persistence_warning = null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error('Failed to persist score-sync state: ' + msg);
      job.persistence_warning = 'ذخیرهٔ سابقهٔ اجرا با خطا مواجه شد';
    }
  }
}
