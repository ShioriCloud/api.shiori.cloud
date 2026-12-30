import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PortalAuthGuard } from '../portal-auth/portal-auth.guard';
import { PortalFullAdminGuard } from '../portal-auth/portal-full-admin.guard';
import { ScoreSyncService } from './score-sync.service';

@ApiTags('Score Sync Admin')
@Controller('score-sync')
@UseGuards(PortalAuthGuard, PortalFullAdminGuard)
export class ScoreSyncController {
  constructor(private readonly scoreSyncService: ScoreSyncService) {}

  @Get()
  @ApiOperation({
    summary:
      'Score sync overview (eligibility, last runs, active job, year/season/target filters)',
  })
  @ApiQuery({ name: 'year', required: false })
  @ApiQuery({ name: 'season', required: false })
  @ApiQuery({ name: 'target', required: false })
  getOverview(
    @Query('year') year?: string,
    @Query('season') season?: string,
    @Query('target') target?: string,
  ) {
    return this.scoreSyncService.getOverview({ year, season, target });
  }

  @Get('job')
  @ApiOperation({
    summary: 'Light snapshot of active or last in-memory score sync job',
  })
  getJob(@Query('since') since?: string, @Query('limit') limit?: string) {
    return this.scoreSyncService.getJob({ since, limit });
  }

  @Post('start')
  @ApiOperation({
    summary:
      'Start MAL or AniList score sync job (optional year/season/target/expected_count)',
  })
  start(@Body() body: Record<string, unknown>) {
    return this.scoreSyncService.start(body ?? {});
  }

  @Post('cancel')
  @ApiOperation({
    summary: 'Request soft cancel of the running score sync job',
  })
  cancel(@Body() body?: Record<string, unknown>) {
    return this.scoreSyncService.cancel(body ?? {});
  }

  @Get('history')
  @ApiOperation({
    summary: 'Paginated history of score sync runs (20 per source)',
  })
  listHistory(
    @Query('source') source?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.scoreSyncService.listHistory({ source, status, page, limit });
  }

  @Get('history/:id')
  @ApiOperation({ summary: 'Summary for a specific score sync run' })
  getHistoryDetail(@Param('id') id: string) {
    return this.scoreSyncService.getHistoryDetail(id);
  }

  @Get('history/:id/items')
  @ApiOperation({
    summary: 'Paginated logs, changes, errors, or no_score items for a run',
  })
  getHistoryItems(
    @Param('id') id: string,
    @Query('type') type?: string,
    @Query('level') level?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.scoreSyncService.getHistoryItems(id, {
      type,
      level,
      search,
      page,
      limit,
    });
  }

  @Get('history/:id/export')
  @ApiOperation({ summary: 'Export run logs, changes, or issues as UTF-8 CSV' })
  async exportHistoryCsv(
    @Param('id') id: string,
    @Query('type') type?: string,
  ) {
    const csv = await this.scoreSyncService.exportHistoryCsv(id, type);
    return { csv };
  }

  @Post('history/:id/retry')
  @ApiOperation({
    summary:
      'Start a retry run for failed or remaining items of a previous run',
  })
  retryRun(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.scoreSyncService.retryRun(id, body ?? {});
  }

  @Get('missing')
  @ApiOperation({
    summary: 'Paginated anime missing MAL or AniList external IDs in scope',
  })
  listMissing(
    @Query('source') source?: string,
    @Query('year') year?: string,
    @Query('season') season?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.scoreSyncService.listMissingIds({
      source,
      year,
      season,
      search,
      page,
      limit,
    });
  }
}
