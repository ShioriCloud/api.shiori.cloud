require('reflect-metadata')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { DataSource } = require('typeorm')
const { AnimeAdminService } = require('../dist/modules/anime-admin/anime-admin.service')

// Use a fresh, disposable PostgreSQL instance only.
async function run() {
  const db = await new DataSource({
    type: 'postgres', host: '127.0.0.1', port: 55386, username: 'postgres',
    database: 'catalog_p2_test', entities: ['dist/entities/*.entity.js'],
  }).initialize()
  try {
    assert.equal((await db.query("SELECT count(*) FROM pg_tables WHERE schemaname='public'"))[0].count, '0')
    await db.synchronize()
    const sql = fs.readFileSync('scripts/sql/catalog_aliases.sql', 'utf8')
    await db.query('ALTER TABLE genres DROP COLUMN alias; ALTER TABLE studios DROP COLUMN alias; ALTER TABLE translators DROP COLUMN alias')
    await db.query(sql)
    await db.query(sql)
    const anime = await db.getRepository('Anime').save({title:'Catalog test'})
    const service = Object.create(AnimeAdminService.prototype)
    for (const kind of ['Genre','Studio','Translator']) {
      const key = kind.toLowerCase()
      service[key+'Repo'] = db.getRepository('Anime'+kind)
      service[key+'LinkRepo'] = db.getRepository('Anime'+kind+'Link')
      const save = body => service['upsert'+kind](body)
      const list = search => service['list'+kind+'s']({search})
      const row = await save({slug:'sample',name:'Alpha',name_en:'Alpha',alias:' کی‌کو '})
      assert.equal((await list('كيكو'))[0].id,row.id)
      assert.equal((await list('ALPHA'))[0].anime_count,0)
      assert.equal((await list('%')).length,0)
      await service[key+'LinkRepo'].save({animeId:anime.id, [key+'Id']:row.id})
      const page = await service['list'+kind+'s']({page:1,limit:10,search:'كيكو'})
      assert.equal(page.items[0].anime_count,1)
      await save({id:row.id,alias:'Beta'})
      assert.equal((await list('beta'))[0].id,row.id)
      await save({id:row.id,alias:null})
      assert.equal((await list('beta')).length,0)
      await assert.rejects(save({slug:'sample',name:'Duplicate'}), {code:'23505'})
    }
    console.log('PASS catalog aliases, normalization, counts and unique slugs')
  } finally { await db.destroy() }
}
run().catch(e => { console.error(e); process.exitCode = 1 })
