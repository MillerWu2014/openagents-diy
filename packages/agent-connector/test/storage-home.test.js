'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),os=require('os');
const {migrateStorage}=require('../src/storage-home.cjs');
function fixture(t){const home=fs.mkdtempSync(path.join(os.tmpdir(),'teams-migration-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return home;}
function write(home,name,value,mode=0o600){const file=path.join(home,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,value,{mode});return file;}
test('migrates configuration, credentials and history without changing original data',t=>{
 const home=fixture(t),old=path.join(home,'.openagents'),next=path.join(home,'.teams');
 write(home,'.openagents/desktop-local/daemon.yaml',`agents:\n  - path: ${old}/agents/demo\n`);
 write(home,'.openagents/desktop-local/env/codex.env',`TOKEN=private-test-value\nSTATE_DIR=${old}\n`);
 write(home,'.openagents/sessions/imports_demo.json',JSON.stringify({thread:{file:path.join(old,'sessions','copy.jsonl')}}));
 const transcript=Buffer.from([0,3,5,255]);write(home,'.openagents/sessions/transcript',transcript);
 write(home,'.openagents/desktop-local/daemon.pid','99999999');
 assert.equal(migrateStorage(home),next);
 assert.match(fs.readFileSync(path.join(next,'desktop-local/daemon.yaml'),'utf8'),new RegExp(next));
 assert.equal(fs.readFileSync(path.join(next,'desktop-local/env/codex.env'),'utf8'),`TOKEN=private-test-value\nSTATE_DIR=${next}\n`);
 assert.deepEqual(fs.readFileSync(path.join(next,'sessions/transcript')),transcript);
 assert.equal(JSON.parse(fs.readFileSync(path.join(next,'sessions/imports_demo.json'),'utf8')).thread.file,path.join(next,'sessions','copy.jsonl'));
 assert.equal(fs.readFileSync(path.join(old,'desktop-local/daemon.yaml'),'utf8'),`agents:\n  - path: ${old}/agents/demo\n`);
 assert.equal(fs.existsSync(path.join(next,'desktop-local/daemon.pid')),false);
 if(process.platform!=='win32'){assert.equal(fs.statSync(path.join(next,'desktop-local/env/codex.env')).mode&0o777,0o600);assert.equal(fs.statSync(next).mode&0o777,0o700);}
});
test('merges missing files while preserving existing .teams data and is idempotent',t=>{
 const home=fixture(t);
 write(home,'.teams/env/codex.env','new-value');write(home,'.openagents/env/codex.env','old-value');
 write(home,'.teams/project.txt','project content');write(home,'.openagents/identity.json','{"id":"preserved"}');
 const root=migrateStorage(home);migrateStorage(home);
 assert.equal(fs.readFileSync(path.join(root,'env/codex.env'),'utf8'),'new-value');
 assert.equal(fs.readFileSync(path.join(root,'project.txt'),'utf8'),'project content');
 assert.equal(fs.readFileSync(path.join(root,'identity.json'),'utf8'),'{"id":"preserved"}');
});
test('relocates absolute runtime symlinks and launcher paths without rewriting binary data', {skip:process.platform==='win32'},t=>{
 const home=fixture(t),old=path.join(home,'.openagents');
 write(home,'.openagents/runtimes/demo/bin/tool',`#!${old}/nodejs/bin/node\n` ,0o755);
 fs.symlinkSync(path.join(old,'runtimes/demo/bin/tool'),path.join(old,'runtimes/demo/link'));
 const root=migrateStorage(home);
 assert.equal(fs.readlinkSync(path.join(root,'runtimes/demo/link')),path.join(root,'runtimes/demo/bin/tool'));
 assert.equal(fs.readFileSync(path.join(root,'runtimes/demo/bin/tool'),'utf8'),`#!${root}/nodejs/bin/node\n`);
});
test('refuses migration while the previous connector is running and permits retry',t=>{
 const home=fixture(t);write(home,'.openagents/desktop-local/daemon.pid',String(process.pid));
 assert.throws(()=>migrateStorage(home),/Close the previous Connector/);
 assert.equal(fs.existsSync(path.join(home,'.teams/.teams-migration-v1.json')),false);
 fs.unlinkSync(path.join(home,'.openagents/desktop-local/daemon.pid'));
 assert.equal(migrateStorage(home),path.join(home,'.teams'));
});
test('recovers a migration lock whose owner exited',t=>{
 const home=fixture(t);write(home,'.teams/.teams-migration.lock/pid','2147483647');
 assert.equal(migrateStorage(home),path.join(home,'.teams'));
});
