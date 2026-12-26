import { DataSource, EntitySchema } from 'typeorm';
import { AutomationService } from '../automation/automation.service';
import { AnimeCommentsAdminService } from '../anime-comments/anime-comments-admin.service';
import { SupportTicketsService } from '../support-tickets/support-tickets.service';
import { PortalAdminNavService } from './portal-admin-nav.service';

// Local opt-in. All fixture tables are temporary and belong to one connection.
(process.env.SHIORI_AGE_PG_TEST === '1' ? it : it.skip)(
  'uses the whole queue, current transitions and unanswered messages',
  async () => {
    const anime = new EntitySchema({
      name: 'AgeAnime', tableName: 'age_anime', columns: {
        id: { type: Number, primary: true }, title: { type: String }, slug: { type: String },
      },
    });
    const submissions = new EntitySchema<{ id: number; status: string; createdAt: Date; anime: object }>({
      name: 'AgeSubmission', tableName: 'subtitle_submissions',
      columns: {
        id: { type: Number, primary: true }, status: { type: String },
        createdAt: { name: 'created_at', type: 'timestamptz' },
      },
      relations: {
        anime: { type: 'many-to-one', target: 'AgeAnime', joinColumn: { name: 'anime_id' } },
      },
    });
    const db = await new DataSource({
      type: 'postgres', url: 'postgres://postgres@127.0.0.1:55496/shiori_age_test',
      entities: [anime, submissions],
    }).initialize();
    const runner = db.createQueryRunner();
    const manager = runner.manager;
    try {
      await runner.query(`
        SET TIME ZONE 'UTC';
        CREATE TEMP TABLE automation_jobs(id int, state text);
        CREATE TEMP TABLE automation_job_events(id serial, job_id int, from_state text, to_state text, created_at timestamptz);
        CREATE TEMP TABLE anime_comments(id int, is_deleted boolean, moderation_status text, created_at timestamptz);
        CREATE TEMP TABLE anime_comment_reports(comment_id int, created_at timestamptz);
        CREATE TEMP TABLE support_tickets(id int, status text, updated_at timestamptz);
        CREATE TEMP TABLE support_ticket_messages(ticket_id int, author_role text, created_at timestamptz);
        CREATE TEMP TABLE age_anime(id int, title text, slug text);
        CREATE TEMP TABLE subtitle_submissions(id int, status text, created_at timestamptz, anime_id int);
      `);
      const automate = Object.assign(Object.create(AutomationService.prototype), {
        jobRepo: { manager, count: async () => 0, createQueryBuilder: () => ({
          where() { return this; }, andWhere() { return this; }, getCount: async () => 0,
        }) },
        configRepo: { find: async () => [] }, subRepo: manager.getRepository(submissions),
      }) as AutomationService;
      const nav = new PortalAdminNavService(
        Object.assign(Object.create(SupportTicketsService.prototype), { ticketRepo: { manager } }),
        Object.assign(Object.create(AnimeCommentsAdminService.prototype), {
          commentsRepo: { manager }, reportsRepo: { manager },
        }),
      );
      expect(await nav.getNavBadges()).toMatchObject({
        support_open: 0, oldest_support_at: null, oldest_report_at: null, oldest_comment_at: null,
      });
      await runner.query(`
        INSERT INTO automation_jobs VALUES (1,'FAILED'), (2,'NEEDS_REVIEW'), (3,'AWAITING_APPROVAL');
        INSERT INTO automation_job_events(job_id,from_state,to_state,created_at) VALUES
          (1,NULL,'FAILED','2026-01-01'), (1,'FAILED','SEARCHING','2026-01-02'),
          (1,'SEARCHING','FAILED','2026-01-03'), (1,'FAILED','FAILED','2026-01-04'),
          (2,NULL,'NEEDS_REVIEW','2026-01-05'), (3,NULL,'AWAITING_APPROVAL','2026-01-06');
        INSERT INTO support_tickets VALUES (1,'open','2026-01-08'), (2,'answered','2026-01-01');
        INSERT INTO support_ticket_messages VALUES (1,'user','2026-01-01'), (1,'staff','2026-01-03'),
          (1,'user','2026-01-04'), (1,'user','2026-01-08');
        INSERT INTO anime_comments VALUES (1,true,'pending','2026-01-01'), (2,false,'pending','2026-01-02'),
          (3,false,'approved','2026-01-01');
        INSERT INTO anime_comment_reports VALUES (1,'2026-01-01'), (3,'2026-01-05'), (3,'2026-01-06');
        INSERT INTO subtitle_submissions VALUES (1,'matched','2026-01-01',NULL),
          (2,'ambiguous','2026-01-02',NULL), (3,'ineligible','2026-01-03',NULL);
      `);
      const day = (n: number) => new Date(Date.UTC(2026, 0, n));
      expect(await nav.getNavBadges()).toEqual({
        support_open: 1, oldest_support_at: day(4),
        anime_comments_pending: 1, oldest_comment_at: day(2),
        anime_comment_reports_pending: 1, oldest_report_at: day(5),
      });
      expect(await automate.overview()).toMatchObject({
        failed_jobs: 1, oldest_failed_at: day(3), needs_review: 1, oldest_review_at: day(5),
        awaiting_approval: 1, oldest_approval_at: day(6),
      });
      await runner.query("INSERT INTO automation_jobs VALUES (4,'FAILED')");
      expect(await automate.overview()).toMatchObject({ failed_jobs: 2, oldest_failed_at: null });
      expect(await automate.listSubtitleSubmissions({ status: 'inbox', limit: 1 }))
        .toMatchObject({ total: 2, oldest_at: day(2), items: [{ id: 3 }] });
    } finally {
      await runner.release();
      await db.destroy();
    }
  },
);
