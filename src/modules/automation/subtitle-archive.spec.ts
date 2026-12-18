import { previewRows, subtitleArchive } from './subtitle-archive';
const file = {
  id: '12345678-1111-1111-1111-123456789012',
  status: 'ambiguous',
  originalFileName: 'Show S2 - 14 [Shiori].zip',
  episodeNumber: 14,
  extractedMeta: { source_episode: 14 },
  matchNote: 'not_found',
};
const video = {
  id: 'ep',
  animeId: 'a',
  title: '[Shiori] Show S2 - 14 [1080p].mkv',
  episodeNumber: 1,
  videoFileType: 'free',
  downloadLink: 'link',
};
it('requires a single matching numbered release outside test mode', () => {
  const match = (s = {}, e = {}, more: any[] = []) =>
    previewRows(
      [{ ...file, ...s } as any],
      [{ ...video, ...e }, ...more] as any,
      false,
    );
  expect(match()).toHaveLength(1);
  expect(match({ originalFileName: 'Show S2 - 14 [Shiori].ass' })).toHaveLength(
    1,
  );
  for (const s of [
    { status: 'matched' },
    { extractedMeta: { test_mode: true } },
    { animeId: 'other' },
    { originalFileName: 'Show S2 [Shiori].zip' },
    { originalFileName: 'Show S2 - 01-14 [Shiori].zip' },
  ])
    expect(match(s)).toHaveLength(0);
  for (const e of [
    { videoFileType: 'hardsub' },
    { downloadLink: ' ' },
    { title: '[Shiori] Show S2 - 15 [1080p].mkv' },
  ])
    expect(match({}, e)).toHaveLength(0);
  expect(match({}, {}, [{ ...video, animeId: 'b' }])).toHaveLength(0);
});
it.each(['ambiguous', 'ineligible'])(
  'round trips %s without losing history or accepting stale selections',
  async (status) => {
    const s: any = { ...file, status };
    const repo: any = {
      find: async () => [s],
      save: jest.fn(),
      manager: { getRepository: () => ({ find: async () => [video] }) },
    };
    const run = (action: string, items?: any[]) =>
      subtitleArchive(repo, { action, preview: !items, items }, 'admin');
    const preview = await run('archive');
    expect(repo.save).not.toHaveBeenCalled();
    await expect(
      run('archive', [...preview.items!, ...preview.items!]),
    ).rejects.toThrow();
    await run('archive', preview.items);
    expect(s.status).toBe('archived');
    await expect(run('archive', preview.items)).rejects.toThrow();
    const undo = await run('restore');
    await run('restore', undo.items);
    expect(s).toMatchObject({ ...file, status });
    expect(s.extractedMeta.archive_events).toHaveLength(2);
    await expect(run('archive', preview.items)).rejects.toThrow();
    expect(repo.save).toHaveBeenCalledTimes(2);
  },
);

it('matches only word-boundary punctuation and rejects ambiguous catalog collisions', () => {
  const match = (name: string, ...titles: string[]) =>
    previewRows(
      [{ ...file, originalFileName: name + ' - 14 [Shiori].ass' } as any],
      titles.map(
        (title, i) =>
          ({
            ...video,
            animeId: String(i),
            title: '[Shiori] ' + title + ' - 14 [1080p].mkv',
          }) as any,
      ),
      false,
    );
  expect(match('BLEACH Sennen Kessen-hen P4', 'Bleach - TYBW P4')).toHaveLength(
    1,
  );
  expect(match('BLEACH Sennen Kessen-hen P4', 'Bleach - TYBW P3')).toHaveLength(
    0,
  );
  expect(match('Tantei S2', 'Tantei. S2')).toHaveLength(1);
  expect(match('Santen Sensou-hen', 'Santen Sensou Hen')).toHaveLength(1);
  expect(match('Tantei S2', 'Tantei. S2', 'Tantei S2')).toHaveLength(0);
  expect(match('Show S2', 'Show S3')).toHaveLength(0);
  expect(match('Show 1.5', 'Show 15')).toHaveLength(0);
});
it('permits a previous part only with explicit series membership and matching source', () => {
  const run = (family: string, source: number) =>
    previewRows(
      [
        {
          ...file,
          animeId: 'prior',
          extractedMeta: { source_episode: source },
        } as any,
      ],
      [video as any],
      false,
      new Map([
        ['prior', 'one'],
        ['a', family],
      ]),
    );
  expect(run('one', 14)).toHaveLength(1);
  expect(run('two', 14)).toHaveLength(0);
  expect(run('one', 1)).toHaveLength(0);
});
