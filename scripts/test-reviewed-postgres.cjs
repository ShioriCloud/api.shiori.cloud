require('reflect-metadata')
const assert = require('node:assert/strict')

const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { DataSource, EntitySchema } = require('typeorm')
const { AutomationService } = require('../dist/modules/automation/automation.service')
const { SubtitleSubmission } = require('../dist/entities/subtitle-submission.entity')
const submissions = new EntitySchema({
  name:'SubtitleSubmission',target:SubtitleSubmission,columns:{
    id:{type:'uuid',primary:true,generated:'uuid'},
    telegramChatId:{type:String,name:'telegram_chat_id'},
    telegramMessageId:{type:String,name:'telegram_message_id'},
    telegramFileId:{type:String,name:'telegram_file_id'},
    originalFileName:{type:String,name:'original_file_name'},
    extractedMeta:{type:'jsonb',name:'extracted_meta'},
    animeId:{type:Number,name:'anime_id'},episodeNumber:{type:Number,name:'episode_number'},
    matchNote:{type:String,nullable:true},status:{type:String},
  },
})
const title = new EntitySchema({name:'Title',columns:{id:{type:Number,primary:true},title:{type:String}}})
const queue = new EntitySchema({
  name:'Queue',columns:{
    id:{type:'uuid',primary:true},updatedAt:{type:Date,name:'updated_at'},
    createdAt:{type:Date,name:'created_at',createDate:true},
    subtitleSubmissionId:{type:'uuid',name:'subtitle_submission_id',nullable:true},
    claimedAt:{type:'timestamptz',name:'claimed_at',nullable:true},
    claimedBy:{type:String,name:'claimed_by',nullable:true},
    claimId:{type:'uuid',name:'claim_id',nullable:true},
    draftId:{type:'uuid',name:'draft_id',nullable:true},
    downloadLink:{type:String,name:'download_link',nullable:true},
    archiveFileKey:{type:String,name:'archive_file_key',nullable:true},
    errorCode:{type:String,name:'error_code',nullable:true},
    errorMessage:{type:String,name:'error_message',nullable:true},
    idempotencyKey:{type:String,name:'idempotency_key'},state:{type:String},progress:{type:'jsonb'},
    episodeNumber:{type:'numeric',name:'episode_number'},selectedReleaseName:{type:String,name:'selected_release_name'},
    animeId:{type:Number,name:'anime_id'},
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
async function testClaims(db) {
  await db.transaction(async manager => {
    await manager.query('CREATE TEMP TABLE automation_jobs (id uuid) ON COMMIT DROP')
    const upgrade = fs.readFileSync(path.join(__dirname,'sql/automation_claim_id.sql'),'utf8')
    await manager.query(upgrade)
    await manager.query(upgrade)
    await manager.query('SELECT claim_id FROM pg_temp.automation_jobs')
  })
  const jobRepo = db.getRepository(queue)
  const service = Object.assign(Object.create(AutomationService.prototype), {
    jobRepo, profileRepo: { findOne: async () => null },
    scoped:manager=>Object.assign(Object.create(service),{jobRepo:manager.getRepository(queue)}),
  })
  const claim = async (worker, test = false) => (await service.claimJobs(worker, 1, test)).items
  const add = (n, fields = {}) => jobRepo.save({
    id: randomUUID(), animeId: 2, episodeNumber: n, selectedReleaseName: 'fixture',
    state: 'ELIGIBLE', idempotencyKey: 'sub:' + n, updatedAt: new Date(n), progress: {}, ...fields,
  })
  await jobRepo.clear()
  const first = await add(1)
  const results = await Promise.all(['one','two','three','four'].map(name => claim(name)))
  const winners = results.flat()
  assert.equal(winners.length, 1)
  const owner = winners[0].claimed_by
  assert.equal(winners[0].id, first.id)
  assert.equal(winners[0].anime_title, 'Newest')
  assert.equal((await jobRepo.findOneByOrFail({id:first.id})).claimedBy, owner)
  assert.deepEqual(await claim('outsider'), [])
  const credentials = item => ({worker_id:item.claimed_by,claim_id:item.claim_id,test_mode:item.test_mode})
  const original = credentials(winners[0])
  assert.deepEqual(await claim(owner),[])
  await service.heartbeat(first.id,{...original,release:true})
  const [next] = await claim(owner)
  assert.equal(next.id, first.id)
  assert.notEqual(next.claim_id,original.claim_id)
  await assert.rejects(service.workerProgress(first.id,original),{status:409})
  await jobRepo.update(first.id,{claimedAt:new Date(Date.now()-29*60000)})
  await service.heartbeat(first.id,credentials(next))
  assert.ok(Date.now()-(await jobRepo.findOneByOrFail({id:first.id})).claimedAt.getTime()<60000)
  await jobRepo.update(first.id,{claimedAt:new Date(Date.now()-31*60000)})
  await assert.rejects(service.heartbeat(first.id,credentials(next)),{status:409})
  const [replacement] = await claim('replacement')
  assert.equal(replacement.id, first.id)
  const snapshot = await jobRepo.findOneByOrFail({id:first.id})
  const stale = credentials(next)
  await assert.rejects(service.workerProgress(first.id,{...stale,state:'FAILED'}),{status:409})
  await assert.rejects(service.workerProgress(first.id,{...stale,progress:{stale:true}}),{status:409})
  await assert.rejects(service.heartbeat(first.id,{...stale,release:true}),{status:409})
  assert.deepEqual(await jobRepo.findOneByOrFail({id:first.id}),snapshot)
  // The old request must recheck the lease after waiting on another connection.
  const runner = db.createQueryRunner()
  await runner.connect()
  await runner.startTransaction()
  const renewed = randomUUID()
  try {
    await runner.manager.getRepository(queue).update(first.id,{claimId:renewed})
    const late = assert.rejects(service.workerProgress(first.id,{
      ...credentials(replacement),progress:{late:true},
    }),{status:409})
    await runner.commitTransaction()
    await late
    replacement.claim_id = renewed
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction()
    await runner.release()
  }
  assert.deepEqual((await jobRepo.findOneByOrFail({id:first.id})).progress,{})
  await service.workerProgress(first.id,{...credentials(replacement),progress:{resumed:true}})
  assert.equal((await jobRepo.findOneByOrFail({id:first.id})).progress.resumed,true)

  // Hold a lock on the oldest available job using a separate connection.
  // Active leases and sleeping releases must not consume the one available slot.
  for(let n=2;n<7;n++) await add(n,{claimedBy:'busy',claimedAt:new Date()})
  const test = await add(7,{idempotencyKey:'test:7'})
  await add(8,{state:'WAITING_FOR_RELEASE',progress:{nyaa_next_at:Date.now()+60000}})
  const locked = await add(9)
  const due = await add(10,{state:'WAITING_FOR_RELEASE',progress:{nyaa_next_at:1}})
  await db.transaction(async manager => {
    await manager.getRepository(queue).findOneOrFail({
      where:{id:locked.id},lock:{mode:'pessimistic_write'},
    })
    assert.equal((await claim('free'))[0].id, due.id)
  })
  assert.equal((await claim('next'))[0].id, locked.id)
  assert.deepEqual(await claim('live'), [])
  assert.equal((await claim('sandbox',true))[0].id,test.id)
  const sameWorker = await add(11)
  const simultaneous = await Promise.all([claim('same'),claim('same'),claim('same')])
  assert.deepEqual(simultaneous.flat().map(j => j.id), [sameWorker.id])
  const batch = await Promise.all([12,13,14,15].map(n => add(n)))
  const batches = await Promise.all(['left','right'].map(name => service.claimJobs(name,2)))
  assert.deepEqual(batches.map(b => b.items.length), [2,2])
  assert.deepEqual(batches.flatMap(b => b.items.map(j => j.id)).sort(), batch.map(j => j.id).sort())
  console.log('PASS concurrent claims, renewal, expiry, locked rows, scheduling and mode isolation')

  await jobRepo.clear()
  const link = 'https://archive.invalid/?start=get_fixture'
  const renders = []
  const warnings = []
  const events = []
  let failPreviewWrite = false
  Object.assign(service, {
    logger:{warn:message => warnings.push(message)},
    queueLiveStatus:async job=>job,
    eventRepo:{create:e=>e,save:async e=>{
      if(e.toState==='LINKED') throw Error('interrupted after receipt')
      if(failPreviewWrite && e.toState==='DRAFT_QUEUED') throw Error('preview event offline')
      events.push(e)
    }},
    channelDrafts:{createFromEpisode:async (_,episode,opts)=>{
      assert.deepEqual(opts,{testLink:link})
      renders.push(episode)
      return {preview:'fixture',poster:{media_id:'poster'}}
    }},
    scoped:manager=>Object.assign(Object.create(service),{jobRepo:manager.getRepository(queue)}),
  })
  const live = await add(16,{state:'ARCHIVING'})
  const [archiver] = await claim('archiver')
  await assert.rejects(service.workerProgress(live.id,{
    ...credentials(archiver),
    state:'LINKED',download_link:link,archive_file_key:'fixture',
  }),/interrupted after receipt/)
  const receipt = {state:'LINKED',downloadLink:link,archiveFileKey:'fixture'}
  const sandbox = await add(17,{...receipt,idempotencyKey:'test:17'})
  const legacy = await add(18,{...receipt,draftId:randomUUID()})
  const published = await add(19,{...receipt,progress:{publication:{phase:'published'}}})
  const read = row => jobRepo.findOneByOrFail({id:row.id})
  assert.equal((await read(live)).state,'LINKED')
  assert.deepEqual(renders,[])
  const polls = await Promise.all(['alpha','beta','gamma'].map(name=>claim(name)))
  assert.deepEqual(polls.flat(),[])
  assert.deepEqual(renders,[16])
  const ready = await read(live)
  assert.equal(ready.state,'DRAFT_QUEUED')
  assert.equal(ready.progress.publication.phase,'preview')
  assert.equal((await read(sandbox)).state,'LINKED')
  assert.deepEqual(await claim('test',true),[])
  assert.equal((await read(sandbox)).state,'TEST_COMPLETED')
  assert.equal((await read(sandbox)).progress.publication,undefined)
  assert.deepEqual(await claim('again'),[])
  assert.equal((await read(legacy)).state,'LINKED')
  assert.equal((await read(published)).progress.publication.phase,'published')
  assert.deepEqual(renders,[16,17])
  assert.deepEqual(events.map(e=>e.toState),['DRAFT_QUEUED','TEST_COMPLETED'])
  assert.deepEqual(warnings,[])
  const interrupted = await add(20,receipt)
  failPreviewWrite = true
  assert.deepEqual(await claim('during-outage'),[])
  assert.equal(warnings.length,1)
  const rolledBack = await read(interrupted)
  assert.equal(rolledBack.state,'LINKED')
  assert.equal(rolledBack.downloadLink,link)
  assert.equal(rolledBack.progress.publication,undefined)
  failPreviewWrite = false
  assert.deepEqual(await claim('after-outage'),[])
  assert.equal((await read(interrupted)).state,'DRAFT_QUEUED')
  assert.equal(events.filter(e=>e.jobId===interrupted.id).length,1)
  console.log('PASS interrupted LINKED recovery, concurrent polls, protected drafts and test isolation')
}
async function testRedelivery(db) {
  const jobRepo = db.getRepository(queue)
  const subRepo = db.getRepository(SubtitleSubmission)
  const service = Object.assign(Object.create(AutomationService.prototype),{jobRepo,subRepo})
  for (const [index,state] of ['CANCELLED','FAILED'].entries()) {
    const episode = index + 1
    const original = await subRepo.save({
      animeId:1, episodeNumber:episode, telegramChatId:'fixture',telegramMessageId:String(episode),
      telegramFileId:'file',originalFileName:'Series.ass',status:'matched',
      extractedMeta:{file_unique_id:'stable'},
    })
    const job = await jobRepo.save({
      id:randomUUID(),animeId:1,episodeNumber:episode,subtitleSubmissionId:original.id,
      selectedReleaseName:'fixture',idempotencyKey:'sub:'+original.id,updatedAt:new Date(1),
      state,progress:{checkpoint:42},errorMessage:'unchanged',
    })
    const read = () => jobRepo.findOneByOrFail({id:job.id})
    const before = await read()
    const count = await jobRepo.count()
    const body = {
      anime_id:'1',episode_number:episode,original_file_name:'Series.ass',
      telegram_chat_id:'fixture',telegram_message_id:episode,telegram_file_id:'file',
    }
    for (const post of [
      body,
      {...body,telegram_message_id:episode+10},
      {...body,telegram_message_id:episode+20,telegram_file_id:'rotated',extracted_meta:{file_unique_id:'stable'}},
    ]) {
      for (let i=0;i<2;i++) {
        const result = await service.ingestSubtitleSubmission(post)
        assert.equal(result.duplicate,true)
        assert.equal(result.job.id,job.id)
        assert.equal(result.job.state,state)
      }
    }
    const revision = {...original,id:randomUUID(),telegramFileId:'corrected',extractedMeta:{}}
    assert.equal(await service.findPairedJob(revision),null)
    assert.equal(await service.findPairedJob({...revision,originalFileName:'Series.zip'}),null)
    assert.equal(await service.findPairedJob({...original,extractedMeta:{test_mode:true}}),null)
    assert.equal(await jobRepo.count(),count)
    assert.deepEqual(await read(),before)
  }
  console.log('PASS terminal redelivery, reposted files, paired receipts, corrected revisions and mode isolation')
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
      entities:[AnimeComment,AnimeCommentReport,BootQuote,title,queue,submissions], synchronize:true,
      extra:{statement_timeout:5000},
    }).initialize()
    await testQueue(db)
    await testClaims(db)
    await testRedelivery(db)
    await test(db)
  } finally {
    if (db) await db.destroy()
    if (started) pg('pg_ctl','-D',data,'-m','fast','-w','stop')
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})
