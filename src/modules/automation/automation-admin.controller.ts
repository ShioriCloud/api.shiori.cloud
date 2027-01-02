import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  Req,
  ForbiddenException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProductionReviewService } from './production-review.service';
import { PortalAuthGuard, PortalAuthedRequest } from '../portal-auth/portal-auth.guard';
import { AutomationService } from './automation.service';
import type { AutomationJobState } from '../../entities/automation-job.entity';

@ApiTags('Automation Admin')
@Controller('automation')
export class AutomationAdminController {
  constructor(
    private readonly automation: AutomationService,
    private readonly config: ConfigService,
    private readonly reviews: ProductionReviewService,
  ) {}

  // ── Cron (x-cron-secret, no portal token) ───────────────────────

  @Post('sync-from-schedule-cron')
  @ApiOperation({
    summary: 'Cron: weekly schedule sync (x-cron-secret)',
  })
  @ApiHeader({ name: 'x-cron-secret', required: true })
  syncFromScheduleCron(
    @Headers('x-cron-secret') cronSecret: string | undefined,
  ) {
    this.assertCronSecret(cronSecret);
    return this.automation.syncFromWeeklySchedule();
  }

  @Post('escalate-stale-cron')
  @ApiOperation({
    summary: 'Cron: escalate stale mid-pipeline jobs (x-cron-secret)',
  })
  @ApiHeader({ name: 'x-cron-secret', required: true })
  escalateStaleCron(
    @Headers('x-cron-secret') cronSecret: string | undefined,
    @Body() body?: { older_than_minutes?: number; limit?: number },
  ) {
    this.assertCronSecret(cronSecret);
    return this.automation.escalateStaleJobs({
      olderThanMinutes: body?.older_than_minutes,
      limit: body?.limit,
    });
  }

  @Post('subtitle-submissions/:id/rematch-test')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  rematchTest(@Param('id') id: string) {
    return this.automation.serializeIntake(s => s.rematchPendingTest(id));
  }

  private assertCronSecret(cronSecret: string | undefined) {
    const expected = String(
      this.config.get<string>('cron.secret') ?? '',
    ).trim();
    const provided = String(cronSecret ?? '').trim();
    const allowDev = Boolean(this.config.get<boolean>('allowDevAuth'));
    if (expected) {
      if (provided !== expected) {
        throw new UnauthorizedException('invalid cron secret');
      }
    } else if (!allowDev) {
      throw new UnauthorizedException('CRON_SECRET not configured');
    }
  }

  // ── Portal-authenticated ────────────────────────────────────────

  @Get('overview')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Automation dashboard counters' })
  overview() {
    return this.automation.overview();
  }

  private canCarry(req: PortalAuthedRequest): boolean {
    const owner = String(this.config.get('AUTOMATION_SEASON_OWNER_ID') ?? '').trim();
    return req.portalRole === 'admin' && /^[1-9]\d*$/.test(owner) &&
      owner === req.portalTelegramUserId;
  }

  @Get('season')
  @UseGuards(PortalAuthGuard)
  async season(@Req() req: PortalAuthedRequest) {
    return {
      ...await this.automation.seasonBoard(),
      can_manage: req.portalRole === 'admin',
      can_carry: this.canCarry(req),
    };
  }

  @Post('season')
  @UseGuards(PortalAuthGuard)
  changeSeason(@Body() body: Parameters<AutomationService['changeSeason']>[0], @Req() req: PortalAuthedRequest) {
    if (req.portalRole !== 'admin') throw new ForbiddenException();
    if (body?.action === 'carry' && !this.canCarry(req))
      throw new ForbiddenException('فقط مدیر تعیین‌شده می‌تواند انتقال فصل را تأیید کند.');
    return this.automation.changeSeason(body);
  }

  @Post('sync-from-schedule')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({
    summary:
      'Import inactive automation configs for anime on the weekly airing schedule',
  })
  syncFromSchedule() {
    return this.automation.syncFromWeeklySchedule();
  }

