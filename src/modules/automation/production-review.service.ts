import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import {
  Anime,
  AnimeEpisode,
  AutomationJob,
  AutomationJobEvent,
} from '../../entities';
import { recordEpisodePublication } from '../anime-admin/episode-publication';
import { NotificationsAdminService } from '../notifications-admin/notifications-admin.service';

export type Review = {
  id: string;
  phase: 'preview' | 'ready' | 'approved' | 'published' | 'rejected' | 'manual';
  caption?: string;
  poster?: { media_id: string; mime_type?: string };
  previewId?: number;
  photoId?: string;
  testChannel?: string;
  channel?: string;
  messageId?: number;
  actor?: string;
  sentTo?: string[];
  lease?: number;
  notification?: string;
};
const read = (j: AutomationJob) =>
  j.progress?.publication as Review | undefined;
const numeric = (id: unknown) => Number.isSafeInteger(id) && Number(id) > 0;
const test = (j: AutomationJob) => j.idempotencyKey.startsWith('test:');
const channel = (id: string) => /^-100[1-9]\d+$/.test(id);
export type ReviewAction = 'approve' | 'reject' | 'manual';

@Injectable()
export class ProductionReviewService {
  constructor(
    private db: DataSource,
    private config: ConfigService,
    private notify: NotificationsAdminService,
  ) {}
  private setting(name: string) {
    return String(this.config.get(name) || '').trim();
  }
  private targets() {
    const worker = this.setting('PREMIUM_PUBLISH_WORKER');
    const main = this.setting('PREMIUM_PUBLISH_CHANNEL');
    const preview = this.setting('PREMIUM_TEST_CHANNEL');
    if (!worker || !channel(main) || !channel(preview) || main === preview)
      throw new ForbiddenException(
        'Configure distinct premium channels and worker',
      );
    return { worker, main, preview };
  }
  checkWorker(secret: string) {
    const expected = this.setting('SHIORI_WORKER_REVIEW_SECRET');
    if (
      expected.length < 32 ||
      expected !== secret ||
      expected === this.setting('SHIORI_REVIEW_SECRET')
    )
      throw new ForbiddenException();
  }
  isReviewer(actor: string) {
    const allowed = this.setting('SHIORI_REVIEWER_IDS').split(/[,;\s]+/);
    return /^[1-9]\d*$/.test(actor) && allowed.includes(actor);
  }

  requireReviewer(actor: string) {
    if (!this.isReviewer(actor)) {
      throw new ForbiddenException('Publication reviewer permission required');
    }
  }

  checkBot(secret: string, actor: string) {
    const expected = this.setting('SHIORI_REVIEW_SECRET');
    if (expected.length < 32 || expected !== secret)
      throw new ForbiddenException();
    this.requireReviewer(actor);
  }
  private async locked<T>(
    id: string,
    fn: (m: EntityManager, j: AutomationJob, r?: Review) => Promise<T>,
  ) {
    return this.db.transaction(async (m) => {
      const job = await m.findOne(AutomationJob, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!job) throw new NotFoundException();
      return fn(m, job, read(job));
    });
  }
  private async save(
    m: EntityManager,
    j: AutomationJob,
    r: Review,
    state: AutomationJob['state'],
    message: string,
  ) {
    const fromState = j.state;
    j.state = state;
    j.progress = { ...j.progress, publication: r };
    await m.save(j);
    await m.save(
      m.create(AutomationJobEvent, {
        jobId: j.id,
        fromState,
        toState: state,
        message,
        meta: { review: r.id, actor: r.actor },
      }),
    );
    return { ok: true, phase: r.phase };
  }

