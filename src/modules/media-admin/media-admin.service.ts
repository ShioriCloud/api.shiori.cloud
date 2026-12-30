import { randomUUID } from 'crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Anime, ChannelPostDraft, MediaAsset } from '../../entities';
import { ListMediaQueryDto, UpdateMediaDto } from './media-admin.dto';
import { MediaStorageService } from './media-storage.service';

export type MediaAssetRow = {
  id: string;
  file_name: string;
  original_name: string | null;
  mimetype: string;
  url: string;
  alt_text: string | null;
  caption: string | null;
  size: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  usage_count?: number;
};

export type MediaUsageKind =
  | 'anime_cover'
  | 'anime_featured'
  | 'anime_channel_poster'
  | 'channel_post_draft'
  | 'genre'
  | 'translator_avatar'
  | 'translator_cover'
  | 'home_block'
  | 'boot_quote';

export type MediaUsageItem = {
  kind: MediaUsageKind;
  label: string;
  entity_id: string;
  href_hint: string;
};

export type MediaUsageResponse = {
  id: string;
  usage_count: number;
  items: MediaUsageItem[];
};

export type BulkDeleteMediaResultItem =
  | { id: string; status: 'deleted' }
  | { id: string; status: 'not_found' }
  | {
      id: string;
      status: 'skipped_in_use';
      usage_count: number;
      usage: MediaUsageItem[];
    };

export type BulkDeleteMediaResponse = {
  deleted: number;
  skipped_in_use: number;
  not_found: number;
  results: BulkDeleteMediaResultItem[];
};

const SERVE_ID_REGEX = new RegExp('/media/serve/([0-9a-fA-F-]{36})', 'i');

function normalizeMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  return url.trim().split(/[?#]/)[0];
}

@Injectable()
export class MediaAdminService {
  constructor(
    @InjectRepository(MediaAsset)
    private readonly mediaRepo: Repository<MediaAsset>,
    private readonly storage: MediaStorageService,
  ) {}

  private mapRow(asset: MediaAsset, usageCount?: number): MediaAssetRow {
    const row: MediaAssetRow = {
      id: asset.id,
      file_name: asset.fileName,
      original_name: asset.originalName,
      mimetype: asset.mimetype,
      url: asset.url,
      alt_text: asset.altText,
      caption: asset.caption,
      size: asset.size != null ? Number(asset.size) : 0,
      uploaded_by: asset.uploadedBy,
      created_at: asset.createdAt?.toISOString?.() ?? new Date(0).toISOString(),
      updated_at: asset.updatedAt?.toISOString?.() ?? new Date(0).toISOString(),
    };
    if (usageCount !== undefined) {
      row.usage_count = usageCount;
    }
    return row;
  }

  private async isChannelPosterInUse(id: string): Promise<boolean> {
    return (
      (await this.mediaRepo.manager.existsBy(Anime, {
        channelPosterMediaId: id,
      })) ||
      (await this.mediaRepo.manager.existsBy(ChannelPostDraft, {
        posterMediaId: id,
      }))
    );
  }

  /**
   * Batched usage lookup across all entities referencing media assets by FK id
   * or by public serve URL. Runs 6 parallel queries regardless of batch size.
   */
  async getUsageMapForAssets(
    assets: MediaAsset[],
  ): Promise<Map<string, MediaUsageItem[]>> {
    const usageMap = new Map<string, MediaUsageItem[]>();
    if (!assets.length) return usageMap;

    const idSet = new Set<string>();
    const ids: string[] = [];
    const idsLower: string[] = [];
    const urlToIds = new Map<string, Set<string>>();

    for (const asset of assets) {
      const lower = asset.id.toLowerCase();
      if (!idSet.has(lower)) {
        idSet.add(lower);
        ids.push(asset.id);
        idsLower.push(lower);
      }
      usageMap.set(asset.id, []);

      for (const candidate of [
        asset.url,
        this.storage.getPublicUrl(asset.id),
      ]) {
        const norm = normalizeMediaUrl(candidate);
        if (!norm) continue;
        let set = urlToIds.get(norm);
        if (!set) {
          set = new Set<string>();
          urlToIds.set(norm, set);
        }
        set.add(asset.id);
      }
    }

    const lowerToCanonicalId = new Map<string, string>(
      assets.map((a) => [a.id.toLowerCase(), a.id]),
    );
    const urls = Array.from(urlToIds.keys());

    const resolveUrlAssetIds = (
      rawUrl: string | null | undefined,
    ): string[] => {
      if (!rawUrl) return [];
      const matched = new Set<string>();
      const norm = normalizeMediaUrl(rawUrl);
      const exact = urlToIds.get(norm);
      if (exact) {
        for (const id of exact) matched.add(id);
      }
      const m = SERVE_ID_REGEX.exec(rawUrl);
      if (m?.[1]) {
        const canonical = lowerToCanonicalId.get(m[1].toLowerCase());
        if (canonical) matched.add(canonical);
      }
      return Array.from(matched);
    };

    const addUsage = (assetId: string, item: MediaUsageItem) => {
      const list = usageMap.get(assetId);
      if (list) list.push(item);
    };

    const manager = this.mediaRepo.manager;

    const [
      animeRows,
      draftRows,
      genreRows,
      translatorRows,
      homeBlockRows,
      bootQuoteRows,
    ] = await Promise.all([
      manager.query<
        Array<{
          id: string;
          title: string;
          cover_image: string | null;
          featured_image: string | null;
          channel_poster_media_id: string | null;
        }>
      >(
        `SELECT id, title, cover_image, featured_image, channel_poster_media_id
         FROM anime
         WHERE channel_poster_media_id = ANY($1::uuid[])
            OR split_part(COALESCE(cover_image, ''), '?', 1) = ANY($2::text[])
            OR split_part(COALESCE(featured_image, ''), '?', 1) = ANY($2::text[])
            OR lower(COALESCE(substring(cover_image FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($3::text[])
            OR lower(COALESCE(substring(featured_image FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($3::text[])`,
        [ids, urls, idsLower],
      ),
      manager.query<
        Array<{
          id: string;
          anime_id: string;
          episode_number: string | number;
          poster_media_id: string;
        }>
      >(
        `SELECT id, anime_id, episode_number, poster_media_id
         FROM channel_post_drafts
         WHERE poster_media_id = ANY($1::uuid[])`,
        [ids],
      ),
      manager.query<
        Array<{
          id: string;
          slug: string;
          name_fa: string | null;
          name_en: string | null;
          image_url: string | null;
        }>
      >(
        `SELECT id, slug, name_fa, name_en, image_url
         FROM genres
         WHERE split_part(COALESCE(image_url, ''), '?', 1) = ANY($1::text[])
            OR lower(COALESCE(substring(image_url FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($2::text[])`,
        [urls, idsLower],
      ),
      manager.query<
        Array<{
          id: string;
          name: string;
          avatar_url: string | null;
          cover_url: string | null;
        }>
      >(
        `SELECT id, name, avatar_url, cover_url
         FROM translators
         WHERE split_part(COALESCE(avatar_url, ''), '?', 1) = ANY($1::text[])
            OR split_part(COALESCE(cover_url, ''), '?', 1) = ANY($1::text[])
            OR lower(COALESCE(substring(avatar_url FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($2::text[])
            OR lower(COALESCE(substring(cover_url FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($2::text[])`,
        [urls, idsLower],
      ),
      manager.query<
        Array<{
          id: string;
          type: string;
          title: string | null;
          image_url: string | null;
        }>
      >(
        `SELECT id, type, title, config->>'image_url' AS image_url
         FROM home_blocks
         WHERE split_part(COALESCE(config->>'image_url', ''), '?', 1) = ANY($1::text[])
            OR lower(COALESCE(substring(config->>'image_url' FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($2::text[])`,
        [urls, idsLower],
      ),
      manager.query<
        Array<{
          id: string;
          attribution: string;
          text: string;
          image_url: string | null;
        }>
      >(
        `SELECT id, attribution, text, image_url
         FROM boot_quotes
         WHERE split_part(COALESCE(image_url, ''), '?', 1) = ANY($1::text[])
            OR lower(COALESCE(substring(image_url FROM '/media/serve/([0-9a-fA-F-]{36})'), '')) = ANY($2::text[])`,
        [urls, idsLower],
      ),
    ]);

    for (const row of animeRows) {
      const href = `/admin/anime/${row.id}`;
      for (const assetId of resolveUrlAssetIds(row.cover_image)) {
        addUsage(assetId, {
          kind: 'anime_cover',
          label: row.title,
          entity_id: row.id,
          href_hint: href,
        });
      }
      for (const assetId of resolveUrlAssetIds(row.featured_image)) {
        addUsage(assetId, {
          kind: 'anime_featured',
          label: row.title,
          entity_id: row.id,
          href_hint: href,
        });
      }
      if (row.channel_poster_media_id) {
        const canonical = lowerToCanonicalId.get(
          row.channel_poster_media_id.toLowerCase(),
        );
        if (canonical) {
          addUsage(canonical, {
            kind: 'anime_channel_poster',
            label: row.title,
            entity_id: row.id,
            href_hint: href,
          });
        }
      }
    }

    for (const row of draftRows) {
      const canonical = lowerToCanonicalId.get(
        row.poster_media_id.toLowerCase(),
      );
      if (canonical) {
        addUsage(canonical, {
          kind: 'channel_post_draft',
          label: `پیش‌نویس کانال (قسمت ${row.episode_number})`,
          entity_id: row.id,
          href_hint: `/admin/anime/${row.anime_id}`,
        });
      }
    }

    for (const row of genreRows) {
      const label = row.name_fa || row.name_en || row.slug;
      for (const assetId of resolveUrlAssetIds(row.image_url)) {
        addUsage(assetId, {
          kind: 'genre',
          label,
          entity_id: row.id,
          href_hint: '/admin/genres',
        });
      }
    }

    for (const row of translatorRows) {
      for (const assetId of resolveUrlAssetIds(row.avatar_url)) {
        addUsage(assetId, {
          kind: 'translator_avatar',
          label: row.name,
          entity_id: row.id,
          href_hint: '/admin/translators',
        });
      }
      for (const assetId of resolveUrlAssetIds(row.cover_url)) {
        addUsage(assetId, {
          kind: 'translator_cover',
          label: row.name,
          entity_id: row.id,
          href_hint: '/admin/translators',
        });
      }
    }

    for (const row of homeBlockRows) {
      const fallback =
        row.type === 'cta_banner' ? 'بنر صفحهٔ اصلی' : 'کارت صفحهٔ اصلی';
      const label = row.title?.trim() || fallback;
      for (const assetId of resolveUrlAssetIds(row.image_url)) {
        addUsage(assetId, {
          kind: 'home_block',
          label,
          entity_id: row.id,
          href_hint: '/admin/home',
        });
      }
    }

    for (const row of bootQuoteRows) {
      const label =
        row.attribution?.trim() || row.text?.trim().slice(0, 48) || 'پیام شروع';
      for (const assetId of resolveUrlAssetIds(row.image_url)) {
        addUsage(assetId, {
          kind: 'boot_quote',
          label,
          entity_id: row.id,
          href_hint: '/admin/boot-quotes',
        });
      }
    }

    return usageMap;
  }

  async getUsage(id: string): Promise<MediaUsageResponse> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('media not found');

    const map = await this.getUsageMapForAssets([asset]);
    const items = map.get(asset.id) ?? [];
    return {
      id: asset.id,
      usage_count: items.length,
      items,
    };
  }

  async list(query: ListMediaQueryDto): Promise<{
    items: MediaAssetRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const sortBy = query.sortBy ?? 'createdAt';
    const sortOrder = query.sortOrder ?? 'DESC';

    const sortColumnMap: Record<string, string> = {
      fileName: 'asset.fileName',
      mimetype: 'asset.mimetype',
      size: 'asset.size',
      createdAt: 'asset.createdAt',
      updatedAt: 'asset.updatedAt',
    };

    const qb = this.mediaRepo.createQueryBuilder('asset');

    if (query.search?.trim()) {
      const term = `%${query.search.trim()}%`;
      qb.andWhere(
        '(asset.fileName ILIKE :term OR asset.originalName ILIKE :term OR asset.altText ILIKE :term OR asset.caption ILIKE :term)',
        { term },
      );
    }

    if (query.mimetype?.trim()) {
      qb.andWhere('asset.mimetype ILIKE :mimetype', {
        mimetype: query.mimetype.trim(),
      });
    } else {
      qb.andWhere('asset.mimetype ILIKE :imagePrefix', {
        imagePrefix: 'image/%',
      });
    }

    qb.orderBy(sortColumnMap[sortBy] ?? 'asset.createdAt', sortOrder);
    qb.skip((page - 1) * limit).take(limit);

    const [rows, total] = await qb.getManyAndCount();
    const usageMap = query.include_usage
      ? await this.getUsageMapForAssets(rows)
      : null;

    return {
      items: rows.map((row) =>
        this.mapRow(
          row,
          usageMap ? (usageMap.get(row.id)?.length ?? 0) : undefined,
        ),
      ),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getById(id: string): Promise<MediaAssetRow> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('media not found');
    return this.mapRow(asset);
  }

  async getEntityForServe(id: string): Promise<MediaAsset> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset || !this.storage.fileExists(asset.storagePath)) {
      throw new NotFoundException('media not found');
    }
    return asset;
  }

  /** Match preferred uploads even when extension changes (genre-action.webp → .png). */
  private async findByPreferredFileName(
    preferredBase: string,
    exactFileName: string,
  ): Promise<MediaAsset | null> {
    const exact = await this.mediaRepo.findOne({
      where: { fileName: exactFileName },
    });
    if (exact) return exact;

    return this.mediaRepo
      .createQueryBuilder('asset')
      .where('asset.fileName LIKE :prefix', { prefix: `${preferredBase}.%` })
      .orderBy('asset.updatedAt', 'DESC')
      .getOne();
  }

  async upload(
    file: Express.Multer.File,
    uploadedBy: string,
    preferredName?: string,
  ): Promise<MediaAssetRow> {
    const trimmedName = preferredName?.trim() || undefined;
    const name = trimmedName && this.storage.imageFileName(file, trimmedName);
    const existing = name
      ? await this.findByPreferredFileName(name.replace(/.[^.]+$/, ''), name)
      : null;

    // Named uploads normally replace the bytes in place. Keep approved artwork stable.
    if (existing && (await this.isChannelPosterInUse(existing.id))) {
      throw new ConflictException('Poster in use. Upload with a new name.');
    }
    const saved = await this.storage.saveImage(file, trimmedName);

    if (existing) {
      if (
        existing.storagePath !== saved.storagePath &&
        this.storage.fileExists(existing.storagePath)
      ) {
        await this.storage.deleteFile(existing.storagePath);
      }

      existing.fileName = saved.fileName;
      existing.storagePath = saved.storagePath;
      existing.mimetype = saved.mimetype;
      existing.size = String(saved.size);
      existing.originalName = trimmedName
        ? saved.fileName
        : file.originalname?.trim() || null;
      existing.uploadedBy = uploadedBy;
      // Keep stable public URL (same id); clients cache-bust via updated_at.
      existing.url = this.storage.getPublicUrl(existing.id);
      existing.updatedAt = new Date();

      const updated = await this.mediaRepo.save(existing);
      return this.mapRow(updated);
    }

    const id = randomUUID();

    const asset = this.mediaRepo.create({
      id,
      fileName: saved.fileName,
      originalName: trimmedName
        ? saved.fileName
        : file.originalname?.trim() || null,
      mimetype: saved.mimetype,
      url: this.storage.getPublicUrl(id),
      storagePath: saved.storagePath,
      size: String(saved.size),
      uploadedBy,
      altText: null,
      caption: null,
    });

    const created = await this.mediaRepo.save(asset);
    return this.mapRow(created);
  }

  /**
   * Replace the stored bytes of an existing media asset while preserving its id
   * and public URL. Respects the channel-poster immutability rule.
   */
  async replace(
    id: string,
    file: Express.Multer.File,
    uploadedBy: string,
  ): Promise<MediaAssetRow> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('media not found');

    if (await this.isChannelPosterInUse(asset.id)) {
      throw new ConflictException(
        'Poster is in use by channel publication. Upload a new image instead.',
      );
    }

    const previousStoragePath = asset.storagePath;
    const saved = await this.storage.saveImage(file);

    asset.fileName = saved.fileName;
    asset.storagePath = saved.storagePath;
    asset.mimetype = saved.mimetype;
    asset.size = String(saved.size);
    asset.originalName = file.originalname?.trim() || asset.originalName;
    asset.uploadedBy = uploadedBy;
    asset.url = this.storage.getPublicUrl(asset.id);
    asset.updatedAt = new Date();

    const updated = await this.mediaRepo.save(asset);

    if (
      previousStoragePath !== saved.storagePath &&
      this.storage.fileExists(previousStoragePath)
    ) {
      await this.storage.deleteFile(previousStoragePath);
    }

    return this.mapRow(updated);
  }

  async update(id: string, body: UpdateMediaDto): Promise<MediaAssetRow> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('media not found');

    if (body.altText !== undefined) {
      asset.altText = body.altText.trim() || null;
    }
    if (body.caption !== undefined) {
      asset.caption = body.caption.trim() || null;
    }

    const saved = await this.mediaRepo.save(asset);
    return this.mapRow(saved);
  }

  publicUrl(id: string): string {
    return this.storage.getPublicUrl(id);
  }

  async delete(id: string, options?: { force?: boolean }): Promise<void> {
    const asset = await this.mediaRepo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('media not found');

    if (!options?.force) {
      const usageMap = await this.getUsageMapForAssets([asset]);
      const usage = usageMap.get(asset.id) ?? [];
      if (usage.length > 0) {
        throw new ConflictException({
          message: 'Media is still in use',
          usage,
        });
      }
    }

    // Let PostgreSQL enforce poster FK references before removing any bytes.
    try {
      await this.mediaRepo.delete({ id });
    } catch (error) {
      if ((error as { code?: string }).code === '23503') {
        throw new ConflictException('Media is still in use');
      }
      throw error;
    }
    await this.storage.deleteFile(asset.storagePath);
  }

  async bulkDelete(ids: string[]): Promise<BulkDeleteMediaResponse> {
    const uniqueIds = Array.from(new Set(ids));
    const assets = await this.mediaRepo.find({
      where: { id: In(uniqueIds) },
    });
    const byId = new Map<string, MediaAsset>(assets.map((a) => [a.id, a]));
    const usageMap = await this.getUsageMapForAssets(assets);

    const results: BulkDeleteMediaResultItem[] = [];
    let deleted = 0;
    let skippedInUse = 0;
    let notFound = 0;

    for (const id of uniqueIds) {
      const asset = byId.get(id);
      if (!asset) {
        notFound += 1;
        results.push({ id, status: 'not_found' });
        continue;
      }

      const usage = usageMap.get(asset.id) ?? [];
      if (usage.length > 0) {
        skippedInUse += 1;
        results.push({
          id,
          status: 'skipped_in_use',
          usage_count: usage.length,
          usage,
        });
        continue;
      }

      try {
        await this.mediaRepo.delete({ id: asset.id });
      } catch (error) {
        if ((error as { code?: string }).code === '23503') {
          skippedInUse += 1;
          results.push({
            id,
            status: 'skipped_in_use',
            usage_count: 1,
            usage: [],
          });
          continue;
        }
        throw error;
      }

      await this.storage.deleteFile(asset.storagePath);
      deleted += 1;
      results.push({ id, status: 'deleted' });
    }

    return {
      deleted,
      skipped_in_use: skippedInUse,
      not_found: notFound,
      results,
    };
  }
}
