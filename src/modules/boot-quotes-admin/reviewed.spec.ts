import { ConflictException } from '@nestjs/common';
import { BootQuotesAdminService } from './boot-quotes-admin.service';

it('locks the quote and changes only the reviewed version once', async () => {
  const now = new Date();
  const row = { id: 'a', createdAt: now, updatedAt: now, isActive: false };
  const manager = {
    findOne: jest.fn().mockResolvedValue(row),
    save: jest.fn(async () => row),
  };
  const transaction = (fn: (m: typeof manager) => unknown) => fn(manager);
  const service = new BootQuotesAdminService({ manager: { transaction } } as never);
  const run = (version: string) => service.toggleReviewed('a', true, version);
  await expect(run('old')).rejects.toThrow(ConflictException);
  expect(manager.findOne.mock.calls[0][1].lock.mode).toBe('pessimistic_write');
  expect(manager.save).not.toHaveBeenCalled();
  await expect(run(now.toISOString())).resolves.toMatchObject({ is_active: true });
  await expect(run(now.toISOString())).rejects.toThrow(ConflictException);
  manager.findOne.mockResolvedValueOnce(null);
  await expect(run(now.toISOString())).rejects.toThrow(ConflictException);
  expect(manager.save).toHaveBeenCalledTimes(1);
});
