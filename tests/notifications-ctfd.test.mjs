import {prepareCtfdArchive} from '../lib/ctfd-prepare.mjs';
import {MAX_CHALLENGES} from '../lib/pack-limits.mjs';
// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,cpSync,mkdirSync,mkdtempSync,symlinkSync,writeFileSync,rmSync} from 'node:fs';import {resolve} from 'node:path';import {tmpdir} from 'node:os';import {spawnSync} from 'node:child_process';import {zipSync,unzipSync,strToU8} from 'fflate';import {parseGame,parseChallenges} from '../lib/config-schema.mjs';import {createApi} from '../server/api.mjs';import {initializeSchema,createSQLiteAdapter} from '../server/sqlite.mjs';import {createSnapshot,validateSnapshot} from '../server/backup.mjs';import {defaultTheme,parseTheme} from '../lib/theme-schema.mjs';
function setup(){const sqlite=new DatabaseSync(':memory:');initializeSchema(sqlite);const db=createSQLiteAdapter(sqlite),config=parseGame('characters:\n - id: web\n   name: Web\naccounts:\n allowRegistration: true\n users:\n  - username: teacher\n    password: teacher-password\n    role: admin\n    hero: web'),challenges=parseChallenges(readFileSync('content/challenges.yaml','utf8')),files=new Map(),api=createApi({db,config,challenges,assetStore:{async get(k){return files.get(k)||null},async put(k,v){files.set(k,v)}},readBaseAsset:p=>{try{return new Uint8Array(readFileSync('public'+p))}catch{return null}}});function client(){let cookie='';return async(path,body,method=body?'POST':'GET')=>{const r=await api(new Request('http://quest.test'+path,{method,headers:{Origin:'http://quest.test',Cookie:cookie,...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined}));if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return {status:r.status,data:r.headers.get('content-type')?.includes('json')?await r.json():null,r};};}return{sqlite,db,config,challenges,files,client};}
async function login(c,name){return c('/api/auth',{username:name,password:name==='teacher'?'teacher-password':'student-password',hero:'web',mode:name==='teacher'?'login':'register'});}
function archive(overrides={}){const tables={challenges:[{id:1,name:'Static CTFd challenge',description:'Find [the file](/files/abc/input.txt) and [docs](https://example.org/docs).',category:'Forensics',value:100,type:'standard',state:'visible',logic:'any',connection_info:'nc example.org 1234',attribution:'Instructor'},{id:2,name:'Regex challenge',description:'A regex flag.',category:'Regex',value:50,type:'standard',state:'visible'},{id:3,name:'Dynamic challenge',description:'Dynamic scoring.',category:'Web',value:0,type:'dynamic',state:'hidden',initial:500,minimum:0,decay:20}],flags:[{id:1,challenge_id:1,type:'static',content:'FLAG{Strict}',data:null},{id:2,challenge_id:1,type:'static',content:'hello',data:'case_insensitive'},{id:3,challenge_id:2,type:'regex',content:'FLAG\\{[0-9]+\\}',data:null},{id:4,challenge_id:3,type:'static',content:'zero',data:null}],hints:[{id:1,challenge_id:1,title:'Clue',content:'Inspect the file.',cost:10}],files:[{id:1,type:'challenge',challenge_id:1,location:'abc/input.txt'}],tags:[{id:1,challenge_id:1,value:'intro'}],users:[{id:1,name:'Student One!',type:'user',team_id:1,password:'$bcrypt-sha256$not-reused'},{id:2,name:'teacher',type:'admin',team_id:1,password:'hash',banned:false}],teams:[{id:1,name:'CTFd Team',password:'hash'}],solves:[{id:1,user_id:1,challenge_id:1}],...overrides};const entries={};for(const [name,rows] of Object.entries(tables))entries['db/'+name+'.json']=strToU8(JSON.stringify({count:rows.length,results:rows,meta:{}}));entries['uploads/abc/input.txt']=strToU8('file contents');return zipSync(entries);}
function form(bytes,report,extra={}){const f=new FormData();f.set('file',new File([bytes],'ctfd.zip'));f.set('users','true');f.set('teams','true');if(report){f.set('action','apply');for(const key of ['fingerprint','themeRevision','contentRevision'])f.set(key,String(report[key]));}for(const [k,v] of Object.entries(extra))f.set(k,String(v));return f;}
test('CTFd zero-byte tables preview and import through both direct and prepared uploads',async()=>{
 for(const prepare of [bytes=>bytes,prepareCtfdArchive]){
  const s=setup();try{
   const admin=s.client();await login(admin,'teacher');const entries=unzipSync(archive());
   for(const name of ['tags','solutions','users','teams','solves'])entries['db/'+name+'.json']=new Uint8Array();
   const bytes=prepare(zipSync(entries)),preview=await admin('/api/admin/ctfd-import',form(bytes));
   assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(preview.data.report.challenges.length,3);assert.equal(preview.data.report.users.length,0);assert.equal(preview.data.report.teams.length,0);
   assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM ctfd_imports').get().n,0);assert.equal(s.files.size,0);
   const applied=await admin('/api/admin/ctfd-import',form(bytes,preview.data.report));assert.equal(applied.status,200,JSON.stringify(applied.data));assert.equal(applied.data.imported,true);
   assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM ctfd_imports').get().n,1);
  }finally{s.sqlite.close();}
 }
});
test('notifications authorize senders, isolate targeted audiences, snapshot team recipients, support read state and idempotent retries',async()=>{const s=setup();try{const admin=s.client(),a=s.client(),b=s.client(),mate=s.client(),anon=s.client();await login(admin,'teacher');await login(a,'alice');await login(b,'bobby');await login(mate,'allie');const team=(await a('/api/teams',{mode:'create',name:'Team A',password:'team-password'})).data.team;await mate('/api/teams',{mode:'join',id:team.id,password:'team-password'});assert.equal((await anon('/api/notifications')).status,401);assert.equal((await a('/api/admin/notifications')).status,403);const payload={id:crypto.randomUUID(),title:'Team notice',body:'Private team announcement',scope:'teams',targets:[team.id]};const retried=await Promise.all([admin('/api/admin/notifications',payload),admin('/api/admin/notifications',payload)]);assert.ok(retried.every(r=>r.status===200));assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,1);assert.equal((await a('/api/notifications')).data.unread,1);assert.equal((await mate('/api/notifications')).data.unread,1);assert.equal((await b('/api/notifications')).data.notifications.length,0);await b('/api/notifications',{action:'read',id:payload.id});assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM notification_reads').get().n,0);await a('/api/notifications',{action:'read',id:payload.id});assert.equal((await a('/api/notifications?summary=true')).data.unread,0);assert.equal((await mate('/api/notifications?summary=true')).data.unread,1);await admin('/api/admin/teams',{id:team.id},'DELETE');assert.equal((await mate('/api/notifications')).data.notifications.length,1);const everyone={id:crypto.randomUUID(),title:'Everyone',body:'Class announcement',scope:'all',targets:[]};await admin('/api/admin/notifications',everyone);assert.equal((await b('/api/notifications')).data.unread,1);await admin('/api/admin/notifications',{id:crypto.randomUUID(),title:'Specific user',body:'Hi Bobby',scope:'users',targets:['bobby']});assert.equal((await b('/api/notifications')).data.unread,2);assert.equal((await a('/api/notifications')).data.notifications.length,2);await b('/api/notifications',{action:'readAll'});assert.equal((await b('/api/notifications?summary=true')).data.unread,0);assert.equal((await a('/api/admin/notifications',everyone)).status,403);assert.equal((await admin('/api/admin/notifications',{...everyone,body:'Different'})).status,409);}finally{s.sqlite.close();}});
test('CTFd preview is read-only; import retains fields/files, random reachable placement, account/team mappings, static flag rules and new credentials',async()=>{const s=setup();try{const admin=s.client(),student=s.client();await login(admin,'teacher');await login(student,'alice');const bytes=archive();assert.equal((await student('/api/admin/ctfd-import',form(bytes))).status,403);const preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;assert.equal(report.challenges.length,3);assert.equal(report.users.length,2);assert.equal(report.teams.length,1);assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,0);assert.equal(s.files.size,0);assert.ok(report.warnings.some(w=>w.includes('Dynamic scoring')));assert.equal(report.challenges.find(c=>c.name==='Regex challenge').visibility,'hidden');const concurrent=await Promise.all([admin('/api/admin/ctfd-import',form(bytes,report)),admin('/api/admin/ctfd-import',form(bytes,report))]);assert.ok(concurrent.every(r=>r.status===200),JSON.stringify(concurrent.map(r=>({status:r.status,error:r.data.error}))));const imported=concurrent.find(r=>r.data.imported);assert.ok(imported);assert.equal(imported.status,200,JSON.stringify(imported.data));assert.equal(imported.data.credentials.length,3);const state=(await admin('/api/admin/challenges')).data;const c=state.challenges.find(c=>c.object==='Static CTFd challenge');assert.equal(c.points,100);assert.equal(c.hints[0].cost,10);assert.equal(c.downloads.length,2);assert.match(c.text,/Connection:/);assert.match(c.text,/Attribution:/);assert.match(c.text,/Tags: intro/);const file=await student(c.downloads[0].url);assert.equal(await file.r.text(),'file contents');const credentials=imported.data.credentials.find(c=>c.kind==='user'&&c.sourceName==='Student One!');const user=s.client();assert.equal((await user('/api/auth',{username:credentials.login,password:credentials.password,mode:'login'})).status,200);assert.equal((await user('/api/teams')).data.team.name,'CTFd Team');assert.equal((await user('/api/game',{id:c.id,answer:'flag{strict}'})).data.correct,false);assert.equal((await user('/api/game',{id:c.id,answer:'HELLO'})).data.correct,true);const cfg=(await user('/api/game')).data;assert.ok(!JSON.stringify(cfg).includes('FLAG{Strict}'));assert.ok(!JSON.stringify(cfg).includes('bcrypt'));const mapped=imported.data.credentials.find(c=>c.kind==='user'&&c.sourceName==='teacher');assert.notEqual(mapped.login,'teacher');assert.equal(s.sqlite.prepare('SELECT role FROM students WHERE username=?').get(mapped.login).role,'student');assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).data.alreadyImported,true);assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,1);const snapshot=await createSnapshot({db:s.db,config:s.config,challenges:s.challenges});assert.equal(validateSnapshot(snapshot).ctfdImports.length,1);assert.equal(snapshot.challenges.find(c=>c.object==='Regex challenge').ctfd.flags[0].type,'regex');}finally{s.sqlite.close();}});
test('CTFd malformed archives, stale previews and team-limit decisions do not write accounts or content',async()=>{const s=setup();try{const admin=s.client();await login(admin,'teacher');const unsafe=zipSync({'../db/challenges.json':strToU8('{}')});assert.equal((await admin('/api/admin/ctfd-import',form(unsafe))).status,400);const bytes=archive({users:Array.from({length:5},(_,i)=>({id:i+1,name:'User '+i,team_id:1,type:'user'}))});const report=(await admin('/api/admin/ctfd-import',form(bytes))).data.report;assert.equal(report.requiredMax,5);assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).status,400);assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM teams').get().n,0);const stale=s.client();await login(stale,'new-user');assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report,{raiseTeamLimit:true}))).status,409);const fresh=(await admin('/api/admin/ctfd-import',form(bytes))).data.report;assert.equal((await admin('/api/admin/ctfd-import',form(bytes,fresh,{raiseTeamLimit:true}))).status,200);assert.equal(s.sqlite.prepare("SELECT max_members FROM team_settings WHERE id='active'").get().max_members,5);}finally{s.sqlite.close();}});
test('notification delivery/read history and CTFd import records restore from full backups; old backups default cleanly',async()=>{const s=setup();try{const admin=s.client(),a=s.client();await login(admin,'teacher');await login(a,'alice');const id=crypto.randomUUID();await admin('/api/admin/notifications',{id,title:'Private',body:'For Alice',scope:'users',targets:['alice']});await a('/api/notifications',{action:'read',id});const bytes=archive(),report=(await admin('/api/admin/ctfd-import',form(bytes))).data.report;await admin('/api/admin/ctfd-import',form(bytes,report));const snapshot=await createSnapshot({db:s.db,config:s.config,challenges:s.challenges});const legacy=structuredClone(snapshot);for(const key of ['notifications','notificationRecipients','notificationReads','ctfdImports'])delete legacy[key];assert.equal(validateSnapshot(legacy).notifications.length,0);const folder=mkdtempSync(resolve(tmpdir(),'ctf-notification-restore-'));try{for(const dir of ['server','lib'])cpSync(dir,resolve(folder,dir),{recursive:true});symlinkSync(resolve('node_modules'),resolve(folder,'node_modules'),'dir');writeFileSync(resolve(folder,'backup.json'),JSON.stringify(snapshot));
  const dbpath=resolve(folder,'quest.sqlite');
  const assetDir=resolve(folder,'data/pack-assets');
  const restore = () => spawnSync(process.execPath,[resolve(folder,'server/restore.mjs'),resolve(folder,'backup.json')],{
    encoding:'utf8',env:{...process.env,DATABASE_PATH:dbpath,ASSET_PATH:assetDir},
  });
  // A JSON snapshot alone cannot reproduce an imported CTFd attachment.
  const incomplete = restore();
  assert.notEqual(incomplete.status,0);
  assert.match(incomplete.stderr,/Extract the complete backup/);
  mkdirSync(assetDir,{recursive:true});
  for (const [key, data] of s.files) writeFileSync(resolve(assetDir,key),data);
  const r = restore();
  assert.equal(r.status,0,r.stderr);
  const restored=new DatabaseSync(dbpath);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,1);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM notification_reads').get().n,1);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM notification_recipients').get().n,1);assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,1);restored.close();}finally{rmSync(folder,{recursive:true,force:true});}}finally{s.sqlite.close();}});

