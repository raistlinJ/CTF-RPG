import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {stringify} from 'yaml';
import {zipSync,unzipSync,strFromU8} from 'fflate';
import {createApi} from '../server/api.mjs';
import {initializeSchema,createSQLiteAdapter} from '../server/sqlite.mjs';
import {parseGame,parseChallenges} from '../lib/config-schema.mjs';
import {exportFullBackup} from '../server/backup.mjs';
import {CHALLENGE_FILE_LIMIT} from '../lib/pack-limits.mjs';

const definition={id:'files-puzzle',map:'town',object:'Analyze the capture',region:'Lab',location:{x:14,y:20},text:'Find the answer.',flags:['answer'],points:50};
function setup({storage=true}={}){
 const sqlite=new DatabaseSync(':memory:');initializeSchema(sqlite);
 const config=parseGame('characters:\n - id: web\n   name: Explorer\naccounts:\n allowRegistration: true\n users:\n  - username: teacher\n    password: teacher-password\n    role: admin');
 const db=createSQLiteAdapter(sqlite),files=new Map(),store={get:async key=>files.get(key),put:async(key,bytes)=>files.set(key,bytes)};
 const api=createApi({db,config,challenges:parseChallenges(stringify({challenges:[definition]})),assetStore:storage?store:undefined,exportBackup:exportFullBackup});
 function client(){let cookie='';return async(path,body,headers={})=>{
  const binary=body instanceof Uint8Array||body instanceof ReadableStream||body instanceof FormData;
  const response=await api(new Request('https://quest.test'+path,{method:body!==undefined?'POST':'GET',headers:{Cookie:cookie,Origin:'https://quest.test',...body!==undefined&&!binary?{'Content-Type':'application/json'}:{},...headers},body:binary?body:body!==undefined?JSON.stringify(body):undefined,...body instanceof ReadableStream?{duplex:'half'}:{}}));
  if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  const bytes=new Uint8Array(await response.arrayBuffer());return{status:response.status,headers:response.headers,bytes,data:response.headers.get('content-type')?.includes('json')?JSON.parse(strFromU8(bytes)):null};
 };}
 async function login(username){const call=client();assert.equal((await call('/api/auth',{mode:username==='teacher'?'login':'register',username,password:username==='teacher'?'teacher-password':'student-password',hero:'web'})).status,200);return call;}
 return {sqlite,files,store,client,login,config};
}
const upload=(name)=>'/api/admin/challenge-files?'+new URLSearchParams({name});

test('challenge uploads require admin access and same origin, support arbitrary analysis files, and force binary downloads',async()=>{
 const s=setup();try{
  const bytes=new TextEncoder().encode('<script>sample for analysis</script>'),anon=s.client(),student=await s.login('alice'),admin=await s.login('teacher');
  assert.equal((await anon(upload('sample.html'),bytes)).status,401);assert.equal((await student(upload('sample.html'),bytes)).status,403);
  assert.equal((await admin(upload('sample.html'),bytes,{Origin:'https://elsewhere.test'})).status,403);assert.equal(s.files.size,0);
  assert.equal((await admin(upload('sample.html'))).status,405);
  const result=await admin(upload('SQL diagnostics.sql'),bytes);assert.equal(result.status,200);assert.equal(result.data.name,'SQL diagnostics.sql');assert.equal(result.data.filename,'SQL_diagnostics.sql');assert.match(result.data.url,/^\/api\/assets\/[a-f0-9]{64}\.bin$/);
  const duplicate=await admin(upload('capture.pcapng'),bytes);assert.equal(duplicate.data.url,result.data.url);assert.equal(duplicate.data.filename,'capture.pcapng');assert.equal(s.files.size,1);
  const downloaded=await anon(result.data.url);assert.equal(downloaded.status,200);assert.deepEqual(downloaded.bytes,bytes);assert.equal(downloaded.headers.get('content-type'),'application/octet-stream');assert.equal(downloaded.headers.get('content-disposition'),'attachment');assert.equal(downloaded.headers.get('x-content-type-options'),'nosniff');
  const paths=await admin(upload('C:\\fakepath\\Lab capture.pcap'),new Uint8Array([1,2,3]));assert.equal(paths.data.name,'Lab capture.pcap');assert.equal(paths.data.filename,'Lab_capture.pcap');
 }finally{s.sqlite.close();}
});

