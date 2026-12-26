require('reflect-metadata')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { DataSource } = require('typeorm')
const { AnimeComment, AnimeCommentReport } = require('../dist/entities')
const { AnimeCommentsAdminService } = require('../dist/modules/anime-comments/anime-comments-admin.service')

async function run() {
  const db = await new DataSource({
    type: 'postgres', host: '127.0.0.1', port: 55374, username: 'postgres',
    database: 'shiori_anime_edit_test', uuidExtension: 'pgcrypto',
    entities: [AnimeComment, AnimeCommentReport],
  }).initialize()
  try {
    assert.deepEqual(await db.query("SELECT 1 FROM pg_tables WHERE schemaname='public'"), [])
    await db.synchronize()
    const comments = db.getRepository(AnimeComment)
    const reports = db.getRepository(AnimeCommentReport)
    let notifications = 0
    const service = new AnimeCommentsAdminService(comments, reports, null, null, {
      async deliverPublishNotificationsForComment() { notifications++ },
    })
    const { id } = await comments.save({ animeId: randomUUID(), telegramUserId: '1', body: 'test' })
    const seed = () => reports.insert(['2','3'].map(telegramUserId => ({ commentId: id, telegramUserId })))
    async function check(deleted, count) {
      assert.equal((await comments.findOneByOrFail({ id })).isDeleted, deleted)
      assert.equal(await reports.count(), count)
      assert.deepEqual(await service.getPendingReportedCommentCount(), { pending: count ? 1 : 0 })
    }
    await seed()
    await check(false, 2)
    await service.dismissReports(id)
    await check(false, 0)
    await seed()
    await db.query(`CREATE FUNCTION fail_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'forced failure'; END $$;
      CREATE TRIGGER fail BEFORE DELETE ON anime_comment_reports FOR EACH ROW EXECUTE FUNCTION fail_delete()`)
    await assert.rejects(service.removeComment(id), /forced failure/)
    await check(false, 2)
    await db.query('DROP TRIGGER fail ON anime_comment_reports')
    await service.removeComment(id)
    await check(true, 0)
    const conflict = error => error.getStatus() === 409
    await assert.rejects(service.moderateComment(id, 'approved'), conflict)
    const pending = await comments.save({ animeId: randomUUID(), telegramUserId: '2', body: 'race' })
    const approve = () => service.moderateComment(pending.id, 'approved')
    const race = await Promise.allSettled([approve(), approve(), approve()])
    assert.equal(race.filter(row => row.status === 'fulfilled').length, 1)
    for (const row of race) if (row.status === 'rejected') assert.ok(conflict(row.reason))
    const before = await comments.findOneByOrFail({ id: pending.id })
    assert.equal(before.moderationStatus, 'approved')
    await assert.rejects(service.moderateComment(pending.id, 'rejected'), conflict)
    assert.deepEqual(await comments.findOneByOrFail({ id: pending.id }), before)
    assert.equal(notifications, 1)
    console.log('PASS concurrent approval, deleted and reviewed conflicts, one notification')
    console.log('PASS dismissal, distinct count, rollback and retry')
  } finally {
    await db.destroy()
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