test('CTFd overflow requires explicit skipping and never silently replaces existing challenges',async()=>{const s=setup();try{const admin=s.client();await login(admin,'teacher');const t=defaultTheme(s.config);t.world.maps=[{...t.world.maps[0],id:'town',bounds:{left:0,right:3,top:0,bottom:3},spawn:{x:1,y:2},exit:null,obstacles:[],ground:[[1,2],[2,2]]}];t.world.buildings=[];t.world.transports=[];t.world.portalOverrides=[];t.world.trees=[];parseTheme(t);s.sqlite.prepare("INSERT INTO theme_catalog(id,payload,revision) VALUES('active',?,1)").run(JSON.stringify(t));s.sqlite.prepare("INSERT INTO challenge_catalog(id,payload,revision) VALUES('active','[]',1)").run();const bytes=archive();const preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;assert.equal(report.challenges.length,2);assert.equal(report.excluded.length,1);assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).status,400);assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,0);const imported=await admin('/api/admin/ctfd-import',form(bytes,report,{dropOverflow:true}));assert.equal(imported.status,200,JSON.stringify(imported.data));assert.equal((await admin('/api/admin/challenges')).data.challenges.length,2);}finally{s.sqlite.close();}});

const dependencyRows = (rows) => rows.map(row=>({name:'Prerequisite challenge '+row.id,description:'Private question '+row.id,category:'Progression',value:50,type:'standard',state:'visible',logic:'any',...row}));
const dependencyArchive = (rows,extra={}) => archive({challenges:dependencyRows(rows),flags:rows.map((row,i)=>({id:i+1,challenge_id:row.id,type:'static',content:'flag-'+row.id,data:null})),hints:[],files:[],tags:[],users:[],teams:[],solves:[],...extra});

