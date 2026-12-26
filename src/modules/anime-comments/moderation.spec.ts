import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PortalAuthService } from '../portal-auth/portal-auth.service';
import { PortalAuthGuard } from '../portal-auth/portal-auth.guard';
import { AnimeCommentsAdminController } from './anime-comments-admin.controller';
import { AnimeCommentsAdminService, reportVersion } from './anime-comments-admin.service';

describe('comment moderation', () => {
  it('dismisses only the reviewed set and rejects concurrent changes', async () => {
    const remove = jest.fn().mockResolvedValue({ affected: 2 });
    const manager = {
      findOne: async () => ({ body: 'body' }),
      find: async () => [{ id: 'b' }, { id: 'a' }],
      delete: remove,
    };
    const service = new AnimeCommentsAdminService(
      { manager: { transaction: (fn: (m: typeof manager) => unknown) => fn(manager) } } as never,
      null!, null!, null!, null!,
    );
    const act = (ids: string[]) => service.dismissReviewed('x', reportVersion('body', ids));
    await expect(act(['a'])).rejects.toThrow(ConflictException);
    expect(remove).not.toHaveBeenCalled();
    await expect(act(['a', 'b'])).resolves.toEqual({ ok: true });
    expect(remove.mock.calls[0][1].id.value).toEqual(['b', 'a']);
    remove.mockResolvedValue({ affected: 1 });
    await expect(act(['a', 'b'])).rejects.toThrow(ConflictException);
  });
  it.each(['admin', 'moderator', 'user'])(
    'checks the current role (%s)',
    async (appRole) => {
      expect(
        Reflect.getMetadata(GUARDS_METADATA, AnimeCommentsAdminController),
      ).toContain(PortalAuthGuard);
      const token = randomUUID();
      const user = { appRole, telegramUserId: '1', portalLoginEnabled: true };
      const session = {
        token,
        telegramUserId: '1',
        expiresAt: new Date(Date.now() + 60000),
      };
      const auth = new PortalAuthService(
        { findOne: async () => user } as never,
        { findOne: async () => session, delete: jest.fn() } as never,
      );
      const verified = await auth.verifySession(token);
      if (appRole === 'user') expect(verified).toBeNull();
      else expect(verified?.role).toBe(appRole);
    },
  );

  function setup() {
    const update = jest.fn();
    const deliverPublishNotificationsForComment = jest
      .fn()
      .mockResolvedValue(undefined);
    const service = new AnimeCommentsAdminService(
      { update } as never,
      null!,
      null!,
      null!,
      { deliverPublishNotificationsForComment } as never,
    );
    return { service, update, notify: deliverPublishNotificationsForComment };
  }

  it('only publishes for the winning conditional update', async () => {
    const { service, update, notify } = setup();
    update
      .mockResolvedValueOnce({ affected: 1 })
      .mockResolvedValue({ affected: 0 });
    await service.moderateComment('a', 'approved');
    expect(update).toHaveBeenCalledWith(
      { id: 'a', isDeleted: false, moderationStatus: 'pending' },
      { moderationStatus: 'approved', moderatedAt: expect.any(Date) },
    );
    await expect(service.moderateComment('a', 'approved')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.moderateComment('a', 'rejected')).rejects.toThrow(
      ConflictException,
    );
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('never publishes rejected or deleted comments', async () => {
    const { service, update, notify } = setup();
    update
      .mockResolvedValueOnce({ affected: 1 })
      .mockResolvedValue({ affected: 0 });
    await service.moderateComment('a', 'rejected');
    await expect(service.moderateComment('b', 'approved')).rejects.toThrow(
      ConflictException,
    );
    expect(notify).not.toHaveBeenCalled();
  });
});
