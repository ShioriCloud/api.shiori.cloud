import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@nestjs/common';
import { classifyDeliveryError, audienceLabel } from './delivery.util';
import { NotificationsAdminController } from './notifications-admin.controller';
import { NotificationsAdminService } from './notifications-admin.service';
import { PortalFullAdminGuard } from '../portal-auth/portal-full-admin.guard';

describe('delivery classification', () => {
  it('groups Telegram errors into Persian reasons and marks only temporary ones retryable', () => {
    expect(
      classifyDeliveryError('Forbidden: bot was blocked by the user'),
    ).toMatchObject({
      label: 'کاربر بات را مسدود کرده است',
      temporary: false,
    });
    expect(
      classifyDeliveryError('Forbidden: user is deactivated'),
    ).toMatchObject({
      label: 'حساب کاربری غیرفعال یا حذف‌شده',
      temporary: false,
    });
    expect(
      classifyDeliveryError('Too Many Requests: retry after 30'),
    ).toMatchObject({
      temporary: true,
    });
    expect(classifyDeliveryError('fetch failed')).toMatchObject({
      temporary: true,
    });
    expect(classifyDeliveryError('Bad Request: something odd')).toMatchObject({
      label: 'خطای دیگر',
      temporary: false,
    });
  });

  it('labels audiences, with unknown for older broadcasts', () => {
    expect(audienceLabel('broadcast', undefined).audience_label).toBe('نامشخص');
    expect(audienceLabel('broadcast', 'all').audience_label).toBe(
      'همه کاربران',
    );
    expect(audienceLabel('new_episode', undefined).audience_label).toBe(
      'دارندگان یادآوری پخش',
    );
  });
});

describe('broadcast access', () => {
  it('guards broadcast preview, self-test, send and retry-failed with the full admin guard', () => {
    for (const method of [
      'preview',
      'selfTest',
      'sendBroadcast',
      'retryFailed',
    ] as const) {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        NotificationsAdminController.prototype[method],
      );
      expect(guards).toContain(PortalFullAdminGuard);
    }
    for (const method of [
      'listCampaigns',
      'detail',
      'notifyEpisodeRelease',
    ] as const) {
      const guards =
        Reflect.getMetadata(
          GUARDS_METADATA,
          NotificationsAdminController.prototype[method],
        ) ?? [];
      expect(guards).not.toContain(PortalFullAdminGuard);
    }
  });

  it('rejects moderators in the full admin guard', () => {
    const guard = new PortalFullAdminGuard();
    const ctx = (role: string) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ portalRole: role }) }),
      }) as never;
    expect(() => guard.canActivate(ctx('moderator'))).toThrow(
      ForbiddenException,
    );
    expect(guard.canActivate(ctx('admin'))).toBe(true);
  });
});

type Call = { sql: string; params: unknown[] };

function makeService(handler: (sql: string, params: unknown[]) => unknown) {
  const calls: Call[] = [];
  const dataSource = {
    query: jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return handler(sql, params);
    }),
  };
  const settings = {
    find: jest.fn(async () => [
      {
        key: 'admin.notifications.audience.11111111-1111-4111-8111-111111111111',
        value: 'all',
      },
    ]),
    save: jest.fn(async (row: unknown) => row),
  };
  const outbox = {
    create: jest.fn((row: unknown) => row),
    save: jest.fn(async (rows: unknown) => rows),
  };
  const blank = {} as never;
  const api = new NotificationsAdminService(
    blank,
    blank,
    blank,
    blank,
    dataSource as never,
    blank,
    blank,
    blank,
    settings as never,
    outbox as never,
  );
  return { api, calls, settings, outbox };
}

const campaign = (id: string, kind = 'broadcast') => ({
  id,
  kind,
  anime_id: null,
  anime_title: null,
  episode_number: null,
  title: 'T',
  message: 'M',
  recipient_count: 10,
  telegram_sent_count: 6,
  created_at: '2026-12-30T10:00:00.000Z',
});

