import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BotAuthGuard } from '../bot/bot-auth.guard';
import { AutomationService } from './automation.service';
import type { WorkerProgress } from './automation.service';

@ApiTags('Automation Bot/Worker')
@Controller('bot/automation')
@UseGuards(BotAuthGuard)
@ApiHeader({ name: 'x-bot-token', required: true })
export class AutomationBotController {
  constructor(private readonly automation: AutomationService) {}

  @Post('subtitle-submissions')
  @ApiOperation({ summary: 'Ingest translator subtitle from tel-bot' })
  ingestSubtitle(@Body() body: Record<string, unknown>) {
    return this.automation.serializeIntake((s) =>
      s.ingestSubtitleSubmission(body ?? {}),
    );
  }

  @Post('test-submissions')
  ingestTest(@Body() body: Record<string, unknown>) {
    return this.automation.serializeIntake((s) =>
      s.ingestSubtitleSubmission(body ?? {}, true),
    );
  }

  @Get('jobs/claim')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Windows worker claims runnable jobs' })
  claim(
    @Query('workerId') workerId?: string,
    @Query('worker_id') workerIdSnake?: string,
    @Query('limit') limit?: string,
    @Query('test_mode') testMode?: string,
    @Query('lease_version') version?: string,
  ) {
    if (version !== '1' || !(workerId ?? workerIdSnake)?.trim())
      throw new BadRequestException('Lease-aware worker required');
    return this.automation.claimJobs(
      String(workerId ?? workerIdSnake ?? 'softsub-worker'),
      limit ? Number(limit) : undefined,
      testMode === 'true',
    );
  }

  // A separate route prevents an older server from ignoring a new filter
  // on the general claim endpoint and reserving unrelated jobs.
  @Post('jobs/:id/claim-test')
  @ApiOperation({ summary: 'Claim one specific test job without fallback' })
  claimTest(
    @Param('id') id: string,
    @Body()
    body: {
      workerId: string;
      lease_version: string;
      test_mode: boolean;
      anime_id: string;
      episode_number: number;
    },
  ) {
    if (body?.lease_version !== '1') throw new BadRequestException('Lease-aware worker required');
    return this.automation.claimJobs(body?.workerId, 1, body?.test_mode, {
      id,
      animeId: body?.anime_id,
      episodeNumber: body?.episode_number,
    });
  }

  @Get('jobs/pending-publish')
  @ApiOperation({
    summary: 'Tel-bot: claim dash-requested channel publishes',
  })
  pendingPublish(@Query('limit') limit?: string) {
    return this.automation.claimPendingPublish(
      limit ? Number(limit) : undefined,
    );
  }

  @Get('jobs/pending-status')
  @ApiOperation({
    summary: 'Tel-bot: claim live status cards to send or edit',
  })
  pendingStatus(
    @Query('limit') limit?: string,
    @Query('job_id') jobId?: string,
    @Query('jobId') jobIdCamel?: string,
  ) {
    return this.automation.claimPendingLiveStatus({
      limit: limit ? Number(limit) : undefined,
      jobId: jobId ?? jobIdCamel,
    });
  }

  @Post('jobs/claim-status')
  @ApiOperation({
    summary:
      'Tel-bot: claim live status cards (preferred over GET pending-status)',
  })
  claimStatus(
    @Body()
    body?: {
      limit?: number;
      job_id?: string;
      jobId?: string;
    },
  ) {
    return this.automation.claimPendingLiveStatus({
      limit: body?.limit,
      jobId: body?.job_id ?? body?.jobId,
    });
  }

  @Post('jobs/:id/ack-status')
  @ApiOperation({
    summary: 'Tel-bot: ack live status message ids after send/edit',
  })
  ackStatus(
    @Param('id') id: string,
    @Body()
    body: {
      rev?: number;
      messages?: Record<string, number | string>;
      release?: boolean;
      restore_delivered_rev?: number;
    },
  ) {
    return this.automation.ackLiveStatus(id, body ?? {});
  }

  @Post('jobs/:id/recover-linked')
  recoverLinked(
    @Param('id') id: string,
    @Body() body: WorkerProgress,
  ) {
    return this.automation.recoverLinked(id, body ?? {});
  }

  @Post('jobs/:id/heartbeat')
  heartbeat(
    @Param('id') id: string,
    @Body() body: Parameters<AutomationService['heartbeat']>[1],
  ) {
    return this.automation.heartbeat(id, body ?? {});
  }

  @Post('jobs/:id/progress')
  @ApiOperation({ summary: 'Worker progress / state update' })
  progress(
    @Param('id') id: string,
    @Body()
    body: WorkerProgress,
  ) {
    return this.automation.workerProgress(id, body ?? {});
  }

  @Get('jobs/:id')
  getJob(@Param('id') id: string) {
    return this.automation.getJob(id);
  }
}
