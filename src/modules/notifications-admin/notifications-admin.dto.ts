import { Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  Matches,
  MaxLength,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class ListNotificationCampaignsQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value ?? '50'), 10))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;

  @IsOptional()
  @IsUUID()
  beforeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  search?: string;

  @IsOptional()
  @IsIn(['broadcast', 'new_episode'])
  kind?: string;

  @IsOptional()
  @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  to?: string;

  @IsOptional()
  @IsIn(['failed'])
  delivery?: string;

  @IsOptional()
  @Transform(({ value }) => Number.parseInt(String(value), 10))
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;
}

export class SendBroadcastDto {
  @IsString()
  title!: string;

  @IsString()
  message!: string;

  @IsOptional()
  @IsString()
  href?: string;

  /** 'all' | 'airing_reminder' | 'in_list' — who receives the notification */
  @IsIn(['all', 'airing_reminder', 'in_list'])
  audience!: string;

  @IsOptional()
  @IsUUID()
  confirmation?: string;

  /** Required when audience = 'airing_reminder' */
  @IsOptional()
  @IsUUID()
  animeId?: string;

  @IsBoolean()
  sendTelegram!: boolean;
}

export class NotifyEpisodeReleaseDto {
  @IsOptional()
  @IsUUID()
  confirmation?: string;

  @IsUUID()
  animeId!: string;

  @Transform(({ value }) => Number(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  episodeNumber!: number;

  @IsOptional()
  @Transform(({ value }) => value !== 'false' && value !== false)
  @IsBoolean()
  sendTelegram?: boolean;

  @IsOptional()
  @IsString()
  miniAppBaseUrl?: string;

  /** When true, create another campaign even if one already exists for this episode. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  forceResend?: boolean;
}