describe('campaign delivery fields', () => {
  it('adds delivery counts, status and audience to list rows and supports page mode', async () => {
    const { api, calls } = makeService((sql) => {
      if (sql.includes('WITH matches AS NOT MATERIALIZED')) {
        return [
          {
            total: 45,
            recipient_count: 20,
            telegram_sent_count: 12,
            items: [
              campaign('11111111-1111-4111-8111-111111111111'),
              campaign('e1', 'new_episode'),
            ],
          },
        ];
      }
      if (sql.includes('FROM telegram_dm_outbox')) {
        return [
          {
            campaign_id: '11111111-1111-4111-8111-111111111111',
            queued: 1,
            failed: 3,
            total: 4,
          },
        ];
      }
      if (sql.includes('FROM user_notifications')) {
        return [
          {
            campaign_id: '11111111-1111-4111-8111-111111111111',
            read_count: 4,
            href: '/anime/x',
          },
        ];
      }
      return [];
    });
    const result = await api.listCampaigns({ page: 2, limit: 20 });
    expect(result).toMatchObject({
      page: 2,
      page_size: 20,
      total_pages: 3,
      has_more: true,
    });
    const listCall = calls.find((c) => c.sql.includes('OFFSET'))!;
    expect(listCall.params[7]).toBe(20);
    expect(result.items[0]).toMatchObject({
      read_count: 4,
      telegram_delivered: 6,
      telegram_queued: 1,
      telegram_failed: 3,
      delivery_status: 'partial_failed',
      audience: 'all',
      audience_label: 'همه کاربران',
    });
    expect(result.items[1]).toMatchObject({
      audience_label: 'دارندگان یادآوری پخش',
      delivery_status: 'delivered',
    });
  });

  it('applies the delivery=failed filter in SQL', async () => {
    const { api, calls } = makeService((sql) =>
      sql.includes('WITH matches AS NOT MATERIALIZED')
        ? [{ total: 0, recipient_count: 0, telegram_sent_count: 0, items: [] }]
        : [],
    );
    await api.listCampaigns({ delivery: 'failed', page: 1 });
    expect(calls[0].sql).toContain("o.status = 'failed'");
    await api.listCampaigns({ page: 1 });
    expect(
      calls[calls.length - 1].sql +
        calls.find((c) => c.sql.includes('WITH matches'))!.sql,
    ).toBeDefined();
    const plain = calls.filter((c) =>
      c.sql.includes('WITH matches AS NOT MATERIALIZED'),
    )[1];
    expect(plain.sql).not.toContain("o.status = 'failed'");
  });

  it('returns summary counters', async () => {
    const { api } = makeService(() => [
      {
        campaigns: 5,
        inbox: 100,
        delivered: 80,
        queued: 3,
        failed: 7,
        failed_campaigns: 2,
      },
    ]);
    expect(await api.summary({})).toMatchObject({
      campaigns: 5,
      inbox: 100,
      telegram_delivered: 80,
      telegram_queued: 3,
      telegram_failed: 7,
      failed_campaigns: 2,
    });
  });

  it('groups failure reasons in detail and counts retryable ones', async () => {
    const { api } = makeService((sql) => {
      if (sql.includes('WHERE c.id = $1::uuid'))
        return [campaign('11111111-1111-4111-8111-111111111111')];
      if (sql.includes("status = 'failed'") && sql.includes('ORDER BY')) {
        return [
          {
            chat_id: '1',
            error: 'Forbidden: bot was blocked by the user',
            attempts: 1,
          },
          {
            chat_id: '2',
            error: 'Forbidden: bot was blocked by the user',
            attempts: 1,
          },
          {
            chat_id: '3',
            error: 'Too Many Requests: retry after 5',
            attempts: 1,
          },
        ];
      }
      return [];
    });
    const detail = await api.campaignDetail(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(detail.failure_reasons).toEqual([
      expect.objectContaining({
        label: 'کاربر بات را مسدود کرده است',
        count: 2,
        temporary: false,
      }),
      expect.objectContaining({ count: 1, temporary: true }),
    ]);
    expect(detail.retryable_count).toBe(1);
    expect(detail.telegram_text).toBe('T\nM');
  });

  it('exports failures as CSV with BOM', async () => {
    const { api } = makeService((sql) => {
      if (sql.includes('WHERE c.id = $1::uuid'))
        return [campaign('11111111-1111-4111-8111-111111111111')];
      if (sql.includes('ORDER BY'))
        return [
          { chat_id: '1', error: 'bot was blocked, by user', attempts: 1 },
        ];
      return [];
    });
    const out = await api.exportFailuresCsv(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(out.csv.startsWith('\uFEFF')).toBe(true);
    expect(out.csv).toContain('"bot was blocked, by user"');
    expect(out.count).toBe(1);
  });

  it('retries only temporary failures', async () => {
    const { api, calls } = makeService((sql) => {
      if (sql.includes('WHERE c.id = $1::uuid'))
        return [campaign('11111111-1111-4111-8111-111111111111')];
      if (sql.includes('SELECT id, error')) {
        return [
          { id: 'f1', error: 'Forbidden: bot was blocked by the user' },
          { id: 'f2', error: 'ETIMEDOUT' },
          { id: 'f3', error: 'Too Many Requests' },
        ];
      }
      return [];
    });
    expect(
      await api.retryFailed('11111111-1111-4111-8111-111111111111'),
    ).toEqual({ ok: true, retried: 2, skipped: 1 });
    const update = calls.find((c) =>
      c.sql.includes('UPDATE telegram_dm_outbox'),
    )!;
    expect(update.params[0]).toEqual(['f2', 'f3']);
  });

  it('refuses retry when no temporary failure exists', async () => {
    const { api } = makeService((sql) => {
      if (sql.includes('WHERE c.id = $1::uuid'))
        return [campaign('11111111-1111-4111-8111-111111111111')];
      if (sql.includes('SELECT id, error'))
        return [{ id: 'f1', error: 'bot was blocked by the user' }];
      return [];
    });
    await expect(
      api.retryFailed('11111111-1111-4111-8111-111111111111'),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('direct send failures', () => {
  it('stores non-queued direct Telegram errors as failed outbox rows', async () => {
    const { api, outbox } = makeService(() => []);
    const bot = {
      sendEpisodeNotifications: jest.fn(async () => ({
        sent: 2,
        sentChatIds: [1, 2],
        errors: [
          { chat_id: 3, message: 'Forbidden: bot was blocked by the user' },
        ],
      })),
    };
    Object.assign(api as object, {
      telegramBot: bot,
      campaignsRepo: { update: jest.fn() },
      dataSource: {
        query: jest.fn(async () => []),
        createQueryBuilder: () => {
          const qb: Record<string, unknown> = {};
          for (const m of ['update', 'set', 'where', 'andWhere'])
            qb[m] = () => qb;
          qb.execute = async () => ({});
          return qb;
        },
      },
    });
    const result = await (
      api as unknown as {
        deliverTelegramDms: (
          o: unknown,
        ) => Promise<{ queued: number; errors: unknown[] }>;
      }
    ).deliverTelegramDms({ campaignId: 'c1', chatIds: [1, 2, 3], text: 'hi' });
    expect(result.queued).toBe(0);
    expect(outbox.save).toHaveBeenCalledWith([
      expect.objectContaining({
        campaignId: 'c1',
        chatId: '3',
        status: 'failed',
        error: 'Forbidden: bot was blocked by the user',
      }),
    ]);
  });
});