test('uploads enforce stream and declared size limits, reject empty files and invalid names, and report storage failures',async()=>{
 const s=setup();try{
  const admin=await s.login('teacher'),bytes=new Uint8Array([1,2,3]);
  for(const name of ['', '..', '\n', 'x'.repeat(1025)])assert.equal((await admin(upload(name),bytes)).status,400);
  assert.equal((await admin(upload('empty.txt'),new Uint8Array())).status,400);
  assert.equal((await admin(upload('big.bin'),bytes,{'Content-Length':String(CHALLENGE_FILE_LIMIT+1)})).status,413);
  let cancelled=false;
  const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(CHALLENGE_FILE_LIMIT));controller.enqueue(new Uint8Array([1]));},cancel(){cancelled=true;}});
  assert.equal((await admin(upload('stream.pcap'),stream)).status,413);assert.equal(cancelled,true);assert.equal(s.files.size,0);
  assert.equal((await admin(upload('boundary.pcap'),new Uint8Array(CHALLENGE_FILE_LIMIT))).status,200);
  s.store.put=async()=>{throw Error('private-storage-detail');};const failed=await admin(upload('failure.txt'),bytes);assert.equal(failed.status,503);assert.ok(!JSON.stringify(failed.data).includes('private-storage-detail'));
 }finally{s.sqlite.close();}
 const unavailable=setup({storage:false});try{const admin=await unavailable.login('teacher');assert.equal((await admin(upload('notes.txt'),new Uint8Array([1]))).status,503);}finally{unavailable.sqlite.close();}
});

test('uploaded attachments save to challenges, reach students, and survive content-pack and full backup restore',async()=>{
 const s=setup();let folder;try{
  const admin=await s.login('teacher'),student=await s.login('alice'),bytes=new Uint8Array([0xd4,0xc3,0xb2,0xa1,1,2,3,4]);
  const uploaded=(await admin(upload('Network capture.pcap'),bytes)).data;
  const attachment={name:uploaded.name,url:uploaded.url,filename:uploaded.filename};
  const save=await admin('/api/admin/challenges',{revision:0,editingId:definition.id,challenge:{...definition,downloads:[attachment]}});assert.equal(save.status,200,JSON.stringify(save.data));
  assert.deepEqual((await student('/api/game')).data.challenges[0].downloads,[attachment]);
  const pack=await admin('/api/admin/packs?kind=content');assert.equal(pack.status,200);assert.deepEqual(unzipSync(pack.bytes)['assets'+attachment.url],bytes);
  const form=new FormData();form.set('file',new Blob([pack.bytes]),'content.zip');form.set('themeRevision','0');form.set('contentRevision','1');assert.equal((await admin('/api/admin/packs?kind=content',form)).status,200);
  const oldBytes = new Uint8Array([1, 9, 9, 9]);
  const old = (await admin(upload('retired.txt'), oldBytes)).data;
  s.store.keys = () => [...s.files.keys(), '../private', '.env', 'unrelated.tmp'];
  const backup=await admin('/api/admin/backup?includeStored=true');assert.equal(backup.status,200);const entries=unzipSync(backup.bytes),snapshot=JSON.parse(strFromU8(entries['backup.json']));
  assert.deepEqual(snapshot.challenges[0].downloads,[attachment]);assert.deepEqual(entries['data/pack-assets/'+attachment.url.slice(12)],bytes);
  assert.deepEqual(snapshot.storedAssets, [...s.files.keys()].sort());
  assert.deepEqual(entries['data/pack-assets/' + old.url.slice(12)], oldBytes);
  folder=mkdtempSync(resolve(tmpdir(),'quest-challenge-file-'));
  for(const [name,content] of Object.entries(entries)){const path=resolve(folder,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);}
  symlinkSync(resolve('node_modules'),resolve(folder,'node_modules'),'dir');const dbpath=resolve(folder,'data/quest.sqlite');
  const assetPath = resolve(folder, 'separate-store');
  const restore = (...args) => spawnSync(process.execPath,
    [resolve(folder,'server/restore.mjs'), resolve(folder,'backup.json'), ...args],
    {encoding:'utf8', env:{...process.env, DATABASE_PATH:dbpath, ASSET_PATH:assetPath}});
  const result = restore();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(new Uint8Array(readFileSync(resolve(assetPath, old.url.slice(12)))), oldBytes);
  const active = resolve(assetPath, attachment.url.slice(12));
  assert.deepEqual(new Uint8Array(readFileSync(active)), bytes);
  writeFileSync(active, 'corrupt');
  const failed = restore('--replace');
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /checksum mismatch/);
  const restored=new DatabaseSync(dbpath);try{const challenge=JSON.parse(restored.prepare("SELECT payload FROM challenge_catalog WHERE id='active'").get().payload)[0];assert.deepEqual(challenge.downloads,[attachment]);}finally{restored.close();}
  assert.deepEqual(new Uint8Array(readFileSync(resolve(folder,'data/pack-assets',attachment.url.slice(12)))),bytes);
 }finally{s.sqlite.close();if(folder)rmSync(folder,{recursive:true,force:true});}
});