test('CTFd prerequisites become visible graph connections and enforce every prerequisite regardless of export order',async()=>{
 const s=setup();try{
  const admin=s.client(),student=s.client();await login(admin,'teacher');await login(student,'alice');
  const requirements=JSON.stringify({prerequisites:[101,'104'],anonymize:'preview'});
  const bytes=dependencyArchive([{id:103,requirements:{prerequisites:[102]}},{id:102,requirements},{id:105,requirements:[101,101]},{id:104},{id:101}]);
  const preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;
  assert.equal(report.challenges.length,5);assert.ok(report.challenges.every(c=>c.visibility==='visible'));
  const named=id=>report.challenges.find(c=>c.name==='Prerequisite challenge '+id);
  assert.deepEqual(named(102).dependsOn,[named(101).id,named(104).id]);assert.deepEqual(named(105).dependsOn,[named(101).id]);
  assert.ok(!report.warnings.some(w=>w.includes('Prerequisites/unlock rules are preserved but not enforced')));
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,0);
  assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).status,200);
  const full=(await admin('/api/admin/challenges')).data.challenges;
  const imported=id=>full.find(c=>c.ctfd?.challenge.id===id);
  assert.equal(imported(102).ctfd.challenge.requirements,requirements);
  assert.deepEqual((await admin('/api/admin/challenge-dependencies')).data.challenges.find(c=>c.id===imported(102).id).dependsOn,[imported(101).id,imported(104).id]);
  const game=async()=> (await student('/api/game')).data;
  assert.ok(!(await game()).challenges.some(c=>c.id===imported(102).id));
  assert.equal((await student('/api/game',{id:imported(102).id,answer:'flag-102'})).status,400);
  assert.equal((await student('/api/game',{id:imported(101).id,answer:'flag-101'})).data.correct,true);
  assert.ok((await game()).challenges.some(c=>c.id===imported(105).id));assert.ok(!(await game()).challenges.some(c=>c.id===imported(102).id));
  assert.equal((await student('/api/game',{id:imported(104).id,answer:'flag-104'})).data.correct,true);
  assert.ok((await game()).challenges.some(c=>c.id===imported(102).id));assert.ok(!(await game()).challenges.some(c=>c.id===imported(103).id));
  assert.equal((await student('/api/game',{id:imported(102).id,answer:'flag-102'})).data.correct,true);assert.ok((await game()).challenges.some(c=>c.id===imported(103).id));
  assert.ok(!JSON.stringify(await game()).includes('prerequisites'));
  const snapshot=await createSnapshot({db:s.db,config:s.config,challenges:s.challenges});assert.deepEqual(validateSnapshot(snapshot).challenges.find(c=>c.id===imported(102).id).dependsOn,[imported(101).id,imported(104).id]);
  const folder=mkdtempSync(resolve(tmpdir(),'ctfd-prerequisite-restore-'));try{
   for(const dir of ['server','lib'])cpSync(dir,resolve(folder,dir),{recursive:true});symlinkSync(resolve('node_modules'),resolve(folder,'node_modules'),'dir');writeFileSync(resolve(folder,'backup.json'),JSON.stringify(snapshot));const path=resolve(folder,'quest.sqlite');const result=spawnSync(process.execPath,[resolve(folder,'server/restore.mjs'),resolve(folder,'backup.json')],{encoding:'utf8',env:{...process.env,DATABASE_PATH:path}});assert.equal(result.status,0,result.stderr);
   const restored=new DatabaseSync(path);const restoredChallenges=JSON.parse(restored.prepare('SELECT payload FROM challenge_catalog').get().payload);assert.deepEqual(restoredChallenges.find(c=>c.id===imported(102).id).dependsOn,[imported(101).id,imported(104).id]);restored.close();
  }finally{rmSync(folder,{recursive:true,force:true});}
 }finally{s.sqlite.close();}
});

