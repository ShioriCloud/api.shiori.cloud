import { AutomationService } from './automation.service';

it('keeps the latest 100 updates chronological and finds the earlier transition', async () => {
  const state = 'DOWNLOADING';
  const events = Array.from({ length: 100 }, (_, index) => ({
    id: String(100 - index), fromState: state, toState: state,
  }));
  const createdAt = new Date('2026-12-21T10:00:00Z');
  const eventRepo = {
    find: jest.fn().mockResolvedValue(events),
    findOne: jest.fn().mockResolvedValue({ fromState: 'DOWNLOAD_QUEUED', toState: state, createdAt }),
  };
  const service = Object.assign(Object.create(AutomationService.prototype), {
    jobRepo: { findOne: async () => ({ state }) },
    profileRepo: { findOne: async () => null },
    eventRepo, toJobDto: jest.fn(),
  }) as AutomationService;
  const result = await service.getJob('job');
  expect(eventRepo.find).toHaveBeenCalledWith(expect.objectContaining({
    order: { createdAt: 'DESC', id: 'DESC' }, take: 100,
  }));
  expect(result.state_changed_at).toBe(createdAt.toISOString());
  expect(result.events[0].id).toBe('1');
  expect(result.events[99].id).toBe('100');
});
