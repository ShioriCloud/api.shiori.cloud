import { BadRequestException, ConflictException } from '@nestjs/common';
import { ScoreSyncService } from './score-sync.service';
import * as jikanClient from '../../common/jikan.client';
import * as anilistClient from '../../common/anilist.client';

jest.mock('../../common/jikan.client', () => ({
  ...jest.requireActual('../../common/jikan.client'),
  fetchMalScoreById: jest.fn(),
}));

jest.mock('../../common/anilist.client', () => ({
  ...jest.requireActual('../../common/anilist.client'),
  fetchAnilistScoresByIds: jest.fn(),
}));

function makeSettingsRepo() {
  const store = new Map<string, string>();
  return {
    store,
    findOne: jest.fn(async ({ where }: { where: { key: string } }) => {
      const value = store.get(where.key);
      return value !== undefined ? { key: where.key, value } : null;
    }),
    save: jest.fn(async ({ key, value }: { key: string; value: string }) => {
      store.set(key, value);
      return { key, value };
    }),
    delete: jest.fn(
      async ({ key }: { key: { _value?: string[] } | string }) => {
        if (typeof key === 'string') {
          store.delete(key);
        } else if (key && Array.isArray(key._value)) {
          for (const k of key._value) store.delete(k);
        }
        return { affected: 1 };
      },
    ),
  };
}

function makeAnimeRepo(rows: Array<Record<string, unknown>> = []) {
  const qb: Record<string, jest.Mock> = {
    select: jest.fn(),
    addSelect: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    offset: jest.fn(),
    limit: jest.fn(),
    clone: jest.fn(),
    getCount: jest.fn(async () => rows.length),
    getMany: jest.fn(async () => rows),
    getRawOne: jest.fn(async () => ({
      total: String(rows.length),
      with_mal_id: String(rows.filter((r) => Number(r.malId) > 0).length),
      without_mal_id: String(rows.filter((r) => !(Number(r.malId) > 0)).length),
      with_anilist_id: String(
        rows.filter((r) => Number(r.anilistId) > 0).length,
      ),
      without_anilist_id: String(
        rows.filter((r) => !(Number(r.anilistId) > 0)).length,
      ),
      mal_missing_score: String(
        rows.filter((r) => Number(r.malId) > 0 && r.malScore == null).length,
      ),
      anilist_missing_score: String(
        rows.filter((r) => Number(r.anilistId) > 0 && r.averageScore == null)
          .length,
      ),
    })),
    getRawMany: jest.fn(async () => []),
  };
  for (const k of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'offset',
    'limit',
    'clone',
  ]) {
    qb[k]!.mockReturnValue(qb);
  }
  return {
    qb,
    createQueryBuilder: jest.fn(() => qb),
    update: jest.fn(async () => ({ affected: 1 })),
    find: jest.fn(async () => rows),
  };
}

