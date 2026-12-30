import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BulkBotFileStatusDto, ListBotFilesQueryDto } from './files-admin.dto';
import { FilesAdminService } from './files-admin.service';

type Call = { sql: string; params?: Record<string, unknown> };

function makeListService(calls: Call[], usedKeys: string[] = []) {
  const qb: Record<string, unknown> = {};
  const chain = () => qb;
  qb.andWhere = jest.fn((sql: string, params?: Record<string, unknown>) => {
    calls.push({ sql, params });
    return qb;
  });
  qb.clone = jest.fn(chain);
  qb.getCount = jest.fn(async () => 0);
  qb.orderBy = jest.fn(chain);
  qb.addOrderBy = jest.fn(chain);
  qb.skip = jest.fn(chain);
  qb.take = jest.fn(chain);
  qb.getMany = jest.fn(async () => []);
  const service: FilesAdminService = Object.assign(
    Object.create(FilesAdminService.prototype),
    {
      filesRepo: { createQueryBuilder: jest.fn(() => qb) },
      getReferencedFileKeysSet: jest.fn(async () => new Set(usedKeys)),
      countReferencesByKeysBatch: jest.fn(async () => new Map()),
      getCatalogRefsForKeys: jest.fn(async () => new Map()),
      appendFilePackCatalogRefs: jest.fn(async () => undefined),
    },
  );
  return service;
}

describe('bot files: inactive-but-referenced filter and link search', () => {
  it('filters inactive files that are still referenced', async () => {
    const calls: Call[] = [];
    const service = makeListService(calls, ['a', 'b']);
    await service.listBotFiles({
      page: 1,
      limit: 20,
      inactiveReferenced: true,
    });
    const sql = calls.map((c) => c.sql).join('\n');
    expect(sql).toContain('f.isActive = false');
    expect(sql).toContain('f.key IN (:...inactiveReferencedKeys)');
    expect(
      calls.find((c) => c.params?.inactiveReferencedKeys)?.params
        ?.inactiveReferencedKeys,
    ).toEqual(['a', 'b']);
  });

  it('returns nothing when no file is referenced', async () => {
    const calls: Call[] = [];
    const service = makeListService(calls, []);
    await service.listBotFiles({
      page: 1,
      limit: 20,
      inactiveReferenced: true,
    });
    expect(calls.map((c) => c.sql)).toContain('1 = 0');
  });

  it('does not apply the filter by default', async () => {
    const calls: Call[] = [];
    const service = makeListService(calls, ['a']);
    await service.listBotFiles({ page: 1, limit: 20 });
    expect(calls.map((c) => c.sql).join('\n')).not.toContain(
      'inactiveReferencedKeys',
    );
  });

  it.each([
    ['https://t.me/ShioriUploadBot?start=get_k7f3a9', 'k7f3a9'],
    ['get_k7f3a9', 'k7f3a9'],
    ['plain name', 'plain'],
  ])('normalizes search %s', async (input, expected) => {
    const calls: Call[] = [];
    const service = makeListService(calls);
    await service.listBotFiles({ page: 1, limit: 20, search: input });
    const like = calls.find((c) => c.params && 'fileLike0' in c.params);
    expect(like?.params?.fileLike0).toBe('%' + expected + '%');
  });

  it('accepts inactiveReferenced on the DTO', async () => {
    const dto = plainToInstance(ListBotFilesQueryDto, {
      inactiveReferenced: 'true',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.inactiveReferenced).toBe(true);
  });
});

describe('bot files: deactivation keeps last_accessed', () => {
  it('does not overwrite lastAccessed when deactivating', async () => {
    const before = new Date('2026-01-01T00:00:00Z');
    const file = { key: 'k1', isActive: true, lastAccessed: before };
    const save = jest.fn(async (f: unknown) => f);
    const service: FilesAdminService = Object.assign(
      Object.create(FilesAdminService.prototype),
      {
        filesRepo: { findOne: jest.fn(async () => file), save },
        countReferencesByKeysBatch: jest.fn(async () => new Map()),
        mapFileDetail: jest.fn((f: unknown) => f),
      },
    );
    await service.deactivateBotFile('k1');
    expect(file.isActive).toBe(false);
    expect(file.lastAccessed).toBe(before);
  });
});

describe('bot files: bulk status', () => {
  function makeBulkService(rows: { key: string; isActive: boolean }[]) {
    const execute = jest.fn(async () => ({}));
    const ub: Record<string, unknown> = {};
    ub.update = jest.fn(() => ub);
    ub.set = jest.fn(() => ub);
    ub.where = jest.fn(() => ub);
    ub.execute = execute;
    const service: FilesAdminService = Object.assign(
      Object.create(FilesAdminService.prototype),
      {
        filesRepo: {
          find: jest.fn(async () => rows),
          createQueryBuilder: jest.fn(() => ub),
        },
      },
    );
    return { service, execute, ub };
  }

  it('updates only files whose status differs and reports missing keys', async () => {
    const { service, execute, ub } = makeBulkService([
      { key: 'a', isActive: true },
      { key: 'b', isActive: false },
    ]);
    const res = await service.bulkSetBotFileStatus(
      ['a', 'b', 'zzz', 'a'],
      false,
    );
    expect(res).toEqual({
      updated: ['a'],
      unchanged: ['b'],
      missing: ['zzz'],
      is_active: false,
    });
    expect(ub.where).toHaveBeenCalledWith('key IN (:...keys)', {
      keys: ['a'],
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('skips the update when nothing changes', async () => {
    const { service, execute } = makeBulkService([
      { key: 'a', isActive: false },
    ]);
    const res = await service.bulkSetBotFileStatus(['a'], false);
    expect(res.updated).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects an empty key list', async () => {
    const { service } = makeBulkService([]);
    await expect(service.bulkSetBotFileStatus([' '], true)).rejects.toThrow();
  });

  it('validates the bulk DTO', async () => {
    const ok = plainToInstance(BulkBotFileStatusDto, {
      keys: ['a'],
      active: false,
    });
    expect(await validate(ok)).toHaveLength(0);
    const bad = plainToInstance(BulkBotFileStatusDto, {
      keys: 'a',
      active: 'no',
    });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
