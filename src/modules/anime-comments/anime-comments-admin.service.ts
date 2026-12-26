import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  Anime,
  AnimeComment,
  type AnimeCommentModerationStatus,
  AnimeCommentReport,
  TelegramUser,
} from '../../entities';
import { ListAnimeCommentsAdminQueryDto } from './anime-comments-admin.dto';
import { AnimeCommentsService } from './anime-comments.service';

import { createHash } from 'node:crypto';

function reportSample(report: AnimeCommentReport) {
  return {
    id: report.id,
    reason: report.reason,
    reporter_telegram_user_id: String(report.telegramUserId),
    created_at: report.createdAt.toISOString(),
  };
}

export function reportVersion(body: string, ids: string[]) {
  return createHash('sha256').update(JSON.stringify([body, ids.slice().sort()])).digest('hex');
}

export type AnimeCommentReportAdminItem = {
  report_version: string;
  comment_id: string;
  body: string;
  created_at: string;
  report_count: number;
  last_report_at: string;
  anime: { id: string; slug: string | null; title: string };
  author: {
    telegram_user_id: string;
    display_name: string;
    photo_url: string | null;
  };
  sample_reports: Array<{
    id: string;
    reason: string | null;
    reporter_telegram_user_id: string;
    created_at: string;
  }>;
};

@Injectable()
export class AnimeCommentsAdminService {
  constructor(
    @InjectRepository(AnimeComment)
    private readonly commentsRepo: Repository<AnimeComment>,
    @InjectRepository(AnimeCommentReport)
    private readonly reportsRepo: Repository<AnimeCommentReport>,
    @InjectRepository(Anime)
    private readonly animeRepo: Repository<Anime>,
    @InjectRepository(TelegramUser)
    private readonly usersRepo: Repository<TelegramUser>,
    private readonly commentsService: AnimeCommentsService,
  ) {}

  async getPendingReportedCommentCount() {
    const rows = await this.reportsRepo.manager.query<{ pending: number; oldest: Date | null }[]>(
      `
      SELECT COUNT(DISTINCT r.comment_id)::int AS pending, MIN(r.created_at) AS oldest
      FROM anime_comment_reports r
      INNER JOIN anime_comments c ON c.id = r.comment_id AND c.is_deleted = false
      `,
    );
    return { pending: rows[0]?.pending ?? 0, oldest: rows[0]?.oldest ?? null };
  }

