'use strict';
// Run inside the API container. No Telegram sends, no schema changes.
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client } = require('pg');
const pilot = 'firefly-wedding';
const max = Math.min(
  10485760,
  Number(process.env.MEDIA_MAX_UPLOAD_BYTES || 10485760),
);
const digest = (data) => createHash('sha256').update(data).digest('hex');
const fields =
  'id, slug, channel_cover_file_id, channel_caption_html, channel_caption_template, channel_id, channel_latest_message_id, cover_image';
const valid =
  "nullif(trim(channel_cover_file_id),'') is not null and nullif(trim(channel_caption_html),'') is not null";
const fail = (code) => {
  throw Object.assign(new Error(code), { safeCode: code });
};

async function download(id) {
  const tokens = [
    ...new Set(
      [
        process.env.TELEGRAM_BOT_TOKEN,
        ...(process.env.TELEGRAM_BOT_TOKENS || '').split(','),
      ]
        .map((t) => t?.trim())
        .filter(Boolean),
    ),
  ];
  if (!tokens.length) fail('NO_BOT_TOKEN');
  for (const token of tokens) {
    const opts = { redirect: 'error', signal: AbortSignal.timeout(30000) };
    const meta = await fetch(
      'https://api.telegram.org/bot' + token + '/getFile',
      {
        ...opts,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file_id: id }),
      },
    );
    if (meta.status === 400 || meta.status === 401) continue;
    if (!meta.ok) fail('GET_FILE_' + meta.status);
    const { result: r } = await meta.json();
    if (!r?.file_path) fail('NO_FILE_PATH');
    if (!/^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*$/.test(r.file_path))
      fail('UNSAFE_FILE_PATH');
    if (r.file_size > max) fail('TOO_LARGE');
    const res = await fetch(
      'https://api.telegram.org/file/bot' + token + '/' + r.file_path,
      opts,
    );
    if (!res.ok) fail('DOWNLOAD_' + res.status);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > max) fail('TOO_LARGE');
      chunks.push(chunk);
    }
    if (r.file_size && size !== r.file_size) fail('INCOMPLETE');
    return Buffer.concat(chunks);
  }
  fail('PHOTO_UNAVAILABLE_FOR_BOT');
}

async function migrate(db, row, storage, getPhoto = download) {
  const bytes = await getPhoto(row.channel_cover_file_id);
  if (bytes.length > max) fail('TOO_LARGE');
  const png =
    bytes.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452' &&
    bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082';
  if (
    !png &&
    (bytes.toString('hex', 0, 3) !== 'ffd8ff' ||
      bytes.subarray(-2).toString('hex') !== 'ffd9')
  )
    fail('UNSUPPORTED_IMAGE');
  const extension = png ? '.png' : '.jpg';
  const hash = digest(bytes);
  const marker = 'telegram-cover-' + row.id + '-' + hash + extension;
  let owned,
    committing = false;
  await db.query('BEGIN');
  try {
    const locked = (
      await db.query(
        'SELECT ' +
          fields +
          ',channel_poster_media_id FROM anime WHERE id=$1 FOR UPDATE',
        [row.id],
      )
    ).rows[0];
    if (!locked || locked.channel_poster_media_id) fail('ALREADY_ASSIGNED');
    const { channel_poster_media_id, ...before } = locked;
    if (JSON.stringify(before) !== JSON.stringify(row))
      fail('TEMPLATE_CHANGED');
    const prior = (
      await db.query(
        'SELECT id,storage_path FROM media_assets WHERE original_name=$1 LIMIT 1',
        [marker],
      )
    ).rows[0];
    const id = prior?.id || randomUUID();
    const name = id + extension;
    const relative = 'media/' + name;
    const dest = path.join(storage, relative);
    if (prior && prior.storage_path !== relative) fail('MEDIA_PATH_CHANGED');
    if (!prior) {
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const file = await fs.open(dest, 'wx', 0o640);
      owned = dest;
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      const base = (
        process.env.MEDIA_PUBLIC_BASE_URL || 'https://api.shiori.cloud'
      ).replace(/\/+$/, '');
      await db.query(
        'INSERT INTO media_assets(id,file_name,original_name,mimetype,url,storage_path,size) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          id,
          name,
          marker,
          png ? 'image/png' : 'image/jpeg',
          base + '/api/v1/media/serve/' + id,
          relative,
          bytes.length,
        ],
      );
    }
    if (digest(await fs.readFile(dest)) !== hash) fail('PHOTO_MISMATCH');
    const after = (
      await db.query(
        'UPDATE anime SET channel_poster_media_id=$1, updated_at=now() WHERE id=$2 AND channel_poster_media_id IS NULL RETURNING ' +
          fields,
        [id, row.id],
      )
    ).rows[0];
    if (JSON.stringify(after) !== JSON.stringify(before))
      fail('TEMPLATE_MISMATCH');
    committing = true;
    await db.query('COMMIT');
    return {
      slug: row.slug,
      media_id: id,
      bytes: bytes.length,
      sha256: hash,
      template_preserved: true,
    };
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    if (owned && !committing) await fs.unlink(owned).catch(() => {});
    throw e;
  }
}

