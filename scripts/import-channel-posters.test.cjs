const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client } = require('pg');
const { migrate } = require('./import-channel-posters.cjs');
test(
  'poster import preserves captions and rolls back conflicts',
  { skip: !process.env.POSTER_TEST_URL },
  async (t) => {
    const db = new Client({ connectionString: process.env.POSTER_TEST_URL });
    await db.connect();
    const dir = await fs.mkdtemp(
      path.join(require('node:os').tmpdir(), 'poster-test-'),
    );
    t.after(async () => {
      await db.end();
      await fs.rm(dir, { recursive: true, force: true });
    });
    await db.query(`create temp table anime(id uuid, slug text,channel_cover_file_id text,channel_caption_html text,channel_caption_template text,channel_id text,channel_latest_message_id bigint,cover_image text,channel_poster_media_id uuid,updated_at timestamptz);
 create temp table media_assets(id uuid,file_name text,original_name text,mimetype text,url text,storage_path text,size bigint);
 insert into anime values(gen_random_uuid(),'firefly-wedding','photo','<b>قسمت ۱۰</b>',null,'channel',10,'original');`);
    const { channel_poster_media_id, updated_at, ...row } = (
      await db.query('select * from anime')
    ).rows[0];
    const photo = async () => Buffer.from('ffd8ff0011ffd9', 'hex');
    const run = () => migrate(db, row, dir, photo);
    await assert.rejects(
      migrate(db, row, dir, async () => Buffer.from('html')),
      /UNSUPPORTED_IMAGE/,
    );
    await assert.rejects(
      migrate(db, { ...row, channel_caption_html: 'other' }, dir, photo),
      /TEMPLATE_CHANGED/,
    );
    await db.query(
      'alter table anime add constraint simulate_failure check(channel_poster_media_id is null)',
    );
    await assert.rejects(run(), { code: '23514' });
    assert.deepEqual(await fs.readdir(path.join(dir, 'media')), []);
    await db.query('alter table anime drop constraint simulate_failure');
    const result = await run();
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    await assert.rejects(run(), /ALREADY_ASSIGNED/);
    const saved = (await db.query('select * from anime')).rows[0];
    assert.equal(saved.channel_poster_media_id, result.media_id);
    for (const key of Object.keys(row)) assert.equal(saved[key], row[key]);
    assert.equal((await db.query('select * from media_assets')).rowCount, 1);
    assert.deepEqual(
      await fs.readFile(path.join(dir, 'media', result.media_id + '.jpg')),
      await photo(),
    );
    await db.query('update anime set channel_poster_media_id=null');
    const imported = await migrate(db, row, dir, async () => png);
    assert.deepEqual(
      await fs.readFile(path.join(dir, 'media', imported.media_id + '.png')),
      png,
    );
  },
);
test('Telegram fetch only uses getFile and the returned photo path', async (t) => {
  const old = process.env.TELEGRAM_BOT_TOKEN;
  t.after(() => {
    if (old === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = old;
  });
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  const bytes = Buffer.from('ffd8ff0011ffd9', 'hex');
  const mock = t.mock.method(global, 'fetch', async (url, opts) => {
    if (url === 'https://api.telegram.org/bottest/getFile') {
      assert.deepEqual(JSON.parse(opts.body), { file_id: 'photo' });
      return Response.json({
        result: {
          file_path: 'documents/file_123.bin',
          file_size: bytes.length,
        },
      });
    }
    assert.equal(
      url,
      'https://api.telegram.org/file/bottest/documents/file_123.bin',
    );
    return new Response(bytes);
  });
  assert.deepEqual(
    await require('./import-channel-posters.cjs').download('photo'),
    bytes,
  );
  assert.equal(mock.mock.callCount(), 2);
  mock.mock.mockImplementation(async () =>
    Response.json({ result: { file_path: '../escape.jpg' } }),
  );
  await assert.rejects(
    require('./import-channel-posters.cjs').download('photo'),
    /UNSAFE_FILE_PATH/,
  );
});