test('missing CTFd prerequisites and unsupported unlock or hint rules retain source details and stay hidden for review',async()=>{
 const s=setup();try{
  const admin=s.client(),student=s.client();await login(admin,'teacher');await login(student,'alice');
  const bytes=dependencyArchive([{id:101},{id:102,requirements:{prerequisites:[101,999]}},{id:103,requirements:{prerequisites:[101],minimum_score:10}},{id:104,requirements:{prerequisites:[101]}}],{hints:[{id:1,challenge_id:104,content:'Private hint',cost:5,requirements:{prerequisites:[101]}}]});
  const preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;
  assert.ok(report.warnings.some(w=>w.includes('Missing prerequisite challenge IDs: 999')));assert.ok(report.warnings.some(w=>w.includes('Unsupported unlock rules: minimum_score')));assert.ok(report.warnings.some(w=>w.includes('Hint prerequisites')));
  assert.ok(report.challenges.filter(c=>c.name!=='Prerequisite challenge 101').every(c=>c.visibility==='hidden'));
  assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).status,200);
  const full=(await admin('/api/admin/challenges')).data.challenges,root=full.find(c=>c.ctfd?.challenge.id===101),missing=full.find(c=>c.ctfd?.challenge.id===102);
  assert.deepEqual(missing.dependsOn,[root.id]);assert.deepEqual(missing.ctfd.challenge.requirements.prerequisites,[101,999]);
  await student('/api/game',{id:root.id,answer:'flag-101'});assert.equal((await student('/api/game',{id:missing.id,answer:'flag-102'})).status,400);
 }finally{s.sqlite.close();}
});

