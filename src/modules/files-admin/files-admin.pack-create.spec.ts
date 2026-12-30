import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';
import type { FilePack } from '../../entities/file-pack.entity';
import { CreateFilePackDto } from './files-admin.dto';
import { FilesAdminService } from './files-admin.service';

function makeFilesAdminHarness(initialPacks: FilePack[] = []) {
  const packs = initialPacks.map((p) => ({ ...p }));

  const packsRepo = {
    find: jest.fn(async () => packs.map((p) => ({ ...p }))),
    findOne: jest.fn(
      async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id) return packs.find((p) => p.id === where.id) ?? null;
        if (where.slug) return packs.find((p) => p.slug === where.slug) ?? null;
        return null;
      },
    ),
    create: jest.fn((data?: Partial<FilePack>) => ({
      id: `pack-${packs.length + 1}`,
      createdAt: new Date('2026-12-28T10:00:00.000Z'),
      isActive: true,
      description: null,
      ...data,
    })),
    save: jest.fn(async (row: FilePack) => {
      const idx = packs.findIndex((p) => p.id === row.id);
      if (idx >= 0) {
        packs[idx] = { ...row };
      } else {
        packs.push({ ...row });
      }
      return row;
    }),
  };

  const qb = () => {
    const q: Record<string, unknown> = {};
    for (const m of [
      'leftJoin',
      'select',
      'addSelect',
      'where',
      'andWhere',
      'groupBy',
    ]) {
      q[m] = jest.fn(() => q);
    }
    q.getRawMany = jest.fn(async () => []);
    q.getMany = jest.fn(async () => []);
    return q;
  };
  const packItemsRepo = {
    count: jest.fn(async () => 0),
    createQueryBuilder: jest.fn(qb),
  };
  const animeRepo = { createQueryBuilder: jest.fn(qb) };

  const service: FilesAdminService = Object.assign(
    Object.create(FilesAdminService.prototype),
    { packsRepo, packItemsRepo, animeRepo },
  );

  return { packs, packsRepo, packItemsRepo, service };
}

describe('FilesAdminService.createPack', () => {
  it('creates a new pack and returns FilePackRow shape with default is_active=true', async () => {
    const { service, packs } = makeFilesAdminHarness();

    const row = await service.createPack({
      slug: '  season-pack  ',
      title: '  پک فصل  ',
      description: '  توضیحات  ',
    });

    expect(row).toEqual({
      id: 'pack-1',
      slug: 'season-pack',
      title: 'پک فصل',
      description: 'توضیحات',
      is_active: true,
      created_at: '2026-12-28T10:00:00.000Z',
      file_count: 0,
      inactive_file_count: 0,
      missing_file_count: 0,
      linked_animes: [],
    });
    expect(packs).toHaveLength(1);
  });

  it('throws 409 ConflictException when slug already exists', async () => {
    const { service } = makeFilesAdminHarness([
      {
        id: 'existing-id',
        slug: 'dup-pack',
        title: 'Existing',
        description: null,
        isActive: true,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        items: [],
      },
    ]);

    await expect(
      service.createPack({
        slug: 'dup-pack',
        title: 'New Title',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('maps Postgres unique violation (23505) to 409 ConflictException', async () => {
    const { service, packsRepo } = makeFilesAdminHarness();
    packsRepo.save.mockRejectedValueOnce({ code: '23505' });

    await expect(
      service.createPack({ slug: 'race-pack', title: 'Race' }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects empty/whitespace slug or title with 400', async () => {
    const { service } = makeFilesAdminHarness();

    await expect(
      service.createPack({ slug: '   ', title: 'Valid' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createPack({ slug: 'valid-slug', title: '  ' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps upsertPack overwriting by slug unchanged', async () => {
    const { service, packs } = makeFilesAdminHarness([
      {
        id: 'existing-id',
        slug: 'shared-slug',
        title: 'Old Title',
        description: 'Old Desc',
        isActive: true,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        items: [],
      },
    ]);

    const updated = await service.upsertPack({
      slug: 'shared-slug',
      title: 'Updated Title',
      description: null,
      is_active: false,
    });

    expect(updated).toMatchObject({
      id: 'existing-id',
      slug: 'shared-slug',
      title: 'Updated Title',
      description: null,
      is_active: false,
    });
    expect(packs).toHaveLength(1);
  });

  it('validates CreateFilePackDto and rejects empty slug via ValidationPipe', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });

    await expect(
      pipe.transform(
        { slug: '   ', title: 'Valid' },
        { type: 'body', metatype: CreateFilePackDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const valid = await pipe.transform(
      { slug: '  my-pack  ', title: '  My Pack  ' },
      { type: 'body', metatype: CreateFilePackDto },
    );
    expect(valid).toMatchObject({ slug: 'my-pack', title: 'My Pack' });
  });
});
