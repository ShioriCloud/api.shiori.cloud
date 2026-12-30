import { BadRequestException } from '@nestjs/common';
import {
  buildTrendBuckets,
  calcChangePercent,
  pgDowToPersianDay,
  resolveDownloadDateRange,
  tehranDayStartUtc,
  tehranSaturdayWeekStartYmd,
} from './download-stats.util';
import { FilesAdminService } from './files-admin.service';

describe('download-stats.util', () => {
  it('computes Tehran day start in UTC (+03:30)', () => {
    const d = tehranDayStartUtc('2026-12-30');
    expect(d.toISOString()).toBe('2026-12-29T20:30:00.000Z');
  });

  it('starts weeks on Saturday in Asia/Tehran', () => {
    // 2026-12-26 is Saturday, 2026-12-30 is Wednesday, 2027-01-01 is Friday
    expect(tehranSaturdayWeekStartYmd('2026-12-26')).toBe('2026-12-26');
    expect(tehranSaturdayWeekStartYmd('2026-12-27')).toBe('2026-12-26');
    expect(tehranSaturdayWeekStartYmd('2026-12-30')).toBe('2026-12-26');
    expect(tehranSaturdayWeekStartYmd('2027-01-01')).toBe('2026-12-26');
    expect(tehranSaturdayWeekStartYmd('2027-01-02')).toBe('2027-01-02');
  });

  it('maps Postgres DOW (0=Sun..6=Sat) to Persian week (0=Sat..6=Fri)', () => {
    expect(pgDowToPersianDay(6)).toBe(0); // Saturday
    expect(pgDowToPersianDay(0)).toBe(1); // Sunday
    expect(pgDowToPersianDay(1)).toBe(2); // Monday
    expect(pgDowToPersianDay(5)).toBe(6); // Friday
  });

  it('resolves date range and equal-length previous comparison period', () => {
    const r = resolveDownloadDateRange({
      from: '2026-12-24',
      to: '2026-12-30',
    });
    expect(r.days).toBe(7);
    expect(r.from).toBe('2026-12-24');
    expect(r.to).toBe('2026-12-30');
    expect(r.prevFrom).toBe('2026-12-17');
    expect(r.prevTo).toBe('2026-12-23');
    expect(r.fromUtc.toISOString()).toBe('2026-12-23T20:30:00.000Z');
    expect(r.toExclusiveUtc.toISOString()).toBe('2026-12-30T20:30:00.000Z');
  });

  it('rejects invalid or inverted date ranges', () => {
    expect(() =>
      resolveDownloadDateRange({ from: '2026-12-30', to: '2026-12-20' }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveDownloadDateRange({ from: 'not-a-date', to: '2026-12-30' }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveDownloadDateRange({ from: '2025-01-01', to: '2026-12-30' }),
    ).toThrow(BadRequestException);
  });

  it('builds day, Saturday-week, and month buckets cleanly', () => {
    expect(buildTrendBuckets('2026-12-25', '2026-12-27', 'day')).toEqual([
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    expect(buildTrendBuckets('2026-12-25', '2027-01-03', 'week')).toEqual([
      '2026-12-19',
      '2026-12-26',
      '2027-01-02',
    ]);
    expect(buildTrendBuckets('2026-11-15', '2027-01-05', 'month')).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
    ]);
  });

  it('calculates percentage change with 1 decimal place', () => {
    expect(calcChangePercent(125, 100)).toBe(25);
    expect(calcChangePercent(90, 100)).toBe(-10);
    expect(calcChangePercent(0, 0)).toBe(0);
    expect(calcChangePercent(15, 0)).toBeNull();
  });
});

function mockQb(rawMany: unknown[] = [], rawOne: unknown = null, count = 0) {
  const qb: Record<string, jest.Mock> = {};
  const chain = [
    'select',
    'addSelect',
    'leftJoin',
    'innerJoin',
    'where',
    'andWhere',
    'setParameter',
    'setParameters',
    'groupBy',
    'addGroupBy',
    'orderBy',
    'addOrderBy',
    'limit',
    'skip',
    'take',
  ];
  for (const m of chain) {
    qb[m] = jest.fn().mockReturnValue(qb);
  }
  qb.clone = jest.fn().mockReturnValue(qb);
  qb.getRawMany = jest.fn().mockResolvedValue(rawMany);
  qb.getRawOne = jest.fn().mockResolvedValue(rawOne);
  qb.getCount = jest.fn().mockResolvedValue(count);
  qb.getMany = jest.fn().mockResolvedValue([]);
  return qb;
}

describe('FilesAdminService download stats redesign', () => {
  it('dedupes shared file keys within a pack when computing pack download stats', async () => {
    const packsRepo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'p1',
          slug: 'solo-s1',
          title: 'پک فصل اول',
          isActive: true,
        },
      ]),
    };
    const packItemsRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(
        mockQb([
          {
            pack_id: 'p1',
            file_key: 'f_ep1',
            downloads: 50,
            last_accessed: '2026-12-29T10:00:00.000Z',
          },
          // Duplicate key inside same pack should be counted once
          {
            pack_id: 'p1',
            file_key: 'f_ep1',
            downloads: 50,
            last_accessed: '2026-12-29T10:00:00.000Z',
          },
          {
            pack_id: 'p1',
            file_key: 'f_ep2',
            downloads: 30,
            last_accessed: '2026-12-30T10:00:00.000Z',
          },
        ]),
      ),
    };
    const downloadEventsRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(
        mockQb([
          { file_key: 'f_ep1', cur: '12', prev: '10' },
          { file_key: 'f_ep2', cur: '8', prev: '10' },
        ]),
      ),
    };
    const animeRepo = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockReturnValue(mockQb([])),
    };

    const service = new FilesAdminService(
      {} as never,
      downloadEventsRepo as never,
      packsRepo as never,
      packItemsRepo as never,
      {} as never,
      {} as never,
      {} as never,
      animeRepo as never,
    );

    const res = await service.listPackDownloadStats({
      from: '2026-12-24',
      to: '2026-12-30',
    });

    expect(res.total).toBe(1);
    expect(res.items[0].file_count).toBe(2);
    expect(res.items[0].downloads_in_range).toBe(20);
    expect(res.items[0].prev_downloads).toBe(20);
    expect(res.items[0].change_percent).toBe(0);
    expect(res.items[0].total_downloads).toBe(80);
  });

  it('builds a full 7x24 heatmap grid with peak detection', async () => {
    const downloadEventsRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(
        mockQb([
          { dow: 6, hour: 21, count: '42' }, // Saturday 21:00 -> day 0
          { dow: 0, hour: 14, count: '15' }, // Sunday 14:00 -> day 1
        ]),
      ),
    };
    const service = new FilesAdminService(
      {} as never,
      downloadEventsRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const res = await service.getDownloadsHeatmap({
      from: '2026-12-24',
      to: '2026-12-30',
    });

    expect(res.cells).toHaveLength(168);
    expect(res.maxCount).toBe(42);
    expect(res.peak).toEqual({ day: 0, hour: 21, count: 42 });
  });

  it('exports pack download stats CSV with range columns', async () => {
    const packsRepo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'p1',
          slug: 'pack-a',
          title: 'پک تست',
          isActive: true,
        },
      ]),
    };
    const packItemsRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(
        mockQb([
          {
            pack_id: 'p1',
            file_key: 'k1',
            downloads: 100,
            last_accessed: '2026-12-30T00:00:00.000Z',
          },
        ]),
      ),
    };
    const downloadEventsRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValue(mockQb([{ file_key: 'k1', cur: '25', prev: '20' }])),
    };
    const animeRepo = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockReturnValue(mockQb([])),
    };

    const service = new FilesAdminService(
      {} as never,
      downloadEventsRepo as never,
      packsRepo as never,
      packItemsRepo as never,
      {} as never,
      {} as never,
      {} as never,
      animeRepo as never,
    );

    const csv = await service.exportPackDownloadStatsCsv({
      from: '2026-12-24',
      to: '2026-12-30',
    });
    expect(csv).toContain('downloads_in_range,prev_downloads,change_percent');
    expect(csv).toContain('pack-a');
    expect(csv).toContain(',25,20,25,100,');
  });
});
