import { NotificationsAdminService } from './notifications-admin.service';

const body = {
  title: 'Test',
  message: 'Hello',
  audience: 'all',
  sendTelegram: false,
};
function fixture() {
  const rows = [{ telegramUserId: '1' }, { telegramUserId: '2' }];
  const insert = jest.fn();
  const db = {
    getRepository: () => ({ find: async () => rows }),
    transaction: jest.fn(async (run) =>
      run({ save: async () => ({ id: 'c' }), insert }),
    ),
  };
  const blank = {} as never;
  const bot = {
    sendEpisodeNotifications: jest.fn().mockResolvedValue({ sent: 1 }),
  };
  const api = new NotificationsAdminService(
    blank,
    blank,
    blank,
    blank,
    db as any,
    bot as any,
    blank,
    blank,
    blank,
    blank,
  );
  return { api, rows, db, insert, bot };
}
it('requires explicit audience, destination and a preview even for legacy sends', async () => {
  const { api, db } = fixture();
  for (const payload of [
    { ...body, audience: 'oops' },
    { ...body, sendTelegram: undefined },
    { ...body, audience: 'in_list' },
  ]) {
    await expect(
      api.sendBroadcast(payload as any, '1', 'preview'),
    ).rejects.toThrow();
  }
  await expect(api.sendBroadcast(body, '1')).rejects.toThrow();
  expect(db.transaction).not.toHaveBeenCalled();
});
it('binds confirmation to sender, message, route and exact recipient set', async () => {
  const { api, db, rows } = fixture();
  const preview = await api.sendBroadcast(
    { ...body, sendTelegram: true },
    '1',
    'preview',
  );
  expect(preview).toMatchObject({ inbox: 2, telegram: 2 });
  const send = {
    ...body,
    sendTelegram: true,
    confirmation: preview.confirmation,
  };
  await expect(api.sendBroadcast(send, '2')).rejects.toThrow();
  await expect(
    api.sendBroadcast({ ...send, title: 'changed' }, '1'),
  ).rejects.toThrow();
  await expect(
    api.sendBroadcast({ ...send, sendTelegram: false }, '1'),
  ).rejects.toThrow();
  rows[0].telegramUserId = '3';
  await expect(api.sendBroadcast(send, '1')).rejects.toThrow();
  expect(db.transaction).not.toHaveBeenCalled();
});
it('consumes once even for concurrent confirmations', async () => {
  const { api, insert } = fixture();
  const preview = await api.sendBroadcast(body, '1', 'preview');
  expect(preview).toMatchObject({ inbox: 2, telegram: 0 });
  expect(insert).not.toHaveBeenCalled();
  const send = () =>
    api.sendBroadcast({ ...body, confirmation: preview.confirmation }, '1');
  const results = await Promise.allSettled([send(), send()]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(insert).toHaveBeenCalledTimes(1);
});
it('invalidates obsolete and expired previews', async () => {
  const { api } = fixture();
  const old = await api.sendBroadcast(body, '1', 'preview');
  const current = await api.sendBroadcast(body, '1', 'preview');
  await expect(
    api.sendBroadcast({ ...body, confirmation: old.confirmation }, '1'),
  ).rejects.toThrow();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
  try {
    await expect(
      api.sendBroadcast({ ...body, confirmation: current.confirmation }, '1'),
    ).rejects.toThrow();
  } finally {
    clock.mockRestore();
  }
});

it('targets only the authenticated operator on a self test', async () => {
  const { api, db, bot } = fixture();
  const preview = await api.sendBroadcast(body, '3', 'preview');
  await api.sendBroadcast(
    { ...body, confirmation: preview.confirmation },
    '3',
    'self',
  );
  expect(bot.sendEpisodeNotifications).toHaveBeenCalledWith(
    expect.objectContaining({ chatIds: [3] }),
  );
  expect(db.transaction).not.toHaveBeenCalled();
});