async function main(mode, approved) {
  if (!['--hotaru', '--remaining', '--plan'].includes(mode))
    fail('MODE_REQUIRED');
  if (
    !process.env.DATABASE_URL ||
    !process.env.MEDIA_STORAGE_PATH ||
    !(max > 0)
  )
    fail('CONFIG_REQUIRED');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const rows = (
      await db.query(
        'SELECT ' +
          fields +
          ',channel_poster_media_id FROM anime WHERE ' +
          valid +
          ' ORDER BY id',
      )
    ).rows;
    const first = rows.find((r) => r.slug === pilot);
    const pending = rows.filter(
      (r) => !r.channel_poster_media_id && !r.channel_caption_template,
    );
    console.log({
      templates: rows.length,
      pending: pending.length,
      hotaru: first?.channel_poster_media_id || 'unassigned',
    });
    if (mode === '--plan') return;
    if (!first || first.id !== 'f511b809-5869-4bd7-9e84-3da34e81e201')
      fail('HOTARU_NOT_FOUND');
    if (
      mode === '--remaining' &&
      (!approved ||
        first.channel_poster_media_id !== approved ||
        rows.length !== 53)
    )
      fail('CHECK_PILOT_AND_COUNT');
    const selected =
      mode === '--hotaru' ? pending.filter((r) => r.id === first.id) : pending;
    let skipped = 0;
    for (const entry of selected) {
      const { channel_poster_media_id, ...row } = entry;
      try {
        console.log(await migrate(db, row, process.env.MEDIA_STORAGE_PATH));
      } catch (e) {
        if (
          mode !== '--remaining' ||
          ![
            'NO_FILE_PATH',
            'UNSAFE_FILE_PATH',
            'TOO_LARGE',
            'UNSUPPORTED_IMAGE',
            'PHOTO_UNAVAILABLE_FOR_BOT',
            'INCOMPLETE',
            'DOWNLOAD_404',
          ].includes(e.safeCode)
        ) {
          console.error('Stopped at', row.slug || row.id);
          throw e;
        }
        console.error('Skipped', row.slug || row.id, e.safeCode);
        skipped++;
      }
      if (mode === '--remaining') await new Promise((r) => setTimeout(r, 500));
    }
    console.log('Imported:', selected.length - skipped, 'Skipped:', skipped);
    if (skipped) process.exitCode = 2;
  } finally {
    await db.end();
  }
}
module.exports = { migrate, download };
if (require.main === module || process.argv[1] === '-')
  main(process.argv[2], process.argv[3]).catch((e) => {
    console.error('STOP', e.safeCode || e.code || e.name);
    process.exitCode = 1;
  });
