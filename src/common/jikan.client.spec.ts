import { externalHttpGetJson } from './external-score.util';
import {
  fetchMalAnimeById,
  fetchMalScoreById,
  searchMalAnime,
} from './jikan.client';
import { localEpisodeDate, tehranBroadcastDate } from './broadcast-date';

jest.mock('./external-score.util', () => ({ externalHttpGetJson: jest.fn() }));
const get = jest.mocked(externalHttpGetJson);
const original = process.env.JIKAN_BASE_URL;
beforeEach(() => {
  delete process.env.JIKAN_BASE_URL;
  get.mockReset();
});
afterEach(() => {
  if (original === undefined) delete process.env.JIKAN_BASE_URL;
  else process.env.JIKAN_BASE_URL = original;
});
function respond(data: unknown) {
  get.mockResolvedValueOnce({ ok: true, status: 200, json: { data } });
}

it('maps edge detail, score and midnight JST to Tehran', async () => {
  const data = {
    malId: 63801,
    title: 'Ranma',
    titleEnglish: 'Ranma S3',
    score: 7.82,
    aired: { from: '2026-10-04', to: '2026-12-20' },
    broadcast: { timezone: 'JST', day: 'Sundays', time: '00:55' },
  };
  respond(data);
  expect(await fetchMalAnimeById(63801)).toMatchObject({
    title: 'Ranma S3',
    start_date: '2026-10-03',
    end_date: '2026-12-19',
    mal_score: 7.82,
  });
  respond(data);
  expect(await fetchMalScoreById(63801)).toBe(7.82);
  respond(data);
  await expect(fetchMalAnimeById(6)).rejects.toThrow('Unexpected MAL record');
});
it('does not blindly subtract a day', () => {
  expect(localEpisodeDate('2026-10-04', 1791042900)).toBe('2026-10-03');
  expect(localEpisodeDate('2026-10-03', 1791042900)).toBe('2026-10-03');
  expect(tehranBroadcastDate('2026-10-04', '18:00', 'Sundays')).toBe(
    '2026-10-04',
  );
  expect(tehranBroadcastDate('2026-10-04', '00:55', 'Mondays')).toBe(
    '2026-10-04',
  );
  expect(localEpisodeDate('2026-10-04')).toBe('2026-10-04');
});
it('uses edge search parameters and filters before limiting', async () => {
  const row = { title: 'Trigun', malId: 6, rating: 'PG-13' };
  respond([{ ...row, rating: 'Rx' }, row, row]);
  expect(await searchMalAnime('Trigun', 1)).toHaveLength(1);
  expect(get.mock.calls[0][0]).toBe(
    'https://jikan.lucashdo.com/v1/anime?q=Trigun',
  );
});
it('preserves configured private v4 providers', async () => {
  process.env.JIKAN_BASE_URL = 'https://example.org/v4/';
  respond([{ mal_id: 6, title: 'Trigun' }]);
  expect(await searchMalAnime('Trigun')).toHaveLength(1);
  expect(get.mock.calls[0][0]).toContain(
    'https://example.org/v4/anime?q=Trigun&limit=12&sfw=true',
  );
});
