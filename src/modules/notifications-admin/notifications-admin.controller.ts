import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  PortalAuthGuard,
  PortalAuthedRequest,
} from '../portal-auth/portal-auth.guard';
import { PortalFullAdminGuard } from '../portal-auth/portal-full-admin.guard';
import {
  ListNotificationCampaignsQueryDto,
  NotifyEpisodeReleaseDto,
  SendBroadcastDto,
} from './notifications-admin.dto';
import { NotificationsAdminService } from './notifications-admin.service';

@ApiTags('Notifications Admin')
@Controller('notifications-admin')
@UseGuards(PortalAuthGuard)
export class NotificationsAdminController {
  constructor(
    private readonly notificationsAdminService: NotificationsAdminService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Delivery summary for notification campaigns' })
  summary(@Query() query: ListNotificationCampaignsQueryDto) {
    return this.notificationsAdminService.summary(query);
  }

  @Get('campaigns')
  @ApiOperation({ summary: 'List recent notification campaigns' })
  listCampaigns(@Query() query: ListNotificationCampaignsQueryDto) {
    return this.notificationsAdminService.listCampaigns(query);
  }

  @Post('notify-episode/preview')
  previewEpisode(
    @Req() req: PortalAuthedRequest,
    @Body() body: NotifyEpisodeReleaseDto,
  ) {
    return this.notificationsAdminService.previewEpisode(
      body,
      req.portalTelegramUserId,
    );
  }

  @Post('notify-episode')
  @ApiOperation({ summary: 'Notify users about a new episode release' })
  notifyEpisodeRelease(
    @Req() req: PortalAuthedRequest,
    @Body() body: NotifyEpisodeReleaseDto,
  ) {
    return this.notificationsAdminService.notifyEpisodeRelease(
      body,
      req.portalTelegramUserId,
      'dashboard',
    );
  }

  @Get('campaigns/:id')
  @ApiOperation({ summary: 'Campaign detail with grouped delivery failures' })
  detail(@Param('id') id: string) {
    return this.notificationsAdminService.campaignDetail(id);
  }

  @Get('campaigns/:id/failures/export')
  @ApiOperation({ summary: 'Export failed Telegram deliveries as UTF-8 CSV' })
  exportFailures(@Param('id') id: string) {
    return this.notificationsAdminService.exportFailuresCsv(id);
  }

  @Post('campaigns/:id/retry-failed')
  @UseGuards(PortalFullAdminGuard)
  @ApiOperation({
    summary: 'Requeue temporary Telegram delivery failures (full admin)',
  })
  retryFailed(@Param('id') id: string) {
    return this.notificationsAdminService.retryFailed(id);
  }

  @Post('broadcast/preview')
  @UseGuards(PortalFullAdminGuard)
  preview(@Req() req: PortalAuthedRequest, @Body() body: SendBroadcastDto) {
    return this.notificationsAdminService.sendBroadcast(
      body,
      req.portalTelegramUserId,
      'preview',
    );
  }

  @Post('broadcast/self-test')
  @UseGuards(PortalFullAdminGuard)
  selfTest(@Req() req: PortalAuthedRequest, @Body() body: SendBroadcastDto) {
    return this.notificationsAdminService.sendBroadcast(
      body,
      req.portalTelegramUserId,
      'self',
    );
  }

  @Post('broadcast')
  @UseGuards(PortalFullAdminGuard)
  @ApiOperation({ summary: 'Send a broadcast notification to users' })
  sendBroadcast(
    @Req() req: PortalAuthedRequest,
    @Body() body: SendBroadcastDto,
  ) {
    return this.notificationsAdminService.sendBroadcast(
      body,
      req.portalTelegramUserId,
    );
  }
}
