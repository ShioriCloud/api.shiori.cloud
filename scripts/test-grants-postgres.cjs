require('reflect-metadata')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { DataSource } = require('typeorm')
const { TelegramUser, DownloadTokenLedger, AdminAuditEvent } = require('../dist/entities')
const { TelegramUsersAdminService } = require('../dist/modules/telegram-users-admin/telegram-users-admin.service')
const { ConfirmGrantDto } = require('../dist/modules/telegram-users-admin/telegram-users-admin.dto')
const { validateOrReject } = require('class-validator')

async function run() {
  const db = await new DataSource({
    type: 'postgres', host: '127.0.0.1', port: 55375, username: 'postgres',
    database: 'shiori_grants_test', uuidExtension: 'pgcrypto',
    entities: [TelegramUser, DownloadTokenLedger, AdminAuditEvent],
  }).initialize()
  try {
    assert.deepEqual(await db.query("SELECT 1 FROM pg_tables WHERE schemaname='public'"), [])
    await db.synchronize()
    const usersRepo = db.getRepository(TelegramUser)
    const auditRepo = db.getRepository(AdminAuditEvent)
    const service = Object.assign(Object.create(TelegramUsersAdminService.prototype), { usersRepo, auditRepo })
    await usersRepo.insert(['11','22'].map(telegramUserId => ({ telegramUserId, firstName: 'Ali', downloadTokenBalance: 10 })))
    const grant = (request, id = '11') => service.confirmGrant(id, request, '22')
    const tokens = { request_id: randomUUID(), kind: 'tokens', expected: '10', amount: 5 }
    await validateOrReject(Object.assign(new ConfirmGrantDto(), tokens))
    await assert.rejects(validateOrReject(Object.assign(new ConfirmGrantDto(), tokens, { amount: 1.5 })))
    await db.query("ALTER TABLE admin_audit_events ADD CONSTRAINT forced CHECK (action <> 'grant_tokens')")
    await assert.rejects(grant(tokens), /forced/)
    assert.equal(await db.getRepository(DownloadTokenLedger).count(), 0)
    await db.query("ALTER TABLE admin_audit_events DROP CONSTRAINT forced")
    for (const request of [tokens, { request_id: randomUUID(), kind: 'days', expected: '', amount: 7 }]) {
      const results = await Promise.all([grant(request), grant(request), grant(request)])
      assert.equal(results.filter(r => !r.replayed).length, 1)
      assert.equal((await grant(request)).result, results[0].result)
      await assert.rejects(grant(request, '22'), e => e.status === 409)
      await assert.rejects(grant({ ...request, request_id: randomUUID() }), e => e.status === 409)
    }
    const user = await usersRepo.findOneByOrFail({ telegramUserId: '11' })
    assert.equal(user.downloadTokenBalance, 15)
    assert.ok(Math.abs(+user.subscriptionExpiresAt - Date.now() - 7*86400000) < 60000)
    assert.equal(await db.getRepository(DownloadTokenLedger).count(), 1)
    assert.equal((await service.listAuditEvents({target:'11'})).total, 2)
    assert.equal((await service.listAuditEvents({target:'22'})).total, 0)
    console.log('PASS rollback, concurrent grants, retries, stale previews, exact target')
  } finally { await db.destroy() }
}
run().catch(e => { console.error(e.stack); process.exitCode = 1 })