test('malformed, self-referential and cyclic CTFd prerequisite graphs reject the import without writes',async()=>{
 const s=setup();try{
  const admin=s.client();await login(admin,'teacher');
  const invalid=[
   [{id:101,requirements:{prerequisites:[101]}}],
   [{id:101,requirements:{prerequisites:[102]}},{id:102,requirements:{prerequisites:[103]}},{id:103,requirements:{prerequisites:[101]}}],
   ...['{invalid',true,{prerequisites:'101'},{prerequisites:[0]},{prerequisites:[1.5]},{prerequisites:[true]},{prerequisites:[{}]}].map(requirements=>[{id:101,requirements}]),
  ];
  for(const rows of invalid){const response=await admin('/api/admin/ctfd-import',form(dependencyArchive(rows)));assert.equal(response.status,400,JSON.stringify(response.data));}
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM ctfd_imports').get().n,0);assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM challenge_catalog').get().n,0);assert.equal(s.files.size,0);
 }finally{s.sqlite.close();}
});

function tinyImportMap(s,count){const t=defaultTheme(s.config);t.world.maps=[{...t.world.maps[0],id:'town',bounds:{left:0,right:3,top:0,bottom:3},spawn:{x:1,y:2},exit:null,obstacles:[],ground:count===1?[[1,2]]:[[1,2],[2,2]]}];t.world.buildings=[];t.world.transports=[];t.world.portalOverrides=[];t.world.trees=[];parseTheme(t);s.sqlite.prepare("INSERT INTO theme_catalog(id,payload,revision) VALUES('active',?,1)").run(JSON.stringify(t));s.sqlite.prepare("INSERT INTO challenge_catalog(id,payload,revision) VALUES('active','[]',1)").run();}
test('CTFd overflow places prerequisites first and explicitly skips entire chains when a prerequisite cannot be imported',async()=>{
 for(const count of [1,2]){
  const s=setup();try{
   const admin=s.client();await login(admin,'teacher');tinyImportMap(s,count);
   const rows=count===2?[{id:1,requirements:{prerequisites:[3]}},{id:2,requirements:{prerequisites:[1]}},{id:3}]:[{id:10},{id:1,requirements:{prerequisites:[2]}},{id:3,requirements:{prerequisites:[1]}},{id:2}];
   const bytes=dependencyArchive(rows),preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;
   assert.equal(report.challenges.length,count);assert.equal(report.excluded.length,rows.length-count);assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report))).status,400);
   if(count===1)assert.equal(report.excluded.filter(c=>c.reason.startsWith('Prerequisite not imported')).length,2);
   assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report,{dropOverflow:true}))).status,200);
   const full=(await admin('/api/admin/challenges')).data.challenges;assert.equal(full.length,count);for(const c of full)assert.ok(c.dependsOn.every(parent=>full.some(c=>c.id===parent)));
   if(count===2){assert.ok(full.some(c=>c.ctfd.challenge.id===3));assert.ok(full.find(c=>c.ctfd.challenge.id===1).dependsOn.length===1);}
  }finally{s.sqlite.close();}
 }
});

