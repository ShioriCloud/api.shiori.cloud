import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListBotFilesQueryDto } from './files-admin.dto';
import { FilesAdminService } from './files-admin.service';

type Call = { sql: string; params?: Record<string, unknown> };

function makeQueryBuilder(calls: Call[]) {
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
  return qb;
}

function makeService(calls: Call[], usedKeys: string[] = []) {
  const qb = makeQueryBuilder(calls);
  const filesRepo = { createQueryBuilder: jest.fn(() => qb) };
  const service: FilesAdminService = Object.assign(
    Object.create(FilesAdminService.prototype),
    {
      filesRepo,
      getReferencedFileKeysSet: jest.fn(async () => new Set(usedKeys)),
      countReferencesByKeysBatch: jest.fn(async () => new Map()),
    },
  );
  return { service, qb };
}

const sqls = (calls: Call[]) => calls.map((c) => c.sql).join('\n');

describe('FilesAdminService.listBotFiles stale / zero-download filters', () => {
  it('does not apply stale or zero-download filters by default', async () => {
    const calls: Call[] = [];
    const { service } = makeService(calls);
    await service.listBotFiles({ page: 1, limit: 20 });
    expect(sqls(calls)).not.toContain("INTERVAL '30 days'");
    expect(sqls(calls)).not.toContain('COALESCE(f.downloads, 0) = 0');
  });

  it('applies the 30-day stale filter when staleOnly is true', async () => {
    const calls: Call[] = [];
    const { service } = makeService(calls);
    await service.listBotFiles({ page: 1, limit: 20, staleOnly: true });
    const joined = sqls(calls);
    expect(joined).toContain('f.isActive = true');
    expect(joined).toContain("INTERVAL '30 days'");
  });

  it('applies the zero-download filter when zeroDownloads is true', async () => {
    const calls: Call[] = [];
    const { service } = makeService(calls);
    await service.listBotFiles({ page: 1, limit: 20, zeroDownloads: true });
    expect(sqls(calls)).toContain('COALESCE(f.downloads, 0) = 0');
  });

  it('combines orphanOnly with staleOnly', async () => {
    const calls: Call[] = [];
    const { service } = makeService(calls, ['used-key']);
    await service.listBotFiles({
      page: 1,
      limit: 20,
      orphanOnly: true,
      staleOnly: true,
    });
    const joined = sqls(calls);
    expect(joined).toContain('f.key NOT IN (:...orphanExcludeKeys)');
    expect(joined).toContain("INTERVAL '30 days'");
  });

  it('accepts staleOnly and zeroDownloads query strings on the bot files DTO', async () => {
    const dto = plainToInstance(ListBotFilesQueryDto, {
      staleOnly: 'true',
      zeroDownloads: 'true',
      orphanOnly: 'true',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.staleOnly).toBe(true);
    expect(dto.zeroDownloads).toBe(true);
    expect(dto.orphanOnly).toBe(true);
  });
});