const waitForJobEnd = async (svc: ScoreSyncService) => {
  for (let i = 0; i < 60; i++) {
    const snap = svc.getJob().job;
    if (snap && snap.status !== 'running' && snap.status !== 'cancelling') {
      return snap;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for job to finish');
};

describe('ScoreSyncService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does NOT write AniList score to malScore when Jikan fails; leaves malScore unchanged and records error', async () => {
    const animeRepo = makeAnimeRepo([
      {
        id: 'a1',
        title: 'فریرن',
        titleRomaji: 'Frieren',
        malId: 52991,
        anilistId: 154587,
        malScore: '9.30',
        averageScore: '9.1',
      },
    ]);
    const settingsRepo = makeSettingsRepo();
    (jikanClient.fetchMalScoreById as jest.Mock).mockRejectedValueOnce(
      new jikanClient.JikanClientError('Jikan 503', 503),
    );

    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await svc.start({ source: 'mal' });
    const done = await waitForJobEnd(svc);

    expect(done.status).toBe('completed_with_errors');
    expect(done.counts.errors).toBe(1);
    expect(done.counts.updated).toBe(0);
    expect(animeRepo.update).not.toHaveBeenCalled();
    expect(anilistClient.fetchAnilistScoresByIds).not.toHaveBeenCalled();
    expect(done.attention[0]?.kind).toBe('error');
    expect(done.attention[0]?.reason).toBe('خطای داخلی سرور منبع');
  });

  it('rejects 0 targets with 400 BadRequestException', async () => {
    const animeRepo = makeAnimeRepo([]);
    const settingsRepo = makeSettingsRepo();
    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await expect(svc.start({ source: 'mal' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('prevents concurrent start race with synchronous lock', async () => {
    const animeRepo = makeAnimeRepo([
      { id: 'a1', title: 'Test', titleRomaji: null, malId: 1, malScore: null },
    ]);
    let resolveQuery!: (v: unknown[]) => void;
    animeRepo.qb.getMany!.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveQuery = r;
        }),
    );
    const settingsRepo = makeSettingsRepo();
    (jikanClient.fetchMalScoreById as jest.Mock).mockResolvedValue(8.5);
    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);

    const first = svc.start({ source: 'mal' });
    await expect(svc.start({ source: 'mal' })).rejects.toThrow(
      ConflictException,
    );
    resolveQuery([
      { id: 'a1', title: 'Test', titleRomaji: null, malId: 1, malScore: null },
    ]);
    await first;
    await waitForJobEnd(svc);
  });

  it('does not double-count AniList batch when applyScore fails mid-batch', async () => {
    const rows = [
      {
        id: 'a1',
        title: 'One',
        titleRomaji: null,
        anilistId: 101,
        averageScore: null,
      },
      {
        id: 'a2',
        title: 'Two',
        titleRomaji: null,
        anilistId: 102,
        averageScore: null,
      },
    ];
    const animeRepo = makeAnimeRepo(rows);
    animeRepo.update
      .mockResolvedValueOnce({ affected: 1 })
      .mockRejectedValueOnce(new Error('DB write error'));
    const settingsRepo = makeSettingsRepo();
    (anilistClient.fetchAnilistScoresByIds as jest.Mock).mockResolvedValueOnce([
      { anilist_id: 101, average_score: 8.1 },
      { anilist_id: 102, average_score: 8.2 },
    ]);

    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await svc.start({ source: 'anilist' });
    const done = await waitForJobEnd(svc);

    expect(done.done).toBe(2);
    expect(done.counts.updated).toBe(1);
    expect(done.counts.errors).toBe(1);
  });

  it('marks leftover running records as interrupted on startup', async () => {
    const animeRepo = makeAnimeRepo([]);
    const settingsRepo = makeSettingsRepo();
    settingsRepo.store.set(
      'admin.score_sync.history',
      JSON.stringify([
        {
          id: 'mal-100',
          source: 'mal',
          status: 'running',
          started_at: '2026-12-30T10:00:00.000Z',
          finished_at: null,
          duration_seconds: 0,
          total: 10,
          done: 4,
          filters: { year: 2026, season: 'FALL', target: 'all' },
          counts: { updated: 2, unchanged: 2, no_score: 0, errors: 0 },
          failed_count: 0,
          remaining_count: 6,
          error: null,
          has_logs: true,
        },
      ]),
    );
    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await svc.onModuleInit();
    const list = await svc.listHistory({});
    expect(list.items[0]?.status).toBe('interrupted');
  });

  it('retains at most 20 runs per source in history and supports retry & CSV export', async () => {
    const animeRepo = makeAnimeRepo([
      {
        id: 'a1',
        title: 'Alpha',
        titleRomaji: 'Alpha',
        malId: 10,
        malScore: '7.5',
      },
    ]);
    const settingsRepo = makeSettingsRepo();
    // Seed 21 existing MAL runs
    const existing = Array.from({ length: 21 }, (_, idx) => ({
      id: 'mal-' + idx,
      source: 'mal',
      status: 'completed',
      started_at: new Date(1700000000000 + idx * 1000).toISOString(),
      finished_at: new Date(1700000000500 + idx * 1000).toISOString(),
      duration_seconds: 1,
      total: 1,
      done: 1,
      filters: { year: null, season: null, target: 'all' },
      counts: { updated: 1, unchanged: 0, no_score: 0, errors: 0 },
      failed_count: 0,
      remaining_count: 0,
      error: null,
      has_logs: true,
    }));
    settingsRepo.store.set(
      'admin.score_sync.history',
      JSON.stringify(existing),
    );
    (jikanClient.fetchMalScoreById as jest.Mock).mockResolvedValueOnce(8.0);

    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await svc.start({ source: 'mal', expected_count: 1 });
    const done = await waitForJobEnd(svc);

    const history = await svc.listHistory({ source: 'mal', limit: '50' });
    expect(history.total).toBe(20);
    expect(settingsRepo.delete).toHaveBeenCalled();

    const csv = await svc.exportHistoryCsv(done.id, 'changes');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Alpha');
    expect(csv).toContain('7.5,8');
  });

  it('surfaces persistence_warning instead of swallowing DB save errors', async () => {
    const animeRepo = makeAnimeRepo([
      { id: 'a1', title: 'Beta', titleRomaji: null, malId: 11, malScore: null },
    ]);
    const settingsRepo = makeSettingsRepo();
    settingsRepo.save.mockRejectedValue(new Error('disk full'));
    (jikanClient.fetchMalScoreById as jest.Mock).mockResolvedValueOnce(8.2);

    const svc = new ScoreSyncService(animeRepo as never, settingsRepo as never);
    await svc.start({ source: 'mal' });
    const done = await waitForJobEnd(svc);

    expect(done.persistence_warning).toBeTruthy();
  });
});
