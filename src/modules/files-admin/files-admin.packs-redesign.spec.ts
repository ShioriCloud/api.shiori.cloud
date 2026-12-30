import { ConflictException, NotFoundException } from '@nestjs/common';
import type { FilePack } from '../../entities/file-pack.entity';
import {
  extractPackSlugFromSearch,
  FilesAdminService,
  normalizeFilePackSlug,
} from './files-admin.service';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

function pack(id: string, slug: string, title = slug): FilePack {
  return {
    id,
    slug,
    title,
    description: null,
    isActive: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    items: [],
  };
}

function qb(result: { raw?: unknown[]; many?: unknown[] }) {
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
  q.getRawMany = jest.fn(async () => result.raw ?? []);
  q.getMany = jest.fn(async () => result.many ?? []);
  return q;
}

function harness(
  initial: FilePack[] = [],
  opts: { stats?: unknown[]; animes?: unknown[] } = {},
) {
  const packs = initial.map((p) => ({ ...p }));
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
      ...pack('new-id', ''),
      ...data,
    })),
    save: jest.fn(async (row: FilePack) => {
      const i = packs.findIndex((p) => p.id === row.id);
      if (i >= 0) packs[i] = { ...row };
      else packs.push({ ...row });
      return row;
    }),
  };
  const packItemsRepo = {
    createQueryBuilder: jest.fn(() => qb({ raw: opts.stats ?? [] })),
    findOne: jest.fn(async () => null),
    save: jest.fn(async (x: unknown) => x),
    manager: {
      transaction: jest.fn(async (fn: (em: unknown) => Promise<void>) =>
        fn({ update: emUpdate, delete: jest.fn() }),
      ),
    },
  };
  const emUpdate = jest.fn(async () => ({ affected: 1 }));
  const filesRepo = { findOne: jest.fn(async () => null) };
  const animeRepo = {
    createQueryBuilder: jest.fn(() => qb({ many: opts.animes ?? [] })),
  };
  const service: FilesAdminService = Object.assign(
    Object.create(FilesAdminService.prototype),
    {
      packsRepo,
      packItemsRepo,
      filesRepo,
      animeRepo,
    },
  );
  return {
    packs,
    packsRepo,
    packItemsRepo,
    filesRepo,
    animeRepo,
    emUpdate,
    service,
  };
}

describe('file pack slug helpers', () => {
  it('normalizes slug', () => {
    expect(normalizeFilePackSlug(' Pack_Frieren S1_1080P ')).toBe(
      'frieren-s1-1080p',
    );
    expect(normalizeFilePackSlug('---')).toBe('');
  });
  it('extracts slug from pasted bot link', () => {
    expect(
      extractPackSlugFromSearch(
        'https://t.me/ShioriUploadBot?start=pack_frieren-s1',
      ),
    ).toBe('frieren-s1');
    expect(extractPackSlugFromSearch('pack_abc')).toBe('abc');
    expect(extractPackSlugFromSearch('frieren')).toBeNull();
  });
});

describe('FilesAdminService packs redesign', () => {
  it('lists packs with inactive/missing counts and linked anime without N+1', async () => {
    const h = harness([pack(ID_A, 'frieren-s1'), pack(ID_B, 'solo')], {
      stats: [{ pack_id: ID_A, total: '5', inactive: '2', missing: '1' }],
      animes: [
        {
          id: 7,
          title: 'فریرن',
          slug: 'frieren',
          episodePackLink: 'https://t.me/ShioriUploadBot?start=pack_frieren-s1',
        },
      ],
    });
    const rows = await h.service.listPacks();
    expect(rows[0]).toMatchObject({
      file_count: 5,
      inactive_file_count: 2,
      missing_file_count: 1,
      linked_animes: [{ id: '7', title: 'فریرن', slug: 'frieren' }],
    });
    expect(rows[1]).toMatchObject({ file_count: 0, linked_animes: [] });
    expect(h.packItemsRepo.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(h.animeRepo.createQueryBuilder).toHaveBeenCalledTimes(1);
  });

  it('searches by pasted pack link', async () => {
    const h = harness([pack(ID_A, 'frieren-s1'), pack(ID_B, 'solo')]);
    const rows = await h.service.listPacks({
      search: 'https://t.me/ShioriUploadBot?start=pack_solo',
    });
    expect(rows.map((r) => r.slug)).toEqual(['solo']);
  });

  it('getPack returns one pack and 404 when missing', async () => {
    const h = harness([pack(ID_A, 'frieren-s1')]);
    await expect(h.service.getPack(ID_A)).resolves.toMatchObject({ id: ID_A });
    await expect(h.service.getPack(ID_B)).rejects.toThrow(NotFoundException);
  });

  it('createPack normalizes slug and rejects duplicates case-insensitively', async () => {
    const h = harness([pack(ID_A, 'frieren-s1')]);
    const row = await h.service.createPack({
      slug: 'Solo Leveling',
      title: 'سولو',
    });
    expect(row.slug).toBe('solo-leveling');
    await expect(
      h.service.createPack({ slug: 'FRIEREN-S1', title: 'x' }),
    ).rejects.toThrow(ConflictException);
  });

  it('upsert with id edits only that pack, 404 if missing, 409 on duplicate slug', async () => {
    const h = harness([pack(ID_A, 'frieren-s1'), pack(ID_B, 'solo')]);
    await expect(
      h.service.upsertPack({
        id: '33333333-3333-4333-8333-333333333333',
        slug: 'brand-new',
        title: 'x',
        description: null,
        is_active: true,
      }),
    ).rejects.toThrow(NotFoundException);
    expect(h.packs).toHaveLength(2);
    await expect(
      h.service.upsertPack({
        id: ID_A,
        slug: 'Solo',
        title: 'x',
        description: null,
        is_active: true,
      }),
    ).rejects.toThrow(ConflictException);
    const saved = await h.service.upsertPack({
      id: ID_A,
      slug: 'Frieren S2',
      title: 'ف',
      description: null,
      is_active: true,
    });
    expect(saved.slug).toBe('frieren-s2');
  });

  it('upsert without id still reuses pack by slug (anime editor)', async () => {
    const h = harness([pack(ID_A, 'frieren-s1')]);
    const saved = await h.service.upsertPack({
      slug: 'frieren-s1',
      title: 'جدید',
      description: null,
      is_active: true,
    });
    expect(saved.id).toBe(ID_A);
    expect(h.packs).toHaveLength(1);
  });

  it('reorder runs inside one transaction', async () => {
    const h = harness([pack(ID_A, 'a')]);
    await h.service.reorderPackItems(ID_A, { ordered_file_keys: ['k2', 'k1'] });
    expect(h.packItemsRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(h.emUpdate).toHaveBeenCalledTimes(2);
  });

  it('addPackItem validates file existence and skips duplicates', async () => {
    const h = harness([pack(ID_A, 'a')]);
    (h.packsRepo.findOne as jest.Mock) = jest.fn(async () => pack(ID_A, 'a'));
    await expect(
      h.service.addPackItem(ID_A, { file_key: 'nope', sort_order: 1 }),
    ).rejects.toThrow(NotFoundException);
    (h.filesRepo.findOne as jest.Mock) = jest.fn(async () => ({ key: 'k1' }));
    (h.packItemsRepo.findOne as jest.Mock) = jest.fn(async () => ({
      packId: ID_A,
      fileKey: 'k1',
    }));
    await h.service.addPackItem(ID_A, { file_key: 'k1', sort_order: 1 });
    expect(h.packItemsRepo.save).not.toHaveBeenCalled();
  });
});
