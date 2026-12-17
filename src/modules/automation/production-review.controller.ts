import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  PortalAuthGuard,
  PortalAuthedRequest,
} from '../portal-auth/portal-auth.guard';
import { BotAuthGuard } from '../bot/bot-auth.guard';
import {
  ProductionReviewService,
  ReviewAction,
} from './production-review.service';

@Controller()
export class ProductionReviewController {
  constructor(private readonly reviews: ProductionReviewService) {}

  @Post('automation/jobs/:id/review')
  @UseGuards(PortalAuthGuard)
  dashboard(
    @Param('id') id: string,
    @Body() b: { review: string; action: ReviewAction },
    @Req() req: PortalAuthedRequest,
  ) {
    if (req.portalRole !== 'admin') throw new ForbiddenException();
    return this.reviews.decide(
      id,
      b.review,
      b.action,
      req.portalTelegramUserId,
    );
  }
  @Post('bot/automation/reviews/claim')
  @UseGuards(BotAuthGuard)
  claim(
    @Headers('x-review-secret') secret: string,
    @Body() b: { worker: string },
  ) {
    this.reviews.checkWorker(secret);
    return this.reviews.claim(b.worker);
  }

  @Post('bot/automation/reviews/:id/delivered')
  @UseGuards(BotAuthGuard)
  delivered(
    @Headers('x-review-secret') secret: string,
    @Param('id') id: string,
    @Body() b: Parameters<ProductionReviewService['delivered']>[1],
  ) {
    this.reviews.checkWorker(secret);
    return this.reviews.delivered(id, b);
  }

  @Post('bot/automation/reviews/admin')
  @UseGuards(BotAuthGuard)
  admin(
    @Headers('x-review-secret') secret: string,
    @Body()
    b: {
      actor: string;
      action: ReviewAction | 'inbox' | 'received';
      id: string;
      review: string;
    },
  ) {
    const actor = String(b.actor || '');
    this.reviews.checkBot(secret, actor);
    if (b.action === 'inbox') return this.reviews.inbox(actor);
    if (b.action === 'received')
      return this.reviews.received(b.id, b.review, actor);
    return this.reviews.botDecision(b.review, b.action, actor);
  }
}
