import { Anime } from '../../entities';
import {
  hasPublicationTemplate,
  parsePublication,
  renderPublicationText,
} from './publication-template';

const poster = '8a1fe9db-9944-4d05-b97e-0384aeda7441';
const anime = Object.assign(new Anime(), {
  title: '<title> & {episode_list}',
  titleRomaji: 'Romaji',
});

describe('channel publication settings', () => {
  it('does not implicitly publish the site cover', () => {
    expect(
      hasPublicationTemplate({
        ...anime,
        coverImage: 'https://example.org/a.jpg',
      }),
    ).toBe(false);
    expect(
      hasPublicationTemplate({
        ...anime,
        channelCaptionHtml: 'bound',
        channelCoverFileId: 'id',
      }),
    ).toBe(true);
  });

  it.each([
    {},
    { poster_media_id: 'https://example.org/a.jpg' },
    { poster_media_id: null, caption_template: '{episode_list}' },
    { poster_media_id: poster, caption_template: 'missing' },
    {
      poster_media_id: poster,
      caption_template: '{episode_list}{episode_list}',
    },
    { poster_media_id: poster, caption_template: '{unknown}{episode_list}' },
    {
      poster_media_id: poster,
      caption_template: 'a'.repeat(1024) + '{episode_list}',
    },
    { poster_media_id: poster, channel_id: '123' },
  ])('rejects invalid overrides %j', (payload) => {
    expect(() => parsePublication(payload, anime)).toThrow();
  });

  it('escapes user text without reinterpreting title tokens or escaping generated lines', () => {
    const changes = parsePublication(
      {
        poster_media_id: poster,
        caption_template: '<a> {title} {title_romaji}\n{episode_list}',
      },
      anime,
    );
    expect(
      renderPublicationText({ ...anime, ...changes }, ['<b>E01</b>']),
    ).toBe(
      '&lt;a&gt; <b>&lt;title&gt; &amp; {episode_list}</b> <b>Romaji</b>\n<b>E01</b>',
    );
  });
});