test('CTFd preview respects the catalog limit and keeps existing dependency connections',async()=>{
 const s=setup();try{
  const admin=s.client();await login(admin,'teacher');const initial=(await admin('/api/admin/challenges')).data;
  const saved=await admin('/api/admin/challenge-dependencies',{revision:initial.revision,themeRevision:initial.themeRevision,dependencies:initial.challenges.map((c,i)=>({id:c.id,dependsOn:i===1?[initial.challenges[0].id]:[]}))});assert.equal(saved.status,200);
  const bytes=dependencyArchive(Array.from({length:MAX_CHALLENGES+1},(_,i)=>({id:1000+i}))),preview=await admin('/api/admin/ctfd-import',form(bytes));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;
  assert.equal(report.challenges.length,MAX_CHALLENGES-initial.challenges.length);assert.ok(report.excluded.every(c=>c.reason.includes(`${MAX_CHALLENGES} challenges`)));
  assert.equal((await admin('/api/admin/ctfd-import',form(bytes,report,{dropOverflow:true}))).status,200);
  const full=(await admin('/api/admin/challenges')).data.challenges;assert.equal(full.length,MAX_CHALLENGES);assert.deepEqual(full.find(c=>c.id===initial.challenges[1].id).dependsOn,[initial.challenges[0].id]);
 }finally{s.sqlite.close();}
});

