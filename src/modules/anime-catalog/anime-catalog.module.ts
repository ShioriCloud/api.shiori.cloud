import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Anime,
  AnimeEpisode,
  AnimeGenre,
  AnimeGenreLink,
  AnimeSeriesMember,
  AnimeStudio,
  AnimeStudioLink,
  AnimeSubtitle,
  AnimeSubtitlePack,
  AnimeTranslator,
  AnimeTranslatorLink,
  BotFile,
  TelegramUser,
  UserAnimeListEntry,
} from '../../entities';
import { FeaturedSliderModule } from '../featured-slider/featured-slider.module';
import { AnimeCatalogController } from './anime-catalog.controller';
import { AnimeCatalogService } from './anime-catalog.service';

@Module({
  imports: [
    FeaturedSliderModule,
    TypeOrmModule.forFeature([
      Anime,
      AnimeGenre,
      AnimeGenreLink,
      AnimeStudio,
      AnimeStudioLink,
      AnimeEpisode,
      AnimeSubtitle,
      AnimeSubtitlePack,
      AnimeTranslator,
      AnimeTranslatorLink,
      AnimeSeriesMember,
      UserAnimeListEntry,
      BotFile,
      TelegramUser,
    ]),
  ],
  controllers: [AnimeCatalogController],
  providers: [AnimeCatalogService],
  exports: [AnimeCatalogService],
})
export class AnimeCatalogModule {}
