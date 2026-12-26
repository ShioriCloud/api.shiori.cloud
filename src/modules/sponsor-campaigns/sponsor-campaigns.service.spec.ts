import { SponsorCampaignsService } from './sponsor-campaigns.service';
import { validate } from 'class-validator';
import { UpdateSponsorCampaignDto } from './sponsor-campaigns.dto';

describe('sponsor visibility in Tehran', () => {
  afterEach(() => { jest.useRealTimers(); });

  it('includes the last day and rejects late joins under lock', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-26T20:29:59Z'));
    const row = { id: 'one', startsOn: '2026-12-26', endsOn: '2026-12-26',
      isActive: true, joinedCount: 0, targetCount: 1 };
    const repo = { find: async () => [row, { ...row, startsOn: '2027-01-01', endsOn: null },
      { ...row, joinedCount: 1 }, { ...row, isActive: false },
      { ...row, id: 'legacy', startsOn: null, endsOn: null }], findOne: async () => ({...row}) };
    const manager = { findOne: repo.findOne, save: jest.fn() };
    const db = { transaction: (run: (m: typeof manager) => unknown) => run(manager) };
    const service = new SponsorCampaignsService(repo as never, {} as never, db as never);
    expect((await service.listActiveCampaigns()).data.map(x => x.id)).toEqual(['one', 'legacy']);
    jest.advanceTimersByTime(1000);
    expect((await service.listActiveCampaigns()).data.map(x => x.id)).toEqual(['legacy']);
    expect((await service.attributeJoin('one', { telegram_user_id: '123' })).data.attributed).toBe(false);
    expect(manager.save).not.toHaveBeenCalled();
    await expect(service.updateCampaign('one', {ends_on:'2026-12-25'})).rejects.toThrow('پایان');
  });

  it('rejects invalid calendar dates', async () => {
    const dto = Object.assign(new UpdateSponsorCampaignDto(), { starts_on:'2026-02-30' });
    expect(await validate(dto)).toHaveLength(1);
  });
});
