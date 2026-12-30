import { AnimeAdminService } from './anime-admin.service';
import { Anime } from '../../entities/anime.entity';
import { AnimeSubtitle } from '../../entities/anime-subtitle.entity';

function setup(existing: number[]) {
  const rows = existing.map((n, i) => ({ id: 'e' + i, episodeNumber: n }));
  let seq = 0;
  const subtitleRepo = {
    find: jest.fn(async () => rows),
    create: (data: object) => ({ ...data }),
    save: jest.fn(async (data: { episodeNumber: number }) => {
      const saved = { ...data, id: 'new-' + ++seq };
      rows.push({ id: saved.id, episodeNumber: data.episodeNumber });
      return saved;
    }),
  };
  const lockQb = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn(async () => ({ id: 'a1' })),
  };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === AnimeSubtitle
        ? subtitleRepo
        : { createQueryBuilder: () => lockQb },
  };
  const transaction = jest.fn(async (cb: (m: unknown) => Promise<void>) =>
    cb(manager),
  );
  const touch = jest.fn(async () => undefined);
  const service: AnimeAdminService = Object.assign(
    Object.create(AnimeAdminService.prototype),
    {
      resolveAnimeRecordId: async () => 'a1',
      dataSource: { transaction },
      touchAnimeLastEditedAt: touch,
    },
  );
  void Anime;
  return { service, subtitleRepo, transaction, touch, lockQb };
}

describe('insertSubtitlesBatch', () => {
  it('inserts new rows and skips existing or repeated episode numbers', async () => {
    const { service, transaction, touch, lockQb } = setup([1, 2]);
    const result = await service.insertSubtitlesBatch('a1', [
      { episode_number: 2, subtitle_link: 'x' },
      { episode_number: 3, subtitle_link: 'y', title: 'سه' },
      { episode_number: '3', subtitle_link: 'dup' },
      { episode_number: 4, subtitle_link: 'z' },
    ]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(lockQb.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(result.inserted).toBe(2);
    expect(result.skipped).toBe(2);
    expect(result.errors).toEqual([]);
    expect(result.items.map((i) => i.episode_number)).toEqual([3, 4]);
    expect(result.items[0]).toMatchObject({
      anime_id: 'a1',
      title: 'سه',
      subtitle_link: 'y',
    });
    expect(touch).toHaveBeenCalledWith('a1');
  });

  it('reports invalid episode numbers as errors without inserting them', async () => {
    const { service, subtitleRepo, touch } = setup([]);
    const result = await service.insertSubtitlesBatch('a1', [
      { episode_number: 'abc' },
      { episode_number: -1 },
      { episode_number: null },
    ]);
    expect(result.inserted).toBe(0);
    expect(result.errors).toHaveLength(3);
    expect(subtitleRepo.save).not.toHaveBeenCalled();
    expect(touch).not.toHaveBeenCalled();
  });

  it('returns an empty result for an empty payload', async () => {
    const { service, transaction } = setup([]);
    await expect(service.insertSubtitlesBatch('a1', [])).resolves.toEqual({
      inserted: 0,
      skipped: 0,
      items: [],
      errors: [],
    });
    expect(transaction).not.toHaveBeenCalled();
  });
});