  async reportReasons(commentId: string, version: string, offset: number) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new BadRequestException('Invalid offset');
    return this.commentsRepo.manager.transaction('REPEATABLE READ', async manager => {
      const comment = await manager.findOneBy(AnimeComment, { id: commentId, isDeleted: false });
      if (!comment) throw new NotFoundException('نظر در دسترس نیست');
      const reports = await manager.find(AnimeCommentReport, {
        where: { commentId }, select: { id: true },
      });
      if (!reports.length || version !== reportVersion(comment.body, reports.map(r => r.id))) {
        throw new ConflictException('گزارش‌ها تغییر کرده‌اند');
      }
      const rows = await manager.find(AnimeCommentReport, {
        where: { commentId }, order: { createdAt: 'DESC', id: 'DESC' },
        skip: offset, take: 20,
      });
      return { total: reports.length, items: rows.map(reportSample) };
    });
  }

  async listReportedComments(page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const offset = (safePage - 1) * safeLimit;

    const countRows = await this.reportsRepo.manager.query<{ total: number }[]>(
      `
      SELECT COUNT(DISTINCT r.comment_id)::int AS total
      FROM anime_comment_reports r
      INNER JOIN anime_comments c ON c.id = r.comment_id AND c.is_deleted = false
      `,
    );
    const total = countRows[0]?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    const ranked = await this.reportsRepo.manager.query<
      Array<{
        comment_id: string;
        report_count: number;
        last_report_at: Date;
      }>
    >(
      `
      SELECT r.comment_id AS comment_id,
             COUNT(*)::int AS report_count,
             MAX(r.created_at) AS last_report_at
      FROM anime_comment_reports r
      INNER JOIN anime_comments c ON c.id = r.comment_id AND c.is_deleted = false
      GROUP BY r.comment_id
      ORDER BY report_count DESC, last_report_at DESC, r.comment_id
      LIMIT $1 OFFSET $2
      `,
      [safeLimit, offset],
    );

    if (ranked.length === 0) {
      return {
        items: [] as AnimeCommentReportAdminItem[],
        total,
        page: safePage,
        limit: safeLimit,
        totalPages,
      };
    }

    const commentIds = ranked.map((r) => r.comment_id);
    const comments = await this.commentsRepo.find({
      where: { id: In(commentIds) },
    });
    const commentById = new Map(comments.map((c) => [c.id, c]));

    const animeIds = [...new Set(comments.map((c) => c.animeId))];
    const animes =
      animeIds.length > 0
        ? await this.animeRepo.find({ where: { id: In(animeIds) } })
        : [];
    const animeById = new Map(animes.map((a) => [a.id, a]));

    const authorIds = [
      ...new Set(comments.map((c) => String(c.telegramUserId))),
    ];
    const users =
      authorIds.length > 0
        ? await this.usersRepo.find({
            where: { telegramUserId: In(authorIds) },
          })
        : [];
    const userById = new Map(users.map((u) => [String(u.telegramUserId), u]));

    const reportRows = await this.reportsRepo.find({
      where: { commentId: In(commentIds) },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    const samplesByComment = new Map<
      string,
      AnimeCommentReportAdminItem['sample_reports']
    >();
    const ids = new Map<string, string[]>();
    for (const report of reportRows) {
      if (!ids.has(report.commentId)) ids.set(report.commentId, []);
      ids.get(report.commentId)!.push(report.id);
      const list = samplesByComment.get(report.commentId) ?? [];
      if (list.length < 5) {
        list.push(reportSample(report));
        samplesByComment.set(report.commentId, list);
      }
    }

    const items: AnimeCommentReportAdminItem[] = [];
    for (const row of ranked) {
      const comment = commentById.get(row.comment_id);
      const reportIds = ids.get(row.comment_id);
      const samples = samplesByComment.get(row.comment_id);
      if (!comment || !reportIds || !samples?.length) continue;
      const anime = animeById.get(comment.animeId);
      const user = userById.get(String(comment.telegramUserId));
      items.push({
        comment_id: comment.id,
        report_version: reportVersion(comment.body, reportIds),
        body: comment.body,
        created_at: comment.createdAt.toISOString(),
        report_count: reportIds.length,
        last_report_at: samples[0].created_at,
        anime: {
          id: comment.animeId,
          slug: anime?.slug ?? null,
          title: anime?.title ?? '—',
        },
        author: {
          telegram_user_id: String(comment.telegramUserId),
          display_name:
            user?.socialDisplayName?.trim() ||
            user?.firstName?.trim() ||
            user?.username?.trim() ||
            'کاربر',
          photo_url: user?.photoUrl?.trim() || null,
        },
        sample_reports: samples,
      });
    }

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
    };
  }

  async removeComment(commentId: string) {
    const id = String(commentId ?? '').trim();
    await this.commentsRepo.manager.transaction(async (manager) => {
      const result = await manager.update(AnimeComment, { id }, { isDeleted: true });
      if (!result.affected) throw new NotFoundException('Comment not found');
      await manager.delete(AnimeCommentReport, { commentId: id });
    });
    return { ok: true as const };
  }

  async dismissReviewed(commentId: string, version: string) {
    return this.commentsRepo.manager.transaction(async (manager) => {
      const comment = await manager.findOne(AnimeComment, {
        where: { id: commentId, isDeleted: false },
        lock: { mode: 'pessimistic_write' },
      });
      const reports = await manager.find(AnimeCommentReport, {
        where: { commentId },
        select: { id: true },
      });
      const ids = reports.map((r) => r.id);
      const conflict = new ConflictException('نظر یا گزارش‌های آن تغییر کرده‌اند');
      if (!comment || !ids.length || version !== reportVersion(comment.body, ids)) {
        throw conflict;
      }
      // Preserve any reports inserted after the read.
      const result = await manager.delete(AnimeCommentReport, { commentId, id: In(ids) });
      if (result.affected !== ids.length) throw conflict;
      return { ok: true as const };
    });
  }

  async dismissReports(commentId: string) {
    const id = String(commentId ?? '').trim();
    const comment = await this.commentsRepo.findOne({ where: { id } });
    if (!comment) throw new NotFoundException('Comment not found');
    await this.reportsRepo.delete({ commentId: id });
    return { ok: true as const };
  }

  async getPendingModerationCount() {
    const [row] = await this.commentsRepo.manager.query<{ pending: number; oldest: Date | null }[]>(
      `SELECT COUNT(*)::int AS pending, MIN(created_at) AS oldest
       FROM anime_comments WHERE moderation_status = 'pending' AND is_deleted = false`,
    );
    return row;
  }

  async listForModeration(query: ListAnimeCommentsAdminQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const status = query.status ?? 'pending';
    const search = query.search?.trim() ?? '';

    const qb = this.commentsRepo
      .createQueryBuilder('c')
      .innerJoin(Anime, 'a', 'a.id = c.anime_id')
      .where('c.is_deleted = false');

    if (status !== 'all') {
      qb.andWhere('c.moderation_status = :status', { status });
    }
    if (search) {
      qb.andWhere(
        `(c.body ILIKE :q OR a.title ILIKE :q OR CAST(c.telegram_user_id AS text) = :exact)`,
        { q: `%${search}%`, exact: search },
      );
    }
    qb.orderBy('c.created_at', 'DESC');

    const [rows, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const animeIds = [...new Set(rows.map((r) => r.animeId))];
    const animes =
      animeIds.length > 0
        ? await this.animeRepo.find({ where: { id: In(animeIds) } })
        : [];
    const animeTitleById = new Map(
      animes.map((a) => [a.id, a.title?.trim() || '—']),
    );

    const summaryRows = await this.commentsRepo
      .createQueryBuilder('c')
      .select('c.moderation_status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('c.is_deleted = false')
      .groupBy('c.moderation_status')
      .getRawMany<{ status: AnimeCommentModerationStatus; count: string }>();

    const summary = { pending: 0, approved: 0, rejected: 0 };
    for (const row of summaryRows) {
      const n = Number(row.count) || 0;
      if (row.status === 'pending') summary.pending = n;
      else if (row.status === 'approved') summary.approved = n;
      else if (row.status === 'rejected') summary.rejected = n;
    }

    const authorIds = [...new Set(rows.map((r) => String(r.telegramUserId)))];
    const users =
      authorIds.length > 0
        ? await this.usersRepo.find({
            where: { telegramUserId: In(authorIds) },
          })
        : [];
    const userById = new Map(users.map((u) => [String(u.telegramUserId), u]));

    const items = rows.map((row) => {
      const user = userById.get(String(row.telegramUserId));
      return {
        id: row.id,
        anime_id: row.animeId,
        anime_title: animeTitleById.get(row.animeId) ?? '—',
        parent_id: row.parentId,
        body: row.body,
        moderation_status: row.moderationStatus,
        created_at: row.createdAt.toISOString(),
        author: {
          telegram_user_id: String(row.telegramUserId),
          display_name:
            user?.socialDisplayName?.trim() ||
            user?.firstName?.trim() ||
            user?.username?.trim() ||
            'کاربر',
          username: user?.username?.trim() || null,
          photo_url: user?.photoUrl?.trim() || null,
        },
      };
    });

    return { items, total, page, limit, summary };
  }

  async moderateComment(
    commentId: string,
    status: 'approved' | 'rejected',
  ): Promise<{ ok: true; moderation_status: AnimeCommentModerationStatus }> {
    const id = String(commentId ?? '').trim();
    const result = await this.commentsRepo.update(
      { id, isDeleted: false, moderationStatus: 'pending' },
      { moderationStatus: status, moderatedAt: new Date() },
    );
    if (result.affected !== 1) {
      throw new ConflictException('نظر دیگر در صف بررسی نیست');
    }
    if (status === 'approved') {
      void this.commentsService
        .deliverPublishNotificationsForComment(id)
        .catch(() => undefined);
    }
    return { ok: true, moderation_status: status };
  }
}
