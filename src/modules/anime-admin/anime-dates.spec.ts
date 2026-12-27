import { BadRequestException } from '@nestjs/common';
import { AnimeAdminService } from './anime-admin.service';

function setup() {
  const saved = jest.fn(async (data) => ({ ...data, id: '1' }));
  const service: AnimeAdminService = Object.assign(
    Object.create(AnimeAdminService.prototype),
    {
      animeRepo: { create: (data: object) => ({ ...data }), save: saved },
      requireAnime: async () => ({
        id: '1',
        startDate: '2025-04-05',
        endDate: '2025-09-27',
      }),
      getAnimeAdmin: async () => ({}),
    },
  );
  return { service, saved };
}

describe('anime date validation', () => {
  it.each([
    { start_date: '2025-09-28', end_date: '2025-09-27' },
    { startDate: '2025-02-29' },
    { end_date: '2025-04-31' },
    { endDate: '2025-2-01' },
    { start_date: '2025-01-01T00:00:00Z' },
    { end_date: 123 },
  ])('rejects invalid creation %j before persistence', async (body) => {
    const { service, saved } = setup();
    await expect(
      service.createAnime({ title: 'test', ...body }),
    ).rejects.toThrow(BadRequestException);
    expect(saved).not.toHaveBeenCalled();
  });

  it.each([
    { start_date: '2025-09-28' },
    { endDate: '2025-04-04' },
    { startDate: '2026-01-01', end_date: '2025-12-31' },
    { end_date: '2026-02-29' },
  ])('checks partial and full updates %j', async (body) => {
    const { service, saved } = setup();
    await expect(service.updateAnime('1', body)).rejects.toThrow(
      BadRequestException,
    );
    expect(saved).not.toHaveBeenCalled();
  });

  it('accepts a single-day leap date', async () => {
    const { service, saved } = setup();
    await service.createAnime({
      title: 'test',
      start_date: '2024-02-29',
      endDate: '2024-02-29',
    });
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: '2024-02-29',
        endDate: '2024-02-29',
      }),
    );
  });

  it.each([
    [{ start_date: null, end_date: '2020-01-01' }, null, '2020-01-01'],
    [{ startDate: '2027-01-01', endDate: null }, '2027-01-01', null],
    [{ end_date: '2025-04-05' }, '2025-04-05', '2025-04-05'],
    [{ title: 'updated' }, '2025-04-05', '2025-09-27'],
  ] as const)(
    'preserves omitted fields and accepts clearing %j',
    async (body, startDate, endDate) => {
      const { service, saved } = setup();
      await service.updateAnime('1', body);
      expect(saved).toHaveBeenCalledWith(
        expect.objectContaining({ startDate, endDate }),
      );
    },
  );
});