  // A short lease prevents overlapping polls. The designated worker persists intent before Telegram sends.
  async claim(worker: string) {
    const target = this.targets();
    if (worker !== target.worker) throw new ForbiddenException();
    return this.db.transaction(async (m) => {
      const j = await m
        .createQueryBuilder(AutomationJob, 'j')
        .where("j.idempotency_key NOT LIKE 'test:%' AND j.draft_id IS NULL")
        .andWhere(
          "((j.state='DRAFT_QUEUED' AND j.progress->'publication'->>'phase'='preview') OR (j.state='AWAITING_APPROVAL' AND j.progress->'publication'->>'phase'='approved'))",
        )
        .andWhere(
          "COALESCE((j.progress->'publication'->>'lease')::bigint,0)<=:now",
          { now: Date.now() },
        )
        .orderBy('j.updatedAt', 'ASC')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!j) return { item: null };
      const r = read(j)!;
      if (
        r.phase === 'approved' &&
        (r.channel !== target.main || r.testChannel !== target.preview)
      )
        throw new ConflictException('Destination changed');
      j.progress = {
        ...j.progress,
        publication: { ...r, lease: Date.now() + 120000 },
      };
      await m.save(j);
      return {
        item: {
          job_id: j.id,
          anime_id: j.animeId,
          review_id: r.id,
          phase: r.phase,
          test_mode: false,
          worker,
          caption: r.caption,
          poster: r.poster,
          photo_id: r.photoId,
          preview_id: r.previewId,
          test_channel: target.preview,
          channel_id: target.main,
        },
      };
    });
  }

  async delivered(
    id: string,
    b: {
      worker: string;
      review_id: string;
      phase: string;
      channel_id: string;
      message_id: number;
      photo_id: string;
    },
  ) {
    const target = this.targets();
    if (
      b.worker !== target.worker ||
      !numeric(b.message_id) ||
      !/^-?\d+$/.test(String(b.photo_id))
    )
      throw new BadRequestException('Bad receipt');
    const result = await this.locked(id, async (m, j, r) => {
      if (
        !r ||
        test(j) ||
        r.id !== b.review_id ||
        r.phase !== b.phase ||
        !r.lease ||
        j.draftId
      )
        throw new ConflictException('Stale receipt');
      if (
        r.phase === 'preview' &&
        j.state === 'DRAFT_QUEUED' &&
        b.channel_id === target.preview
      ) {
        await this.save(
          m,
          j,
          {
            ...r,
            phase: 'ready',
            lease: 0,
            testChannel: target.preview,
            channel: target.main,
            previewId: b.message_id,
            photoId: String(b.photo_id),
          },
          'AWAITING_APPROVAL',
          'پیش‌نمایش خصوصی تأیید شد',
        );
        return null;
      }
      if (
        r.phase !== 'approved' ||
        j.state !== 'AWAITING_APPROVAL' ||
        r.channel !== target.main ||
        b.channel_id !== target.main ||
        String(b.photo_id) !== r.photoId
      )
        throw new ConflictException('Wrong destination or photo');
      await this.save(
        m,
        j,
        {
          ...r,
          phase: 'published',
          messageId: b.message_id,
          notification: 'pending',
        },
        'PUBLISHED',
        'انتشار در کانال اصلی تأیید شد',
      );
      return {
        animeId: j.animeId,
        episodeNumber: Number(j.episodeNumber),
        actor: r.actor!,
      };
    });
    if (result) {
      let status = 'sent';
      try {
        await this.notify.notifyEpisodeRelease(
          {
            animeId: result.animeId,
            episodeNumber: result.episodeNumber,
            forceResend: false,
          },
          result.actor,
          'automation',
        );
      } catch {
        status = 'failed';
      }
      await this.locked(id, async (m, j, r) => {
        if (r?.phase === 'published' && r.id === b.review_id) {
          await this.save(
            m,
            j,
            { ...r, notification: status },
            'PUBLISHED',
            status === 'failed'
              ? 'اعلان ناموفق، ارسال پست تکرار نشود'
              : 'درخواست اعلان پردازش شد',
          );
        }
      });
    }
    return { ok: true };
  }

  async inbox(actor: string) {
    const jobs = await this.db
      .getRepository(AutomationJob)
      .createQueryBuilder('j')
      .innerJoinAndSelect('j.anime', 'a')
      .where(
        "j.state='AWAITING_APPROVAL' AND j.idempotency_key NOT LIKE 'test:%'",
      )
      .andWhere("j.progress->'publication'->>'phase'='ready'")
      .andWhere(
        "NOT (COALESCE(j.progress->'publication'->'sentTo','[]'::jsonb) @> CAST(:recipient AS jsonb))",
        { recipient: JSON.stringify([actor]) },
      )
      .orderBy('j.updatedAt', 'ASC')
      .take(5)
      .getMany();
    return {
      items: jobs.map((j) => {
        const r = read(j)!;
        return {
          id: j.id,
          review: r.id,
          title: j.anime.title,
          episode: Number(j.episodeNumber),
          source: r.testChannel,
          message: r.previewId,
          preview:
            'https://t.me/c/' + r.testChannel!.slice(4) + '/' + r.previewId,
          channel: r.channel,
        };
      }),
    };
  }
  async received(id: string, review: string, actor: string) {
    return this.locked(id, async (m, j, r) => {
      if (!r || r.id !== review || r.phase !== 'ready' || test(j))
        throw new ConflictException();
      j.progress = {
        ...j.progress,
        publication: {
          ...r,
          sentTo: [...new Set([...(r.sentTo || []), actor])],
        },
      };
      await m.save(j);
      return { ok: true };
    });
  }

  async botDecision(review: string, action: ReviewAction, actor: string) {
    const job = await this.db
      .getRepository(AutomationJob)
      .createQueryBuilder('j')
      .where(
        "j.progress->'publication'->>'id'=:review AND j.idempotency_key NOT LIKE 'test:%'",
        { review },
      )
      .getOne();
    if (!job) throw new NotFoundException();
    return this.decide(job.id, review, action, actor);
  }

  async decide(
    id: string,
    review: string,
    action: ReviewAction,
    actor: string,
  ) {
    this.requireReviewer(actor);
    if (!['approve', 'reject', 'manual'].includes(action) || !actor)
      throw new BadRequestException();
    return this.locked(id, async (m, j, r) => {
      const isTest = test(j);
      if (isTest) {
        // Acknowledge the existing external post only. Never promote a test artifact.
        if (
          action !== 'manual' ||
          j.state !== 'TEST_COMPLETED' ||
          review !== j.id
        )
          throw new ForbiddenException();
        if (r?.phase === 'manual') return { ok: true, phase: 'manual' };
      } else if (
        !r ||
        r.id !== review ||
        r.phase !== 'ready' ||
        j.state !== 'AWAITING_APPROVAL' ||
        j.draftId
      ) {
        throw new ConflictException('Review no longer pending');
      }
      if (action === 'reject' && r)
        return this.save(
          m,
          j,
          { ...r, phase: 'rejected', actor },
          'CANCELLED',
          'رد پیش‌نمایش توسط مدیر',
        );
      const animeId = j.animeId,
        episodeNumber = Number(j.episodeNumber);
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        'publication:' + animeId + ':' + episodeNumber,
      ]);
      const other = await m
        .createQueryBuilder(AutomationJob, 'j')
        .where(
          'j.anime_id=:animeId AND j.episode_number=:episodeNumber AND j.id<>:id',
          { animeId, episodeNumber, id },
        )
        .andWhere(
          "(j.state='PUBLISHED' OR j.progress->'publication'->>'phase' IN ('approved','manual','published'))",
        )
        .getOne();
      if (other)
        throw new ConflictException('Episode already published or approved');
      // A manual post may point to a free or hardsub entry. Never replace
      // its link or create a second entry just because the archive is softsub.
      const types =
        action === 'manual' ? ['softsub', 'hardsub', 'free'] : ['softsub'];
      const episodes = await m
        .createQueryBuilder(AnimeEpisode, 'ep')
        .where({ animeId, episodeNumber })
        .andWhere('ep.videoFileType IN (:...types)', { types })
        .orderBy('ep.id', 'ASC')
        .setLock('pessimistic_write')
        .getMany();
      const linked = episodes.find((row) => row.downloadLink?.trim());
      const ep =
        linked ?? episodes.find((row) => row.videoFileType === 'softsub');
      if (isTest && !linked)
        throw new ConflictException('Register the real episode first');
      if (!isTest && (action !== 'manual' || !linked)) {
        if (
          !j.downloadLink ||
          !j.archiveFileKey ||
          !j.downloadLink.endsWith('get_' + j.archiveFileKey)
        )
          throw new ConflictException('Invalid archive link');
        if (action === 'approve') {
          const targets = this.targets();
          if (
            !r?.previewId ||
            !r.photoId ||
            r.channel !== targets.main ||
            r.testChannel !== targets.preview ||
            (ep?.downloadLink && ep.downloadLink !== j.downloadLink)
          )
            throw new ConflictException(
              'Verify preview, destination and existing episode',
            );
        }
        if (!ep?.downloadLink) {
          await m.save(
            m.create(AnimeEpisode, {
              ...ep,
              animeId,
              episodeNumber,
              videoFileType: 'softsub',
              downloadLink: j.downloadLink,
            }),
          );
          await recordEpisodePublication(m.getRepository(Anime), animeId);
        }
      }
      if (action === 'manual')
        return this.save(
          m,
          j,
          { ...r, id: review, phase: 'manual', actor },
          isTest ? 'TEST_COMPLETED' : 'PUBLISHED',
          'قبلاً دستی منتشر شده · بدون ارسال پست و اعلان',
        );
      return this.save(
        m,
        j,
        { ...r!, phase: 'approved', actor, lease: 0 },
        'AWAITING_APPROVAL',
        'تأیید مدیر برای انتشار و اعلان',
      );
    });
  }
}