test('prepared imports retain flags, hints and original file details; omitted attachments require approval and leave challenges hidden',async()=>{
 const s=setup();try{
  const admin=s.client();await login(admin,'teacher');
  const raw=unzipSync(archive());raw['db/files.json']=strToU8(JSON.stringify([{id:1,challenge_id:1,location:'abc/input.txt'},{id:2,challenge_id:1,location:'abc/large.bin'}]));raw['uploads/abc/large.bin']=new Uint8Array(5*1024*1024);raw['uploads/unused.bin']=new Uint8Array(33*1024*1024);
  const packed=prepareCtfdArchive(zipSync(raw));const preview=await admin('/api/admin/ctfd-import',form(packed));assert.equal(preview.status,200,JSON.stringify(preview.data));const report=preview.data.report;
  assert.equal(report.omittedAttachments.length,1);assert.match(report.omittedAttachments[0].reason,/4 MB/);assert.equal(report.challenges.find(c=>c.name==='Static CTFd challenge').visibility,'hidden');
  assert.equal((await admin('/api/admin/ctfd-import',form(packed,report))).status,400);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM ctfd_imports').get().n,0);assert.equal(s.files.size,0);
  const applied=await admin('/api/admin/ctfd-import',form(packed,report,{allowMissingAttachments:true}));assert.equal(applied.status,200,JSON.stringify(applied.data));
  const c=(await admin('/api/admin/challenges')).data.challenges.find(c=>c.object==='Static CTFd challenge');assert.equal(c.visibility,'hidden');assert.equal(c.points,100);assert.equal(c.hints[0].cost,10);assert.equal(c.flagRules.length,2);assert.equal(c.ctfd.files.length,2);assert.equal(c.ctfd.files[1].location,'abc/large.bin');assert.equal(c.downloads.filter(d=>d.url.startsWith('/api/assets/')).length,1);
  assert.equal((await admin('/api/admin/ctfd-import',form(packed,report,{allowMissingAttachments:true}))).data.alreadyImported,true);
 }finally{s.sqlite.close();}
});

test('notification deletion removes delivery/read history, updates receiver summaries, and preserves other announcements',async()=>{
 const s=setup();try{
  const admin=s.client(),alice=s.client(),bob=s.client();await login(admin,'teacher');await login(alice,'alice');await login(bob,'bobby');
  const targeted={id:crypto.randomUUID(),title:'Remove this notice',body:'For Alice',scope:'users',targets:['alice']},kept={id:crypto.randomUUID(),title:'Keep this notice',body:'For everyone',scope:'all',targets:[]};
  await admin('/api/admin/notifications',targeted);await admin('/api/admin/notifications',kept);
  await alice('/api/notifications',{action:'readAll'});
  const before=(await alice('/api/notifications?summary=true')).data;assert.equal(before.unread,0);
  const removed=await admin('/api/admin/notifications',{action:'delete',id:targeted.id});assert.equal(removed.status,200);assert.equal(removed.data.deleted,1);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM notification_reads WHERE notification=?').get(targeted.id).n,0);assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM notification_recipients WHERE notification=?').get(targeted.id).n,0);
  assert.deepEqual((await alice('/api/notifications')).data.notifications.map(n=>n.id),[kept.id]);assert.equal((await bob('/api/notifications')).data.unread,1);
  const after=(await alice('/api/notifications?summary=true')).data;assert.equal(after.unread,0);assert.notEqual(after.historyVersion,before.historyVersion);
  assert.equal((await admin('/api/admin/notifications',{action:'delete',id:targeted.id})).data.deleted,0);
  const snapshot=validateSnapshot(await createSnapshot({db:s.db,config:s.config,challenges:s.challenges}));assert.equal(snapshot.notifications.length,1);
 }finally{s.sqlite.close();}
});

