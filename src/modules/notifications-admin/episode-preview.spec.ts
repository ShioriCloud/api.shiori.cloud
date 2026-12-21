import { NotificationsAdminService } from './notifications-admin.service';

it('binds confirmation to the operator and exact membership of each channel', async () => {
  let recipient = '1';
  const query = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    getRawMany: async () => [
      {
        telegram_user_id: recipient,
        notify_new_episode: true,
        notify_telegram_dm: false,
      },
      {
        telegram_user_id: '2',
        notify_new_episode: false,
        notify_telegram_dm: true,
      },
      {
        telegram_user_id: '3',
        notify_new_episode: false,
        notify_telegram_dm: false,
      },
      {
        telegram_user_id: '4',
        notify_new_episode: true,
        notify_telegram_dm: true,
      },
    ],
  };
  const api = Object.assign(
    Object.create(NotificationsAdminService.prototype),
    {
      pendingEpisodes: new Map(),
      animeRepo: { findOne: async () => ({ title: 'Fixture' }) },
      episodesRepo: { findOne: async () => ({}) },
      campaignsRepo: { find: async () => [{ id: 'old' }] },
      remindersRepo: { createQueryBuilder: () => query },
    },
  ) as NotificationsAdminService;
  const dto = { animeId: 'fixture', episodeNumber: 12 };
  const preview = await api.previewEpisode(dto, 'admin');
  expect(preview).toMatchObject({
    anime_title: 'Fixture',
    inbox: 2,
    telegram: 2,
    already_sent: true,
  });
  const send = (actor = 'admin') =>
    api.notifyEpisodeRelease(
      { ...dto, confirmation: preview.confirmation, forceResend: true },
      actor,
    );
  await expect(send('other')).rejects.toThrow('پیش‌نمایش');
  recipient = '99';
  await expect(send()).rejects.toThrow('پیش‌نمایش');
  recipient = '1';
  await expect(send()).rejects.toThrow('پیش‌نمایش');
  const inbox = { ...dto, sendTelegram: false, forceResend: true };
  const insert = jest.fn();
  Object.assign(api, {
    dataSource: {
      transaction: async (run: (manager: unknown) => Promise<unknown>) =>
        run({ save: async () => ({ id: 'mock' }), insert }),
    },
  });
  const current = await api.previewEpisode(inbox, 'admin');
  expect(current.telegram).toBe(0);
  const confirm = () =>
    api.notifyEpisodeRelease(
      { ...inbox, confirmation: current.confirmation },
      'admin',
    );
  const attempts = await Promise.allSettled([confirm(), confirm()]);
  expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(insert).toHaveBeenCalledTimes(1);
  const expired = await api.previewEpisode(inbox, 'admin');
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
  try {
    await expect(
      api.notifyEpisodeRelease(
        { ...inbox, confirmation: expired.confirmation },
        'admin',
      ),
    ).rejects.toThrow('پیش‌نمایش');
  } finally {
    clock.mockRestore();
  }
  expect(insert).toHaveBeenCalledTimes(1);
});
