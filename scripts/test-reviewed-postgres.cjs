require('reflect-metadata')
const assert = require('node:assert/strict')

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DataSource, EntitySchema } = require('typeorm')
const { AutomationService } = require('../dist/modules/automation/automation.service')
const title = new EntitySchema({name:'Title',columns:{id:{type:Number,primary:true},title:{type:String}}})
const queue = new EntitySchema({
  name:'Queue',columns:{
    id:{type:'uuid',primary:true},updatedAt:{type:Date,name:'updated_at'},
    idempotencyKey:{type:String,name:'idempotency_key'},state:{type:String},progress:{type:'jsonb'},
    episodeNumber:{type:'numeric',name:'episode_number'},selectedReleaseName:{type:String,name:'selected_release_name'},
  },relations:{anime:{type:'many-to-one',target:'Title',joinColumn:{name:'anime_id'}}}
})
async function testQueue(db) {
  const jobRepo=db.getRepository(queue)
  const service=Object.assign(Object.create(AutomationService.prototype),{jobRepo})
  await db.getRepository(title).save([{id:1,title:'Hidden_100%'},{id:2,title:'Newest'}])
  const rows=Array.from({length:85},(_,i)=>({
    id:randomUUID(),updatedAt:new Date(1000+i),anime:{id:i<4?1:2},
    idempotencyKey:i===0?'test:old':'live:'+i,episodeNumber:i===0?12345.5:1,
    selectedReleaseName:i===0?'ریلیز ۱۲':'new',state:['FAILED','SEARCHING','PUBLISHED','WAITING_FOR_RELEASE'][i]||'CANCELLED',
    progress:[{}, {nyaa_misses:3},{publication:{notification:'failed'}},{nyaa_wait_started_at:1}][i]||{}
  }))
  await jobRepo.save(rows)
  const list=opts=>service.listJobs({limit:80,...opts})
  assert.equal((await list({})).items.length,80)
  for(const search of ['hidden_100%', '۱۲۳۴۵.۵','ریلیز 12',rows[0].id]) {
    const result=await list({search,mode:'test',scope:'attention'})
    assert.equal(result.total,1)
    assert.equal(result.items[0].id,rows[0].id)
    assert.equal(result.items[0].test_mode,true)
  }
  assert.equal((await list({search:'%',mode:'live'})).total,3)
  assert.equal((await list({scope:'active'})).total,4)
  assert.equal((await list({state:'FAILED',mode:'live'})).total,0)
  assert.equal((await list({scope:'attention',limit:1,offset:3})).items[0].id,rows[0].id)
  assert.equal((await list({offset:80})).items.length,5)
  console.log('PASS queue search before pagination, scope, literals, mode and offset')
}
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
  const add = n => reports.save({commentId:id,telegramUserId:String(n),reason:n===1?null:'reason '+n,createdAt:new Date(1000)})
  for(let i=1;i<=27;i++) await add(i)
  const list = async () => (await admin.listReportedComments()).items[0]
  const before = await list()
  assert.equal(before.sample_reports.length,5)
  const more = await admin.reportReasons(id,before.report_version,5)
  assert.equal(more.total,27)
  assert.equal(more.items.length,20)
  const last = await admin.reportReasons(id,before.report_version,25)
  const all = [...before.sample_reports,...more.items,...last.items]
  assert.equal(all.length,27)
  assert.equal(new Set(all.map(r=>r.id)).size,27)
  assert.ok(all.some(r=>r.reason===null))
  await assert.rejects(admin.reportReasons(id,before.report_version,-1),{status:400})
  await add(28)
  await assert.rejects(admin.reportReasons(id,before.report_version,5),{status:409})
  await assert.rejects(admin.dismissReviewed(id,before.report_version),{status:409})
  assert.equal(await reports.count(),28)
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
      entities:[AnimeComment,AnimeCommentReport,BootQuote,title,queue], synchronize:true,
    }).initialize()
    await testQueue(db)
    await test(db)
  } finally {
    if (db) await db.destroy()
    if (started) pg('pg_ctl','-D',data,'-m','fast','-w','stop')
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})
