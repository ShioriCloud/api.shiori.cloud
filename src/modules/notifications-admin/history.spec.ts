import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { ListNotificationCampaignsQueryDto } from './notifications-admin.dto';
import { NotificationsAdminService } from './notifications-admin.service';

const service = (db?: DataSource): NotificationsAdminService =>
  Object.assign(Object.create(NotificationsAdminService.prototype), {
    dataSource: db,
  });

it('rejects invalid filters before querying history', async () => {
  for (const fields of [
    { from: '2026-02-29' },
    { to: '2026-01' },
    { kind: 'bad' },
    { beforeId: 'bad' },
    { before: 'bad' },
    { search: ['multiple'] },
  ]) {
    expect(
      await validate(
        Object.assign(new ListNotificationCampaignsQueryDto(), fields),
      ),
    ).not.toHaveLength(0);
  }
  await expect(
    service().listCampaigns({ from: '2026-03-02', to: '2026-03-01' }),
  ).rejects.toMatchObject({ status: 400 });
});

(process.env.SHIORI_HISTORY_PG_TEST === '1' ? it : it.skip)(
  'filters before paging and preserves totals, ties and Tehran boundaries',
  async () => {
    const db = await new DataSource({
      type: 'postgres',
      host: '127.0.0.1',
      port: 55497,
      username: 'postgres',
      database: 'postgres',
      extra: { max: 1 },
    }).initialize();
    try {
      await db.query(`
        CREATE TEMP TABLE anime (id uuid, title text);
        INSERT INTO anime VALUES (gen_random_uuid(), 'كيان');
        CREATE TEMP TABLE notification_campaigns (
          id uuid DEFAULT gen_random_uuid(), kind text, anime_id uuid, episode_number numeric(8,2),
          title text, message text, recipient_count int, telegram_sent_count int, created_at timestamptz);
        INSERT INTO notification_campaigns
          (kind, anime_id, episode_number, title, message, recipient_count, telegram_sent_count, created_at)
        SELECT 'new_episode', id, 12.5, 'Test', '100%', 4, 2, t::timestamptz
        FROM anime CROSS JOIN unnest(ARRAY['2026-01-01 20:29:59.999999Z','2026-01-01 20:30Z',
          '2026-01-02 20:29:59.999999Z','2026-01-02 20:29:59.999999Z','2026-01-02 20:30Z']) t;
        INSERT INTO notification_campaigns (kind, title, message, created_at)
        SELECT 'broadcast', 'Other', 'text', '2026-01-02 12:00Z' FROM generate_series(1,51);
      `);
      const api = service(db);
      const filters = {
        from: '2026-01-02',
        to: '2026-01-02',
        search: 'کیان ۱۲.۵',
        kind: 'new_episode',
        limit: 1,
      };
      const totals = { total: 3, recipient_count: 12, telegram_sent_count: 6 };
      const first = await api.listCampaigns(filters);
      expect(first).toMatchObject({ ...totals, has_more: true });
      const second = await api.listCampaigns({
        ...filters,
        before: first.next_before!,
        beforeId: first.next_before_id!,
      });
      expect(second).toMatchObject({ ...totals, has_more: true });
      expect(second.items[0].id).not.toEqual(first.items[0].id);
      const last = await api.listCampaigns({
        ...filters,
        before: second.next_before!,
        beforeId: second.next_before_id!,
      });
      expect(last).toMatchObject({
        ...totals,
        has_more: false,
        next_before: null,
      });
      expect(
        await api.listCampaigns({
          ...filters,
          before: last.items[0].created_at,
        }),
      ).toMatchObject({ ...totals, items: [] });
      expect(await api.listCampaigns({})).toMatchObject({
        total: 56,
        has_more: true,
      });
      expect(await api.listCampaigns({ kind: 'broadcast' })).toMatchObject({
        total: 51,
      });
      expect(await api.listCampaigns({ search: 'test 100%' })).toMatchObject({
        total: 5,
      });
      expect(await api.listCampaigns({ search: '_' })).toMatchObject({
        total: 0,
        items: [],
      });
    } finally {
      await db.destroy();
    }
  },
);