test('clear all notifications spans every admin page and audience while retaining newer announcements and chats',async()=>{
 const s=setup();try{
  const admin=s.client(),alice=s.client();await login(admin,'teacher');await login(alice,'alice');const team=(await alice('/api/teams',{mode:'create',name:'Notification team',password:'team-password'})).data.team;
  await admin('/api/team-social',{id:crypto.randomUUID(),team:team.id,text:'Keep this chat'});
  for(let i=0;i<55;i++)assert.equal((await admin('/api/admin/notifications',{id:crypto.randomUUID(),title:'Old notice '+i,body:'Announcement',scope:i%3===0?'users':i%3===1?'teams':'all',targets:i%3===0?['alice']:i%3===1?[team.id]:[]})).status,200);
  await alice('/api/notifications',{action:'readAll'});
  const first=(await admin('/api/admin/notifications')).data;assert.equal(first.total,55);assert.equal(first.notifications.length,50);
  const next=(await admin('/api/admin/notifications?offset=50')).data;assert.equal(next.total,55);assert.equal(next.notifications.length,5);
  const fresh={id:crypto.randomUUID(),title:'New after preview',body:'Keep this',scope:'users',targets:['alice']};await admin('/api/admin/notifications',fresh);
  s.sqlite.prepare('UPDATE notifications SET created_at=? WHERE id=?').run(first.through+1,fresh.id);await alice('/api/notifications',{action:'read',id:fresh.id});
  const clear=await admin('/api/admin/notifications',{action:'clear-all',through:first.through});assert.equal(clear.status,200);assert.equal(clear.data.deleted,55);
  assert.deepEqual(s.sqlite.prepare('SELECT id FROM notifications').all().map(n=>n.id),[fresh.id]);assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM notification_reads').get().n,1);assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM notification_recipients').get().n,1);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM team_messages').get().n,1);assert.equal((await alice('/api/notifications')).data.notifications[0].id,fresh.id);
  const final=await admin('/api/admin/notifications',{action:'clear-all',through:Date.now()});assert.equal(final.data.deleted,1);assert.equal((await alice('/api/notifications?summary=true')).data.unread,0);assert.deepEqual((await alice('/api/notifications')).data.notifications,[]);
 }finally{s.sqlite.close();}
});

test('notification destructive actions require admin access, same origin, and valid deletion boundaries',async()=>{
 const s=setup();try{
  const admin=s.client(),alice=s.client(),anon=s.client();await login(admin,'teacher');await login(alice,'alice');const id=crypto.randomUUID();await admin('/api/admin/notifications',{id,title:'Protected notice',body:'Announcement',scope:'all',targets:[]});
  for(const body of [{action:'delete',id},{action:'clear-all',through:Date.now()}]){
   assert.equal((await anon('/api/admin/notifications',body)).status,401);assert.equal((await alice('/api/admin/notifications',body)).status,403);assert.equal((await alice('/api/notifications',body)).status,400);
   const response=await admin('/api/admin/notifications',body);assert.equal(response.status,200);
   // Recreate it for the next authorization checks.
   await admin('/api/admin/notifications',{id,title:'Protected notice',body:'Announcement',scope:'all',targets:[]});
  }
  for(const body of [{action:'delete'},{action:'delete',id:''},{action:'clear-all'},{action:'clear-all',through:-1},{action:'clear-all',through:Date.now()+100000}])assert.equal((await admin('/api/admin/notifications',body)).status,400);
  // A separate client keeps its session while overriding only the request origin.
  const loginResponse=await s.client()('/api/auth',{username:'teacher',password:'teacher-password',hero:'web',mode:'login'});const cookie=loginResponse.r.headers.get('set-cookie').split(';')[0];
  const api=createApi({db:s.db,config:s.config,challenges:s.challenges});const denied=await api(new Request('http://quest.test/api/admin/notifications',{method:'POST',headers:{Cookie:cookie,Origin:'https://elsewhere.test','Content-Type':'application/json'},body:JSON.stringify({action:'delete',id})}));assert.equal(denied.status,403);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) n FROM notifications').get().n,1);
 }finally{s.sqlite.close();}
});

test('a failed notification deletion rolls back delivery and read cleanup atomically',async()=>{
 const s=setup();try{
  const admin=s.client(),alice=s.client();await login(admin,'teacher');await login(alice,'alice');const id=crypto.randomUUID();await admin('/api/admin/notifications',{id,title:'Atomic deletion',body:'Announcement',scope:'users',targets:['alice']});await alice('/api/notifications',{action:'read',id});
  s.sqlite.exec("CREATE TRIGGER block_notification_delete BEFORE DELETE ON notifications BEGIN SELECT RAISE(ABORT,'test deletion failure'); END;");
  assert.equal((await admin('/api/admin/notifications',{action:'delete',id})).status,503);
  for(const table of ['notifications','notification_recipients','notification_reads'])assert.equal(s.sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,1);
  assert.equal((await alice('/api/notifications?summary=true')).data.unread,0);
 }finally{s.sqlite.close();}
});
