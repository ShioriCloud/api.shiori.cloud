import { ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { MediaAsset } from '../../entities';
import { BulkDeleteMediaDto, ListMediaQueryDto } from './media-admin.dto';
import { MediaAdminService } from './media-admin.service';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';

function makeAsset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  const id = overrides.id ?? ID_1;
  return {
    id,
    fileName: 'frieren.webp',
    originalName: 'frieren.webp',
    mimetype: 'image/webp',
    url: `https://api.shiori.cloud/api/v1/media/serve/${id}`,
    storagePath: 'media/frieren.webp',
    size: '420000',
    altText: 'پوستر فریرن',
    caption: null,
    uploadedBy: '100',
    createdAt: new Date('2026-12-20T10:00:00.000Z'),
    updatedAt: new Date('2026-12-20T10:00:00.000Z'),
    ...overrides,
  };
}

function makeHarness(options?: {
  assets?: MediaAsset[];
  queryResults?: unknown[][];
  channelPosterInUse?: boolean;
}) {
  const assets = options?.assets ?? [makeAsset()];
  const queryCalls: Array<{ sql: string; params: unknown[] }> = [];
  let queryIndex = 0;
  const queryResults = options?.queryResults ?? [[], [], [], [], [], []];

  const qb: Record<string, jest.Mock> = {
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    skip: jest.fn(),
    take: jest.fn(),
    getManyAndCount: jest.fn(async () => [assets, assets.length]),
  };
  qb.andWhere.mockReturnValue(qb);
  qb.orderBy.mockReturnValue(qb);
  qb.skip.mockReturnValue(qb);
  qb.take.mockReturnValue(qb);

  const manager = {
    query: jest.fn(async (sql: string, params: unknown[]) => {
      queryCalls.push({ sql, params });
      const res = queryResults[queryIndex] ?? [];
      queryIndex += 1;
      return res;
    }),
    existsBy: jest.fn(async () => Boolean(options?.channelPosterInUse)),
  };

  const mediaRepo = {
    manager,
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn(
      async ({ where }: { where: { id: string } }) =>
        assets.find((a) => a.id === where.id) ?? null,
    ),
    find: jest.fn(async () => assets),
    save: jest.fn(async (entity: MediaAsset) => entity),
    delete: jest.fn(async () => ({ affected: 1 })),
  };

  const storage = {
    getPublicUrl: jest.fn(
      (id: string) => `https://api.shiori.cloud/api/v1/media/serve/${id}`,
    ),
    saveImage: jest.fn(async (file: Express.Multer.File) => ({
      fileName: 'replaced-file.png',
      storagePath: 'media/replaced-file.png',
      absolutePath: '/tmp/media/replaced-file.png',
      mimetype: file.mimetype,
      size: file.buffer.length,
    })),
    fileExists: jest.fn(() => true),
    deleteFile: jest.fn(async () => undefined),
  };

  const service = new MediaAdminService(mediaRepo as never, storage as never);

  return { service, mediaRepo, storage, manager, queryCalls, qb };
}

