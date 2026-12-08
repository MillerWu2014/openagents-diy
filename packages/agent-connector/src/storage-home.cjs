'use strict';
// The legacy tree is read only during this one-time migration. New work uses .teams.
const fs = require('fs');
const os = require('os');
const path = require('path');
const SKIP = /^(?:daemon\.(?:pid|cmd|status\.json)|local-workspace\.sqlite(?:-wal|-shm)?|.*\.lock|\.teams-migration.*)$/;
function migrateStorage(home = os.homedir()) {
  const source = path.join(home, '.openagents');
  const target = path.join(home, '.teams');
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(target).isDirectory()) throw new Error('AgentTeams storage must be a directory');
  if (process.platform !== 'win32') fs.chmodSync(target, 0o700);
  const marker = path.join(target, '.teams-migration-v1.json');
  if (fs.existsSync(marker)) return target;
  const lock = path.join(target, '.teams-migration.lock');
  const deadline = Date.now() + 60000;
  while (true) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); fs.writeFileSync(path.join(lock,'pid'),String(process.pid)); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (fs.existsSync(marker)) return target;
      try {
        const pid = Number(fs.readFileSync(path.join(lock,'pid'),'utf8'));
        try { process.kill(pid,0); } catch(error) { if(error.code === 'ESRCH') { fs.unlinkSync(path.join(lock,'pid')); fs.rmdirSync(lock); continue; } }
      } catch {
        try { if (Date.now()-fs.statSync(lock).mtimeMs > 60000 && fs.readdirSync(lock).length === 0) { fs.rmdirSync(lock); continue; } } catch {}
      }
      if (Date.now() > deadline) throw new Error('Storage migration is busy. Close the old app and retry.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const replaceRoot = (value, from, to) => value.replace(new RegExp(escape(from) + '(?=$|[\\/\\\\\\s"\'])', 'g'), () => to);
  const relocated = value => replaceRoot(replaceRoot(value, source, target), source.replaceAll('\\','\\\\'),target.replaceAll('\\','\\\\'));

  function copy(from, to) {
    if (SKIP.test(path.basename(from))) return;
    const info = fs.lstatSync(from);
    if (fs.existsSync(to) || (() => {try { fs.lstatSync(to); return true; } catch { return false; }})()) {
      if (!info.isDirectory() || !fs.lstatSync(to).isDirectory()) return;
      for (const name of fs.readdirSync(from)) copy(path.join(from,name),path.join(to,name));
      return;
    }
    if (info.isSymbolicLink()) {
      const link = fs.readlinkSync(from);
      const moved = link === source ? target : relocated(link);
      let kind;
      if (process.platform === 'win32') { try { kind = fs.statSync(from).isDirectory() ? 'junction' : 'file'; } catch { kind = 'file'; } }
      fs.symlinkSync(moved, to, kind);
    } else if (info.isDirectory()) {
      fs.mkdirSync(to, { mode: info.mode & 0o777 });
      for (const name of fs.readdirSync(from)) copy(path.join(from,name),path.join(to,name));
    } else if (info.isFile()) {
      const temp = to + `.teams-migration-${process.pid}`;
      try {
        // Relocate owned configuration and runtime launchers, never rewrite transcripts/binaries.
        const bin = from.split(path.sep).some(part => part === 'bin' || part === 'Scripts');
        const config = /(?:daemon\.yaml|\.env|pyvenv\.cfg|\.pth|\.sh|\.cmd|\.ps1|\.toml|(?:config|settings|mcp|node|import-copies|imports_[^/\\]+)\.json)$/.test(from);
        if (info.size < 2 * 1024 * 1024 && (bin || config)) {
          const data = fs.readFileSync(from);
          if (!data.includes(0)) fs.writeFileSync(temp, relocated(data.toString('utf8')), { mode: info.mode & 0o777 });
          else fs.copyFileSync(from, temp);
        } else fs.copyFileSync(from, temp);
        fs.chmodSync(temp, info.mode & 0o777);
        // Hard-link publishes atomically and cannot overwrite a concurrently created file.
        try { fs.linkSync(temp, to); } catch(error) { if(error.code !== 'EEXIST') throw error; }
      } finally { try { fs.unlinkSync(temp); } catch {} }
    }
  }
  try {
    for (const file of ['daemon.pid','desktop-local/daemon.pid']) {
      let pid;
      try { pid=Number(fs.readFileSync(path.join(source,file),'utf8').trim()); } catch {}
      if(pid>0) {
        let running=false;
        try { process.kill(pid,0); running=true; } catch(error) { if(error.code !== 'ESRCH')running=true; }
        if(running)throw new Error('Close the previous Connector before migrating storage.');
      }
    }
    if (fs.existsSync(source)) {
      if (!fs.lstatSync(source).isDirectory()) throw new Error('Legacy storage must be a directory');
      for (const name of fs.readdirSync(source)) copy(path.join(source,name),path.join(target,name));
    }
    fs.writeFileSync(marker, JSON.stringify({ version: 1, completedAt: new Date().toISOString() }), { flag:'wx',mode:0o600 });
    return target;
  } finally { fs.unlinkSync(path.join(lock,'pid')); fs.rmdirSync(lock); }
}
module.exports = { migrateStorage };
if (require.main === module) {
  try { migrateStorage(); } catch(error) { process.stderr.write(`AgentTeams storage migration failed: ${error.code || error.message}\n`); process.exitCode=1; }
}
