import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import * as entities from '../src/entities';
import { ChannelDraftsService } from '../src/modules/bot/channel-drafts.service';
import { MediaAdminService } from '../src/modules/media-admin/media-admin.service';
import type { MediaStorageService } from '../src/modules/media-admin/media-storage.service';

const url = process.env.SHIORI_PAIRING_TEST_URL;
(url ? describe : describe.skip)('publication templates on PostgreSQL', () => {
  const schema = 'poster_' + randomUUID().replace(/-/g, '');
  const db = new DataSource({
    type: 'postgres',
    url,
    schema,
    entities: Object.values(entities).filter((e) => typeof e === 'function'),
  });
  const repo = db.getRepository.bind(db);
  const anime = repo(entities.Anime);
  const drafts = repo(entities.ChannelPostDraft);
  const assets = repo(entities.MediaAsset);
  const storage = {
    fileExists: () => true,
    imageFileName: () => 'first.jpg',
    saveImage: jest.fn(),
    deleteFile: jest.fn(),
    getPublicUrl: (id: string) =>
      'https://media.example/api/v1/media/serve/' + id,
  };
  const media = new MediaAdminService(
    assets,
    storage as unknown as MediaStorageService,
  );
  const service = new ChannelDraftsService(
    anime,
    repo(entities.AnimeEpisode),
    repo(entities.AnimeSubtitle),
    drafts,
    repo(entities.TelegramUser),
    repo(entities.AutomationJob),
    repo(entities.AutomationJobEvent),
    new ConfigService({
      telegram: { postsChannelId: '-100123', adminUserId: '123' },
    }),
    media,
  );
  let poster: string;
  beforeAll(async () => {
    await db.initialize();
    await db.query('CREATE SCHEMA ' + schema);
    await db.synchronize();
    poster = (
      await assets.save({
        fileName: 'first.jpg',
        storagePath: 'media/first.jpg',
        mimetype: 'image/jpeg',
        size: '500',
        url: 'https://ignored.example',
      })
    ).id;
  }, 30000);
  afterAll(async () => {
    if (db.isInitialized) {
      try {
        await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
      } finally {
        await db.destroy();
      }
    }
  });

  it('migrates existing bindings twice without changing them', async () => {
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      await runner.query(
        'CREATE TEMP TABLE anime (channel_caption_html text, channel_cover_file_id text)',
      );
      await runner.query(
        'CREATE TEMP TABLE media_assets (id uuid PRIMARY KEY)',
      );
      await runner.query(
        'CREATE TEMP TABLE channel_post_drafts (cover_file_id text)',
      );
      await runner.query("INSERT INTO anime VALUES ('old','photo')");
      const sql = readFileSync('scripts/sql/channel_publication.sql', 'utf8');
      await runner.query(sql);
      await runner.query(sql);
      expect(await runner.query('SELECT * FROM pg_temp.anime')).toEqual([
        {
          channel_caption_html: 'old',
          channel_cover_file_id: 'photo',
          channel_poster_media_id: null,
          channel_caption_template: null,
        },
      ]);
    } finally {
      await runner.query('ROLLBACK');
      await runner.query('DISCARD TEMP');
      await runner.release();
    }
  });

  it('previews episode one without a post, video, draft or legacy binding', async () => {
    const { id } = await anime.save({ title: 'Salt & Pepper', slug: 'salt' });
    await service.setPublicationTemplate('salt', { poster_media_id: poster });
    const preview = await service.previewPublication(id);
    expect(preview.preview).toContain('<b>Salt &amp; Pepper</b>');
    expect(preview.preview).toContain('<b>E01</b>');
    expect(preview.poster?.url).toBe(storage.getPublicUrl(poster));
    expect(await drafts.countBy({ animeId: id })).toBe(0);
    expect(await repo(entities.AnimeEpisode).countBy({ animeId: id })).toBe(0);
    await expect(media.delete(poster)).rejects.toThrow('still in use');
    expect(storage.deleteFile).not.toHaveBeenCalled();
    await expect(
      media.upload({} as Express.Multer.File, '123', 'first'),
    ).rejects.toThrow('Poster in use');
    expect(storage.saveImage).not.toHaveBeenCalled();
  });

  it('rejects unknown and unsupported posters without replacing a working template', async () => {
    const { id } = await anime.save({ title: 'Season' });
    await service.setPublicationTemplate(id, { poster_media_id: poster });
    const gif = await assets.save({
      fileName: 'x.gif',
      storagePath: 'x.gif',
      url: 'x',
      mimetype: 'image/gif',
    });
    await expect(
      service.setPublicationTemplate(id, { poster_media_id: gif.id }),
    ).rejects.toThrow('JPEG');
    await expect(
      service.setPublicationTemplate(id, { poster_media_id: randomUUID() }),
    ).rejects.toThrow('media not found');
    expect((await service.getPublicationTemplate(id)).poster?.media_id).toBe(
      poster,
    );
  });

  it('keeps the original template across override, publish and reset', async () => {
    const original = {
      title: 'Show',
      channelCoverFileId: 'old-photo',
      channelCaptionHtml: '<b>Old</b>',
      channelLatestMessageId: '123',
      channelId: '-100999',
      coverImage: 'catalog.jpg',
    };
    const { id } = await anime.save({ ...original });
    await service.setPublicationTemplate(id, { poster_media_id: poster });
    expect((await service.previewPublication(id)).preview).toContain(
      '<b>Old</b>',
    );
    await service.setPublicationTemplate(id, {
      poster_media_id: poster,
      caption_template: 'New {title}\n{episode_list}',
    });
    await repo(entities.AnimeEpisode).save({
      animeId: id,
      episodeNumber: 1,
      downloadLink: 'https://t.me/example',
    });
    const result = await service.createFromEpisode(id, 1);
    if (result.skipped) throw Error(result.reason);
    expect(result.draft.proposed_caption).toContain('New <b>Show</b>');
    const draftId = result.draft.id;
    await service.setPublicationTemplate(id, { poster_media_id: null });
    const pending = await service.listPendingPreviews();
    expect(pending.items.find((d) => d.id === draftId)?.cover_file_id).toBe(
      storage.getPublicUrl(poster),
    );
    const payload = await service.publishDraft(draftId);
    expect(payload.cover_file_id).toBe(storage.getPublicUrl(poster));
    expect(payload.source_message_id).toBeNull();
    await service.markPublished(draftId, { published_message_id: '345' });
    expect(await anime.findOneByOrFail({ id })).toMatchObject(original);
    expect((await service.getPublicationTemplate(id)).poster_source).toBe(
      'telegram',
    );
    expect((await service.previewPublication(id)).preview).toContain(
      '<b>Old</b>',
    );
  });
});