describe('MediaAdmin DTO validation', () => {
  it('transforms include_usage=1 to boolean true', async () => {
    const dto = plainToInstance(ListMediaQueryDto, { include_usage: '1' });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.include_usage).toBe(true);
  });

  it('rejects invalid UUIDs in BulkDeleteMediaDto', async () => {
    const dto = plainToInstance(BulkDeleteMediaDto, { ids: ['not-a-uuid'] });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('accepts valid UUIDs in BulkDeleteMediaDto', async () => {
    const dto = plainToInstance(BulkDeleteMediaDto, { ids: [ID_1, ID_2] });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});

describe('MediaAdminService usage, replace, and delete', () => {
  it('getUsage finds references across anime, drafts, genres, translators, home blocks, and boot quotes', async () => {
    const asset = makeAsset({ id: ID_1 });
    const { service, queryCalls } = makeHarness({
      assets: [asset],
      queryResults: [
        [
          {
            id: 'a-1',
            title: 'Frieren',
            cover_image: `${asset.url}?v=12345`,
            featured_image: asset.url,
            channel_poster_media_id: ID_1,
          },
        ],
        [
          {
            id: 'd-1',
            anime_id: 'a-1',
            episode_number: 5,
            poster_media_id: ID_1,
          },
        ],
        [
          {
            id: 'g-1',
            slug: 'fantasy',
            name_fa: 'فانتزی',
            name_en: 'Fantasy',
            image_url: asset.url,
          },
        ],
        [
          {
            id: 't-1',
            name: 'مترجم نمونه',
            avatar_url: asset.url,
            cover_url: null,
          },
        ],
        [
          {
            id: 'h-1',
            type: 'cta_banner',
            title: 'بنر ویژه',
            image_url: asset.url,
          },
        ],
        [
          {
            id: 'b-1',
            attribution: 'فریرن',
            text: 'نقل‌قول',
            image_url: asset.url,
          },
        ],
      ],
    });

    const usage = await service.getUsage(ID_1);
    expect(queryCalls).toHaveLength(6);
    expect(usage.id).toBe(ID_1);
    expect(usage.usage_count).toBe(8);
    expect(usage.items.map((i) => i.kind)).toEqual([
      'anime_cover',
      'anime_featured',
      'anime_channel_poster',
      'channel_post_draft',
      'genre',
      'translator_avatar',
      'home_block',
      'boot_quote',
    ]);
  });

  it('list omits usage queries by default and batches them when include_usage is true', async () => {
    const asset1 = makeAsset({ id: ID_1 });
    const asset2 = makeAsset({ id: ID_2, fileName: 'dandadan.jpg' });

    const h1 = makeHarness({ assets: [asset1, asset2] });
    const res1 = await h1.service.list({ page: 1, limit: 10 });
    expect(h1.queryCalls).toHaveLength(0);
    expect(res1.items[0].usage_count).toBeUndefined();

    const h2 = makeHarness({
      assets: [asset1, asset2],
      queryResults: [
        [
          {
            id: 'a-1',
            title: 'Frieren',
            cover_image: asset1.url,
            featured_image: null,
            channel_poster_media_id: null,
          },
        ],
        [],
        [],
        [],
        [],
        [],
      ],
    });
    const res2 = await h2.service.list({
      page: 1,
      limit: 10,
      include_usage: true,
    });
    expect(h2.queryCalls).toHaveLength(6);
    expect(res2.items[0].usage_count).toBe(1);
    expect(res2.items[1].usage_count).toBe(0);
  });

  it('replace updates bytes, mime, size, and updatedAt while keeping id and url', async () => {
    const asset = makeAsset({ id: ID_1, storagePath: 'media/old.webp' });
    const oldUpdatedAt = asset.updatedAt.toISOString();
    const { service, storage } = makeHarness({ assets: [asset] });

    const fakeFile = {
      originalname: 'updated.png',
      mimetype: 'image/png',
      buffer: Buffer.from('1234567890'),
      size: 10,
    } as Express.Multer.File;

    const updated = await service.replace(ID_1, fakeFile, '999');
    expect(updated.id).toBe(ID_1);
    expect(updated.url).toBe(asset.url);
    expect(updated.mimetype).toBe('image/png');
    expect(updated.size).toBe(10);
    expect(updated.original_name).toBe('updated.png');
    expect(updated.updated_at).not.toBe(oldUpdatedAt);
    expect(storage.deleteFile).toHaveBeenCalledWith('media/old.webp');
  });

  it('replace rejects with ConflictException when image is used as channel poster', async () => {
    const asset = makeAsset({ id: ID_1 });
    const { service, storage } = makeHarness({
      assets: [asset],
      channelPosterInUse: true,
    });

    const fakeFile = {
      originalname: 'updated.png',
      mimetype: 'image/png',
      buffer: Buffer.from('1234'),
      size: 4,
    } as Express.Multer.File;

    await expect(service.replace(ID_1, fakeFile, '999')).rejects.toThrow(
      ConflictException,
    );
    expect(storage.saveImage).not.toHaveBeenCalled();
  });

  it('replace throws NotFoundException for unknown id', async () => {
    const { service } = makeHarness({ assets: [] });
    await expect(
      service.replace(ID_3, {} as Express.Multer.File, '999'),
    ).rejects.toThrow(NotFoundException);
  });

  it('delete refuses when image is in use unless force is true', async () => {
    const asset = makeAsset({ id: ID_1 });
    const queryResults = [
      [
        {
          id: 'a-1',
          title: 'Frieren',
          cover_image: asset.url,
          featured_image: null,
          channel_poster_media_id: null,
        },
      ],
      [],
      [],
      [],
      [],
      [],
    ];

    const h1 = makeHarness({ assets: [asset], queryResults });
    await expect(h1.service.delete(ID_1)).rejects.toThrow(ConflictException);
    expect(h1.mediaRepo.delete).not.toHaveBeenCalled();

    const h2 = makeHarness({ assets: [asset], queryResults });
    await h2.service.delete(ID_1, { force: true });
    expect(h2.mediaRepo.delete).toHaveBeenCalledWith({ id: ID_1 });
    expect(h2.storage.deleteFile).toHaveBeenCalledWith(asset.storagePath);
  });

  it('bulkDelete deletes unused images, skips in-use images with details, and reports not_found', async () => {
    const used = makeAsset({ id: ID_1, storagePath: 'media/used.webp' });
    const unused = makeAsset({ id: ID_2, storagePath: 'media/unused.webp' });
    const { service, mediaRepo, storage } = makeHarness({
      assets: [used, unused],
      queryResults: [
        [
          {
            id: 'a-1',
            title: 'Frieren',
            cover_image: used.url,
            featured_image: null,
            channel_poster_media_id: null,
          },
        ],
        [],
        [],
        [],
        [],
        [],
      ],
    });

    const result = await service.bulkDelete([ID_1, ID_2, ID_3]);
    expect(result.deleted).toBe(1);
    expect(result.skipped_in_use).toBe(1);
    expect(result.not_found).toBe(1);
    expect(result.results).toEqual([
      {
        id: ID_1,
        status: 'skipped_in_use',
        usage_count: 1,
        usage: [
          {
            kind: 'anime_cover',
            label: 'Frieren',
            entity_id: 'a-1',
            href_hint: '/admin/anime/a-1',
          },
        ],
      },
      { id: ID_2, status: 'deleted' },
      { id: ID_3, status: 'not_found' },
    ]);
    expect(mediaRepo.delete).toHaveBeenCalledTimes(1);
    expect(mediaRepo.delete).toHaveBeenCalledWith({ id: ID_2 });
    expect(storage.deleteFile).toHaveBeenCalledWith('media/unused.webp');
  });
});
