// Run after npm run build. PG_BIN points to initdb and pg_ctl.
// A fresh temporary loopback-only cluster is created for this test.
require('reflect-metadata')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DataSource } = require('typeorm')
const { validateOrReject } = require('class-validator')
const { SupportTicket } = require('../dist/entities/support-ticket.entity')
const { SupportTicketMessage } = require('../dist/entities/support-ticket-message.entity')
const { SupportTicketsService } = require('../dist/modules/support-tickets/support-tickets.service')
const { StaffReplyDto } = require('../dist/modules/support-tickets/support-tickets.dto')

async function test(db) {
  const tickets = db.getRepository(SupportTicket)
  const messages = db.getRepository(SupportTicketMessage)
  const service = new SupportTicketsService(tickets, messages, { find: async () => [] })
  const [a,b] = await tickets.save(['A','B'].map(subject => ({
    subject, category:'other', telegramUserId:'11',
  })))
  await tickets.save([
    { subject:'C', category:'other', status:'closed', telegramUserId:'11' },
    { subject:'D', category:'bug_report', status:'open', telegramUserId:'11' },
  ])
  const filtered = await service.listAdmin({ category:'other', status:'open', page:2, limit:1 })
  assert.equal(filtered.items.length, 1)
  assert.equal(filtered.total, 2)
  assert.equal(filtered.totalPages, 2)
  assert.deepEqual(filtered.summary, { open:2, answered:0, closed:1 })
  const empty = await service.listAdmin({ category:'other', status:'answered' })
  assert.equal(empty.total, 0)
  assert.deepEqual(empty.summary, filtered.summary)
  const input = { body:'نمونه', request_id:randomUUID() }
  const reply = (data=input, ticket=a, actor='22') => service.replyAdmin(actor, ticket.id, data)
  await validateOrReject(Object.assign(new StaffReplyDto(), input))
  await assert.rejects(validateOrReject(Object.assign(new StaffReplyDto(), input, {request_id:'bad'})))
  await db.query("ALTER TABLE support_tickets ADD CONSTRAINT forced CHECK (status <> 'answered')")
  await assert.rejects(reply(), /forced/)
  assert.equal(await messages.count(), 0)
  await db.query("ALTER TABLE support_tickets DROP CONSTRAINT forced")

  // Drop the HTTP connection only after the actual service transaction commits.
  let committed = false
  const server = http.createServer(async (req,res) => {
    try {
      let body = ''
      for await (const chunk of req) body += chunk
      const result = await reply(JSON.parse(body))
      if (!committed) {
        committed = true
        return res.destroy()
      }
      res.end(JSON.stringify(result))
    } catch (e) { console.error(e); res.writeHead(500).end() }
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  try {
    const post = () => fetch('http://127.0.0.1:'+server.address().port, {
      method:'POST', body:JSON.stringify(input),
    })
    await assert.rejects(post(), /fetch failed/)
    assert.equal(committed,true)
    const result = await (await post()).json()
    assert.equal(result.status,'answered')
    assert.deepEqual(result.messages.map(m => m.id), [input.request_id])
  } finally { server.close() }

  for (const failed of [
    () => reply({...input,body:'تغییر'}),
    () => reply(input,b),
    () => reply(input,a,'33'),
  ]) await assert.rejects(failed(), e=>e.status===409)

  const next = {...input,request_id:randomUUID()}
  await Promise.all([reply(next), reply(next), reply(next)])
  assert.equal(await messages.count(),2)
  await tickets.update(a.id,{status:'closed'})
  assert.equal((await reply()).status,'closed')
  await assert.rejects(reply({...input, request_id:randomUUID()}), e=>e.status===403)
  await reply({body:'legacy'},b)
  assert.equal(await messages.count(),3)
  const snapshot = async () => (await service.listAdmin({})).items.find(t => t.id === b.id)
  const close = row => service.closeAnswered(b.id, row)
  const stale = row => assert.rejects(close(row), e => e.status === 409)
  const { SupportTicketsAdminController } = require('../dist/modules/support-tickets/support-tickets-admin.controller')
  const controller = new SupportTicketsAdminController(service)
  const original = await snapshot()
  assert.throws(() => controller.closeAnswered({portalRole:'user'},b.id,original),e=>e.status===403)
  for (const portalRole of ['moderator','admin']) {
    await assert.rejects(controller.closeAnswered({portalRole},b.id,{...original,message_count:0}),e=>e.status===409)
  }
  assert.match(original.revision, /^\d+$/)
  await stale({...original,message_count:0})
  await reply({body:'second'},b)
  await stale(original)
  const before = await snapshot()
  await tickets.update(b.id,{subject:'changed'})
  await stale(before)
  const current = await snapshot()
  await service.replyMine('11',b.id,{body:'new'})
  await stale(current)
  await stale(await snapshot())
  await reply({body:'again'},b)
  const fresh = await snapshot()
  const results = await Promise.allSettled([close(fresh),close(fresh),close(fresh)])
  assert.equal(results.filter(r => r.status === 'fulfilled').length,1)
  assert.equal((await snapshot()).status,'closed')
  await assert.rejects(service.replyMine('11',b.id,{body:'late'}),e=>e.status===403)
  await stale(fresh)
  await service.updateStatusAdmin(b.id,{status:'answered'})
  const race = await snapshot()
  const [user, admin] = await Promise.allSettled([
    service.replyMine('11',b.id,{body:'race'}), close(race)
  ])
  const after = await snapshot()
  if (user.status === 'fulfilled') {
    assert.equal(admin.reason.status,409)
    assert.equal(after.status,'open')
    assert.equal(after.message_count,race.message_count+1)
  } else {
    assert.equal(user.reason.status,403)
    assert.equal(admin.status,'fulfilled')
    assert.equal(after.status,'closed')
    assert.equal(after.message_count,race.message_count)
  }
  console.log('PASS conditional close, stale revisions, user reply and concurrent close')
  console.log('PASS rollback, lost HTTP acknowledgement, replay, concurrency, conflicts, closure and legacy')
}

async function run() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ticket-test-'))
  const pg = (cmd,...args) => execFileSync(path.join(process.env.PG_BIN,cmd),args,{windowsHide:true,stdio:'ignore'})
  const password = randomUUID()
  const file = path.join(dir,'pw')
  const data = path.join(dir,'data')
  const port = 55483
  let started = false, db
  try {
    fs.writeFileSync(file,password)
    pg('initdb','-D',data,'-U','postgres','-A','scram-sha-256','--pwfile='+file,'-E','UTF8','--no-locale')
    fs.unlinkSync(file)
    pg('pg_ctl','-D',data,'-l',path.join(dir,'server.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start')
    started = true
    db = await new DataSource({
      type:'postgres',host:'127.0.0.1',port,username:'postgres',password,database:'postgres',
      uuidExtension:'pgcrypto', installExtensions:false,
      entities:[SupportTicket,SupportTicketMessage], synchronize:true,
    }).initialize()
    await test(db)
  } finally {
    if (db) await db.destroy()
    if (started) pg('pg_ctl','-D',data,'-m','fast','-w','stop')
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
