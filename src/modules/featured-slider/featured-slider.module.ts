import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Anime, BotSetting } from '../../entities';
import { FeaturedSliderService } from './featured-slider.service';

@Module({
  imports: [TypeOrmModule.forFeature([BotSetting, Anime])],
  providers: [FeaturedSliderService],
  exports: [FeaturedSliderService],
})
export class FeaturedSliderModule {}
