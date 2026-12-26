require('reflect-metadata')
const assert = require('node:assert/strict')

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DataSource } = require('typeorm')
const { AnimeComment } = require('../dist/entities/anime-comment.entity')
const { AnimeCommentReport } = require('../dist/entities/anime-comment-report.entity')
const { BootQuote } = require('../dist/entities/boot-quote.entity')
const { AnimeCommentsAdminService } = require('../dist/modules/anime-comments/anime-comments-admin.service')
const { BootQuotesAdminService } = require('../dist/modules/boot-quotes-admin/boot-quotes-admin.service')

async function race(fn) {
  const results = await Promise.allSettled([fn(),fn()])
  const failures = results.filter(r => r.status === 'rejected')
  assert.equal(failures.length,1)
  assert.equal(failures[0].reason.status,409)
}

async function test(db) {
  const comments = db.getRepository(AnimeComment)
  const reports = db.getRepository(AnimeCommentReport)
  const quotes = db.getRepository(BootQuote)
  const empty = { find: async () => [] }
  const admin = new AnimeCommentsAdminService(comments,reports,empty,empty)
  const {id} = await comments.save({body:'sample',telegramUserId:'1',animeId:randomUUID()})
  const add = n => reports.save({commentId:id,telegramUserId:String(n)})
  for(let i=1;i<=6;i++) await add(i)
  const list = async () => (await admin.listReportedComments()).items[0]
  const before = await list()
  assert.equal(before.sample_reports.length,5)
  await add(7)
  await assert.rejects(admin.dismissReviewed(id,before.report_version),{status:409})
  assert.equal(await reports.count(),7)
  const current = await list()
  await race(() => admin.dismissReviewed(id,current.report_version))
  assert.equal(await reports.count(),0)
  assert.equal(await comments.countBy({isDeleted:false}),1)
  const service = new BootQuotesAdminService(quotes)
  const q = await quotes.save({text:'sample',attribution:'test',isActive:true})
  await race(() => service.toggleReviewed(q.id,false,q.updatedAt.toISOString()))
  assert.equal(await quotes.countBy({isActive:false}),1)
  await quotes.update(q.id,{text:'edited'})
  await assert.rejects(service.toggleReviewed(q.id,true,q.updatedAt.toISOString()),{status:409})
  console.log('PASS isolated PostgreSQL: stale sets, preservation, concurrent dismissal and status')
}

async function run() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reviewed-test-'))
  const pg = (cmd,...args) => execFileSync(path.join(process.env.PG_BIN,cmd),args,{windowsHide:true,stdio:'ignore'})
  const password = randomUUID()
  const file = path.join(dir,'pw')
  const data = path.join(dir,'data')
  const port = 55487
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
      entities:[AnimeComment,AnimeCommentReport,BootQuote], synchronize:true,
    }).initialize()
    await test(db)
  } finally {
    if (db) await db.destroy()
    if (started) pg('pg_ctl','-D',data,'-m','fast','-w','stop')
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})