test('unassigned theme uploads and Markdown-only challenge links travel to empty storage', async t => {
  const source = setup(), target = setup();
  t.after(() => { source.sqlite.close(); target.sqlite.close(); });
  const admin = await source.login('teacher'), other = await target.login('teacher');
  const image = new Uint8Array(readFileSync('public/sprites/thunder.png'));
  const midi = new Uint8Array(readFileSync('public/audio/north-pole.mid'));
  const sound = new Uint8Array(readFileSync('public/themes/halloween/audio/sounds/spawn.wav'));
  const notes = new TextEncoder().encode('A hint attachment');
  async function addMedia(endpoint, revision, name, bytes, fields = {}) {
    const form = new FormData();
    form.set('revision', String(revision));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.append('files', new File([bytes], name));
    const result = await admin('/api/admin/theme-' + endpoint, form);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const images = await addMedia('media', 0, 'map.png', image);
  const music = await addMedia('audio', images.revision, 'night.mid', midi, {playlist:'[]', loop:'true', volume:'0.2'});
  const sounds = await addMedia('sounds', music.revision, 'bell.wav', sound);
  const picture = images.media[0].src, track = music.audio.playlist[0].midi;
  const clip = sounds.sounds.clips.find(c => c.name === 'bell.wav').src;
  const attachment = (await admin(upload('notes.txt'), notes)).data.url;
  const ignored = '/api/assets/' + '0'.repeat(64) + '.png';
  const text = `![Map](${picture}?v=1 "Map") and [music](${track}).\n\n\`![example](${ignored})\` [external](https://example.org${ignored})`;
  const hint = `[Read this][notes]\n\n[notes]: <${attachment}#part>\n[unused]: ${ignored}`;
  const save = await admin('/api/admin/challenges', {
    revision: 0, editingId: definition.id, challenge: {...definition, text, hints:[{id:'notes', text:hint}]},
  });
  assert.equal(save.status, 200, JSON.stringify(save.data));

  const theme = await admin('/api/admin/packs?kind=theme'), content = await admin('/api/admin/packs?kind=content');
  assert.equal(theme.status, 200, JSON.stringify(theme.data));
  assert.equal(content.status, 200, JSON.stringify(content.data));
  const world = unzipSync(theme.bytes), questions = unzipSync(content.bytes);
  assert.deepEqual(world['assets' + picture], image);
  assert.deepEqual(world['assets' + track], midi);
  assert.deepEqual(world['assets' + clip], sound);
  assert.ok(!world['assets' + attachment]);
  assert.deepEqual(questions['assets' + picture], image);
  assert.deepEqual(questions['assets' + track], midi);
  assert.deepEqual(questions['assets' + attachment], notes);
  assert.ok(!questions['assets' + clip]);

  const retired = (await admin(upload('retired.txt'), new Uint8Array([0,1]))).data;
  source.store.keys = () => source.files.keys();
  const backup = await admin('/api/admin/backup');
  assert.equal(backup.status, 200, JSON.stringify(backup.data));
  const files = unzipSync(backup.bytes);
  assert.ok(!files['data/pack-assets/' + retired.url.slice(12)]);
  for (const [key, bytes] of source.files)
    if (key !== retired.url.slice(12)) assert.deepEqual(files['data/pack-assets/' + key], bytes);

  async function install(kind, bytes, contentRevision) {
    const form = new FormData();
    form.set('file', new File([bytes], kind + '.zip'));
    form.set('themeRevision', '0');
    form.set('contentRevision', String(contentRevision));
    const result = await other('/api/admin/packs?kind=' + kind, form);
    assert.equal(result.status, 200, JSON.stringify(result.data));
  }
  await install('content', content.bytes, 0);
  const restored = (await other('/api/admin/challenges')).data.challenges[0];
  assert.equal(restored.text, text);
  assert.equal(restored.hints[0].text, hint);
  assert.deepEqual((await other(picture)).bytes, image);
  assert.deepEqual((await other(track)).bytes, midi);
  assert.deepEqual((await other(attachment)).bytes, notes);
  assert.equal((await other(clip)).status, 404);
  await install('theme', theme.bytes, 1);
  assert.deepEqual((await other(clip)).bytes, sound);
  const imported = (await other('/api/admin/packs')).data.theme;
  assert.equal(imported.media[0].src, picture);
  assert.equal(imported.audio.playlist[0].midi, track);
  assert.equal(imported.sounds.clips.find(c => c.name === 'bell.wav').src, clip);
});

test('missing, oversized or altered Markdown files cannot silently break a content pack', async t => {
  const s = setup();
  t.after(() => s.sqlite.close());
  const admin = await s.login('teacher');
  const file = (await admin(upload('clue.txt'), new Uint8Array([1,2,3]))).data;
  const challenge = {...definition, text: `[Clue](${file.url})`};
  const save = await admin('/api/admin/challenges', {revision:0, editingId:definition.id, challenge});
  assert.equal(save.status, 200);
  const endpoint = '/api/admin/packs?kind=content';
  const entries = unzipSync((await admin(endpoint)).bytes);
  entries['assets' + file.url] = new Uint8Array([4,5,6]);
  const form = new FormData();
  form.set('file', new File([zipSync(entries)], 'changed.zip'));
  form.set('themeRevision', '0');
  form.set('contentRevision', '1');
  const rejected = await admin(endpoint, form);
  assert.equal(rejected.status, 400);
  assert.match(rejected.data.error, /Markdown upload URL/);
  assert.equal((await admin('/api/admin/challenges')).data.revision, 1);

  s.files.set(file.url.slice(12), new Uint8Array(CHALLENGE_FILE_LIMIT + 1));
  assert.match((await admin(endpoint)).data.error, /4 MB/);
  s.files.clear();
  assert.match((await admin(endpoint)).data.error, /Missing local asset/);
});

test('one game ZIP restores both catalogs, local Markdown files and media ownership without a source server', async t => {
  const source = setup(), target = setup();
  t.after(() => { source.sqlite.close(); target.sqlite.close(); });
  const admin = await source.login('teacher'), other = await target.login('teacher');
  const endpoint = '/api/admin/packs?kind=game';
  assert.equal((await source.client()(endpoint)).status, 401);
  const media = new FormData();
  media.set('revision', '0');
  media.set('files', new File([readFileSync('public/sprites/thunder.png')], 'hero.png'));
  const image = (await admin('/api/admin/theme-media', media)).data.media[0];
  const bytes = new Uint8Array([8,6,7,5,3,0,9]);
  const file = (await admin(upload('puzzle.bin'), bytes)).data;
  const worksheet = '/downloads/packing-list.txt';
  const challenge = {
    ...definition, object: 'Portable puzzle',
    text: `![Portrait](${image.src}) [Worksheet](${worksheet}?test=1#page) \`[literal](${worksheet})\``,
    downloads: [{name:file.name,url:file.url,filename:file.filename}],
    hints: [{id:'guide',text:`[Guide][ref]\n\n[ref]: <${worksheet}> "Worksheet"`}],
    solveVideo: 'https://example.org/video.mp4',
  };
  const saved = await admin('/api/admin/challenges', {revision:0, editingId:definition.id, challenge});
  assert.equal(saved.status, 200);
  const archive = await admin(endpoint);
  assert.equal(archive.status, 200, JSON.stringify(archive.data));
  const entries = unzipSync(archive.bytes);
  const manifest = JSON.parse(strFromU8(entries['game.json']));
  assert.deepEqual(Object.keys(manifest).sort(), ['challenges','files','format','theme','version']);
  assert.ok(entries['assets/sprites/administrator-overseer-v1.webp']);
  assert.ok(entries['assets/sprites/boss-frost.png']);
  assert.deepEqual(entries['assets' + file.url], bytes);
  assert.equal(Object.keys(entries).length, Object.keys(manifest.files).length + 1);
  source.files.clear();

  const install = data => {
    const form = new FormData();
    form.set('file', new File([data], 'copy.zip'));
    form.set('themeRevision','0');
    form.set('contentRevision','0');
    return other(endpoint, form);
  };
  const incomplete = {...entries};
  delete incomplete['assets' + worksheet];
  assert.equal((await install(zipSync(incomplete))).status, 400);
  const changed = {...entries, ['assets' + file.url]:new Uint8Array([8,9])};
  const corrupt = await install(zipSync(changed));
  assert.equal(corrupt.status, 400);
  assert.match(corrupt.data.error, /checksum/);
  assert.equal((await other('/api/admin/packs')).data.themeRevision, 0);
  assert.equal((await other('/api/admin/packs')).data.contentRevision, 0);

  const installed = await install(archive.bytes);
  assert.equal(installed.status, 200, JSON.stringify(installed.data));
  assert.deepEqual(installed.data.placement, {kept:1,moved:[],excluded:[]});
  const {challenges:[copy], theme} = (await other('/api/admin/challenges')).data;
  assert.deepEqual(theme.media[0], image);
  assert.deepEqual((await other(image.src)).bytes, entries['assets' + image.src]);
  assert.deepEqual((await other(copy.downloads[0].url)).bytes, bytes);
  const link = copy.text.match(/\[Worksheet\]\(([^?]+)/)[1];
  assert.match(link, /^\/api\/assets\//);
  assert.equal(copy.text, challenge.text.replace(worksheet, link));
  assert.equal(copy.hints[0].text, challenge.hints[0].text.replace(worksheet, link));
  assert.equal(copy.solveVideo, challenge.solveVideo);
  assert.deepEqual((await other(link)).bytes, entries['assets' + worksheet]);
  assert.equal((await install(archive.bytes)).status, 400, 'stale copy rejected');
});

test('web restore validates the full backup, scopes replacements, and retains the destination admin login', async t => {
  const source = setup(), target = setup();
  t.after(() => { source.sqlite.close(); target.sqlite.close(); });
  const admin = await source.login('teacher'), other = await target.login('teacher');
  await source.login('alice');
  target.config.admin.protectedUsername = 'teacher';
  const local = await target.login('bob');
  source.sqlite.exec("INSERT INTO solved(user,challenge,points) SELECT id,'files-puzzle',50 FROM students WHERE username='alice'");
  const bytes = new Uint8Array([1,2,3,4]);
  const file = (await admin(upload('lab.bin'), bytes)).data;
  const retired = (await admin(upload('retired.bin'), new Uint8Array([5,6]))).data;
  source.store.keys = () => source.files.keys();
  const saved = await admin('/api/admin/challenges', {
    revision:0, editingId:definition.id, challenge:{...definition,downloads:[{url:file.url,filename:file.filename,name:file.name}]},
  });
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  const archive = await admin('/api/admin/backup?includeStored=true');
  assert.equal(archive.status,200,JSON.stringify(archive.data));
  const entries = unzipSync(archive.bytes, {filter:e => /^(backup.json|public\/|data\/pack-assets\/)/.test(e.name)});
  const snapshot = JSON.parse(strFromU8(entries['backup.json']));
  snapshot.accounts.find(a => a.username === 'teacher').hash = '0'.repeat(64);
  entries['backup.json'] = new TextEncoder().encode(JSON.stringify(snapshot));
  const endpoint = '/api/admin/backup';
  const send = (caller, data, selection, theme = 0, content = 0, confirm = 'RESTORE') => {
    const form = new FormData();
    form.set('file',new File([data],'backup.zip'));
    form.set('selection',selection);
    form.set('themeRevision',String(theme));
    form.set('contentRevision',String(content));
    form.set('confirm',confirm);
    return caller(endpoint,form);
  };
  const zip = zipSync(entries,{level:0});
  assert.equal((await send(local,zip,'full')).status,403);
  target.sqlite.exec("UPDATE students SET role='admin',managed=1 WHERE username='bob'");
  assert.equal((await local('/api/admin/packs')).data.canRestore,false);
  assert.match((await send(local,zip,'full')).data.error,/protected administrator/);
  assert.equal((await send(other,zip,'full',0,0,'')).status,400);
  const broken = {...entries};
  delete broken['data/pack-assets/' + retired.url.slice(12)];
  assert.match((await send(other,zipSync(broken,{level:0}),'full')).data.error,/missing/);
  broken['data/pack-assets/' + file.url.slice(12)] = new Uint8Array([7]);
  assert.match((await send(other,zipSync(broken,{level:0}),'full')).data.error,/checksum/);
  assert.equal((await local('/api/game')).status,200);
  const content = await send(other,archive.bytes,'content');
  assert.equal(content.status,200,JSON.stringify(content.data));
  assert.equal(content.data.themeRevision,0);
  assert.equal(content.data.contentRevision,1);
  assert.deepEqual(target.files.get(file.url.slice(12)),bytes);
  assert.equal(target.files.has(retired.url.slice(12)),false);
  assert.equal((await local('/api/game')).status,200);
  const world = await send(other,zip,'theme',0,1);
  assert.equal(world.status,200,JSON.stringify(world.data));
  assert.equal(world.data.contentRevision,1);
  assert.equal(world.data.themeRevision,1);
  assert.equal((await send(other,zip,'full')).status,400,'stale revisions');
  assert.equal((await local('/api/game')).status,200);
  target.sqlite.exec(`CREATE TRIGGER simulate_restore_failure BEFORE INSERT ON theme_catalog
    BEGIN SELECT RAISE(ABORT, 'Simulated write failure'); END`);
  assert.equal((await send(other,zip,'full',1,1)).status,400);
  target.sqlite.exec("DROP TRIGGER simulate_restore_failure");
  assert.equal((await local('/api/game')).status,200,'current session survived rollback');
  const unchanged = (await other('/api/admin/packs')).data;
  assert.equal(unchanged.themeRevision,1);
  assert.equal(unchanged.contentRevision,1);
  assert.equal(target.sqlite.prepare('SELECT COUNT(*) AS n FROM solved').get().n,0);
  const restored = await send(other,zip,'full',1,1);
  assert.equal(restored.status,200,JSON.stringify(restored.data));
  assert.equal(restored.data.restored,true);
  assert.equal((await other('/api/admin/packs')).status,401);
  assert.equal((await local('/api/game')).status,401);
  assert.equal(target.sqlite.prepare("SELECT COUNT(*) AS n FROM students WHERE username='bob'").get().n,0);
  assert.equal(target.sqlite.prepare("SELECT points FROM solved JOIN students ON students.id=solved.user WHERE username='alice'").get().points,50);
  assert.ok(target.files.has(retired.url.slice(12)));
  const signedIn = await target.login('teacher');
  const state = (await signedIn('/api/admin/packs')).data;
  assert.equal(state.themeRevision,2);
  assert.equal(state.contentRevision,2);
});