  @Get('subtitle-submissions')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'List subtitle submissions (ambiguous inbox)' })
  listSubmissions(
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.automation.listSubtitleSubmissions({
      status,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Post('subtitle-submissions/:id/resolve')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Assign anime+episode and create/reattach job' })
  resolveSubmission(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.automation.serializeIntake(s => s.resolveSubtitleSubmission(id, body ?? {}));
  }

  @Post('subtitle-submissions/archive')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  archiveSubmissions(@Req() req: PortalAuthedRequest, @Body() body: {preview?: boolean}) {
    if (req.portalRole !== 'admin') throw new ForbiddenException();
    const run = (service: AutomationService) => service.archiveSubmissions(body, req.portalTelegramUserId);
    return body?.preview === true ? run(this.automation) : this.automation.serializeIntake(run);
  }

  @Post('subtitle-submissions/:id/reject')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  rejectSubmission(@Param('id') id: string) {
    return this.automation.serializeIntake(s => s.rejectSubtitleSubmission(id));
  }

  @Get('configs')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'List anime automation configs' })
  listConfigs(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.automation.listConfigs({
      q,
      status,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get('anime/:animeId')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Get automation config + source profile for anime' })
  getAnime(@Param('animeId') animeId: string) {
    return this.automation.getAnimeBundle(animeId);
  }

  @Put('anime/:animeId/config')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Upsert automation config' })
  putConfig(
    @Param('animeId') animeId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.automation.serializeIntake(s => s.upsertConfig(animeId, body ?? {}));
  }

  @Put('anime/:animeId/source-profile')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Upsert source profile' })
  putProfile(
    @Param('animeId') animeId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.automation.serializeIntake(s => s.upsertSourceProfile(animeId, body ?? {}));
  }

  @Get('jobs')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'List automation jobs' })
  listJobs(
    @Query('state') state?: string,
    @Query('animeId') animeId?: string,
    @Query('anime_id') animeIdSnake?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('search') search?: string,
    @Query('mode') mode?: string,
    @Query('scope') scope?: string,
  ) {
    return this.automation.listJobs({
      state, search, mode, scope,
      animeId: animeId ?? animeIdSnake,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  // A distinct endpoint prevents an older API from silently retrying its default batch.
  @Post('jobs/retry-selected')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({summary:'Retry selected review jobs in one explicit mode'})
  bulkRetry(@Body() body: Parameters<AutomationService['bulkRetryJobs']>[0]) {
    return this.automation.bulkRetryJobs(body);
  }

  @Get('jobs/:id')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Job detail + events' })
  async getJob(@Param('id') id: string, @Req() req: PortalAuthedRequest) {
    const can_review = req.portalRole === 'admin' && this.reviews.isReviewer(req.portalTelegramUserId);
    return { ...await this.automation.getJob(id), can_review };
  }

  @Post('jobs/manual')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Create manual processing job' })
  createManual(@Body() body: Record<string, unknown>) {
    return this.automation.createManualJob(body ?? {});
  }

  @Post('jobs/:id/cancel')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  cancel(@Param('id') id: string) {
    return this.automation.cancelJob(id);
  }

  @Delete('jobs/:id')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({ summary: 'Delete job from list (hard remove)' })
  deleteJob(@Param('id') id: string) {
    return this.automation.deleteJob(id);
  }

  @Post('jobs/:id/retry')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  retry(@Param('id') id: string) {
    return this.automation.retryJob(id);
  }

  @Post('jobs/:id/request-publish')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  @ApiOperation({
    summary: 'Queue channel publish for tel-bot (AWAITING_APPROVAL jobs)',
  })
  requestPublish(@Param('id') id: string, @Req() req: PortalAuthedRequest) {
    if (req.portalRole !== 'admin') throw new ForbiddenException();
    this.reviews.requireReviewer(req.portalTelegramUserId);
    return this.automation.requestPublish(id);
  }

  @Post('jobs/:id/select-release')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  selectRelease(
    @Param('id') id: string,
    @Body()
    body: {
      release_name?: string;
      magnet?: string;
      torrent_hash?: string;
    },
  ) {
    return this.automation.selectRelease(id, body ?? {});
  }

  @Post('jobs/:id/transition')
  @UseGuards(PortalAuthGuard)
  @ApiHeader({ name: 'x-portal-token', required: true })
  transition(
    @Param('id') id: string,
    @Body() body: { state?: AutomationJobState; message?: string },
  ) {
    return this.automation.transitionJob(id, body.state as AutomationJobState, {
      message: body.message,
    });
  }
}
