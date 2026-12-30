import { Transform } from 'class-transformer';
import {
  IsArray,
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

const FILE_SORT_FIELDS = [
  'downloads',
  'downloads_range',
  'created_at',
  'last_accessed',
  'file_name',
  'key',
] as const;

export class ListFilesStatsQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '1'), 10))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '20'), 10))
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(FILE_SORT_FIELDS)
  sortBy?: (typeof FILE_SORT_FIELDS)[number];

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDir?: 'asc' | 'desc';

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  activeOnly?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  zeroDownloads?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  staleOnly?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  orphanOnly?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  orphanWithDownloads?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  inactiveReferenced?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  referencedZeroDownloads?: boolean;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}

const ANIME_DOWNLOAD_SORT_FIELDS = [
  'downloads',
  'downloads_range',
  'downloads_7d',
  'downloads_30d',
  'title',
  'last_accessed',
  'episodes',
] as const;

export class ListAnimeDownloadStatsQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '1'), 10))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '20'), 10))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(({ value }) => {
    const raw = String(value ?? '').trim();
    if (!raw || raw === 'all') return undefined;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 1900 && n <= 2100 ? n : undefined;
  })
  year?: number;

  @IsOptional()
  @Transform(({ value }) => {
    const raw = String(value ?? '')
      .trim()
      .toUpperCase();
    if (!raw || raw === 'ALL') return undefined;
    return raw;
  })
  season?: string;

  @IsOptional()
  @IsIn(ANIME_DOWNLOAD_SORT_FIELDS)
  sortBy?: (typeof ANIME_DOWNLOAD_SORT_FIELDS)[number];

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDir?: 'asc' | 'desc';

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}

export class FilePickerSearchBodyDto {
  @IsOptional()
  @IsString()
  query?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  matchAnyTerms?: string[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsBoolean()
  activeOnly?: boolean;

  @IsOptional()
  @IsString()
  fileExtension?: string;
}

export class FilePickerSearchQueryDto extends FilePickerSearchBodyDto {
  @IsOptional()
  @Transform(({ value }) =>
    String(value ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  )
  @IsArray()
  @IsString({ each: true })
  override matchAnyTerms?: string[];

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '20'), 10))
  @IsInt()
  @Min(1)
  @Max(100)
  override limit?: number;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  override activeOnly?: boolean;
}

export class FilePickerRecentQueryDto {
  @IsString()
  fileExtension!: string;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '30'), 10))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => value !== 'false' && value !== false)
  @IsBoolean()
  activeOnly?: boolean;
}

export class FilePickerKeysQueryDto {
  @IsString()
  keys!: string;
}

export class UpsertFilePackDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  slug!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsBoolean()
  is_active!: boolean;
}

export class CreateFilePackDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'اسلاگ پک نمی‌تواند خالی باشد' })
  slug!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'عنوان پک نمی‌تواند خالی باشد' })
  title!: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class AddFilePackItemDto {
  @IsString()
  file_key!: string;

  @IsInt()
  sort_order!: number;
}

export class AddFilePackItemsBulkDto {
  @IsArray()
  @IsString({ each: true })
  file_keys!: string[];
}

export class UpdatePackItemSortDto {
  @IsInt()
  sort_order!: number;
}

export class ReorderFilePackItemsDto {
  @IsArray()
  @IsString({ each: true })
  ordered_file_keys!: string[];
}

const FILE_STATUS_FILTERS = ['all', 'active', 'inactive'] as const;

export class ListBotFilesQueryDto extends ListFilesStatsQueryDto {
  @IsOptional()
  @IsString()
  fileExtension?: string;

  @IsOptional()
  @IsIn(FILE_STATUS_FILTERS)
  status?: (typeof FILE_STATUS_FILTERS)[number];

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  orphanOnly?: boolean;
}

export class ResyncBotFileFromChannelDto {
  @IsString()
  @IsNotEmpty()
  channelId!: string;

  @IsInt()
  @Min(1)
  messageId!: number;
}

export class BulkBotFileStatusDto {
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(500)
  keys!: string[];

  @IsBoolean()
  active!: boolean;
}

export class PatchBotFileMetadataDto {
  @IsOptional()
  @IsString()
  file_name?: string | null;

  @IsOptional()
  @IsString()
  caption?: string | null;
}

export class DownloadsRangeQueryDto {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsIn(['prev', 'none'])
  compare?: 'prev' | 'none';
}

export class DownloadsTrendQueryDto extends DownloadsRangeQueryDto {
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  bucket?: 'day' | 'week' | 'month';
}

export class DownloadsTopQueryDto {
  @IsOptional()
  @IsIn(['anime', 'file', 'pack'])
  kind?: 'anime' | 'file' | 'pack';

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '7'), 10))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

const PACK_DOWNLOAD_SORT_FIELDS = [
  'downloads_range',
  'downloads',
  'title',
  'files',
  'last_accessed',
] as const;

export class ListPackDownloadStatsQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '1'), 10))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '25'), 10))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(PACK_DOWNLOAD_SORT_FIELDS)
  sortBy?: (typeof PACK_DOWNLOAD_SORT_FIELDS)[number];

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDir?: 'asc' | 'desc';

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;
}
