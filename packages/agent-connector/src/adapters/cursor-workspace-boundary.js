'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOOK_COMMAND = 'node .cursor/hooks/confine-workspace.js';
const PATH_KEYS = ['path', 'file_path', 'filePath', 'target_directory', 'target_directories', 'directory'];
const SINK = new Set(['/dev/null', '/dev/stderr', '/dev/stdout', '/dev/stdin']);

function boundaryPrompt(root) {
  return (
    `File search, read, and shell stay inside the project working directory ${root}. ` +
    'Do not pass a parent directory, the home directory, another disk, or an absolute path outside it ' +
    'to Grep, Glob, Read, or shell. Omit the path so the tool uses this directory.'
  );
}

function nearestExisting(abs) {
  let cur = path.resolve(abs);
  const tail = [];
  while (cur !== path.dirname(cur)) {
    try {
      return path.join(fs.realpathSync(cur), ...tail.reverse());
    } catch {
      tail.push(path.basename(cur));
      cur = path.dirname(cur);
    }
  }
  return path.resolve(abs);
}

function expandUser(input) {
  const raw = String(input);
  if (raw === '~') return os.homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(os.homedir(), raw.slice(2));
  return raw;
}

function resolveAgainst(root, input) {
  const raw = expandUser(input);
  const abs = path.isAbsolute(raw) ? raw : path.resolve(root, raw);
  return nearestExisting(abs);
}

function isInsideRoot(root, candidate) {
  if (candidate == null || candidate === '') return true;
  const base = nearestExisting(path.resolve(root));
  const target = resolveAgainst(base, candidate);
  const rel = path.relative(base, target);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

function isPathish(token) {
  if (!token || token.startsWith('-')) return false;
  const value = token.replace(/^[0-9]*>+&?/, '').replace(/^</, '');
  if (!value || SINK.has(value)) return false;
  if (value.startsWith('/') || value.startsWith('~/') || value === '~') return true;
  if (/^[A-Za-z]:([\\/]|$)/.test(value)) return true;
  if (value === '..' || value.startsWith('../') || value.startsWith('..\\')) return true;
  if (value.includes('/../') || value.includes('\\..\\') || value.endsWith('/..') || value.endsWith('\\..')) return true;
  return false;
}

function extractShellPaths(command) {
  const stripped = String(command).replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"]+/gi, ' ');
  const tokens = [];
  const re = /'([^']*)'|"([^"]*)"|(\S+)/g;
  let match;
  while ((match = re.exec(stripped))) tokens.push(match[1] ?? match[2] ?? match[3]);
  const paths = [];
  for (const token of tokens) {
    const eq = token.indexOf('=');
    const value = eq === -1 ? token : token.slice(eq + 1);
    const cleaned = value.replace(/^[0-9]*>+&?/, '').replace(/^</, '');
    if (isPathish(cleaned)) paths.push(cleaned);
  }
  return paths;
}

function collectPaths(value, into) {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) {
    for (const item of value) collectPaths(item, into);
  }
}

function pathsIn(input) {
  const bag = input && (input.tool_input || input.toolInput || input) || {};
  const paths = [];
  for (const key of PATH_KEYS) {
    collectPaths(bag[key], paths);
    if (bag !== input) collectPaths(input[key], paths);
  }
  const command = typeof bag.command === 'string'
    ? bag.command
    : (typeof input.command === 'string' ? input.command : '');
  if (command) paths.push(...extractShellPaths(command));
  return paths;
}

function decide(root, input) {
  const outside = pathsIn(input || {}).filter((candidate) => !isInsideRoot(root, candidate));
  if (!outside.length) return { permission: 'allow' };
  const shown = outside[0];
  const message = `Stay inside the project working directory (${root}). Refusing ${shown}. Search again with no path, or with a path inside that directory.`;
  return { permission: 'deny', agent_message: message, user_message: message };
}

function hookSource(root) {
  const mod = JSON.stringify(path.join(__dirname, 'cursor-workspace-boundary.js'));
  const rootJson = JSON.stringify(path.resolve(root));
  return `#!/usr/bin/env node
'use strict';
const { decide } = require(${mod});
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  let input = {};
  try { input = raw.trim() ? JSON.parse(raw) : {}; } catch { input = {}; }
  process.stdout.write(JSON.stringify(decide(${rootJson}, input)));
});
`;
}

function mergeHooksConfig(existing) {
  let doc = { version: 1, hooks: {} };
  if (existing && String(existing).trim()) doc = JSON.parse(existing);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('hooks.json must be an object');
  }
  doc.version = doc.version || 1;
  doc.hooks = doc.hooks && typeof doc.hooks === 'object' ? doc.hooks : {};
  for (const event of ['preToolUse', 'beforeShellExecution', 'beforeReadFile']) {
    const list = Array.isArray(doc.hooks[event]) ? doc.hooks[event] : [];
    const kept = list.filter((hook) => !String(hook && hook.command || '').includes('confine-workspace.js'));
    kept.push({ command: HOOK_COMMAND });
    doc.hooks[event] = kept;
  }
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function installWorkspaceBoundary(workingDir) {
  const root = path.resolve(workingDir);
  const hookDir = path.join(root, '.cursor', 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const script = path.join(hookDir, 'confine-workspace.js');
  fs.writeFileSync(script, hookSource(root), 'utf8');
  try { fs.chmodSync(script, 0o755); } catch {}
  const configPath = path.join(root, '.cursor', 'hooks.json');
  let existing = '';
  try { existing = fs.readFileSync(configPath, 'utf8'); } catch {}
  fs.writeFileSync(configPath, mergeHooksConfig(existing), 'utf8');
  return configPath;
}

module.exports = {
  HOOK_COMMAND,
  boundaryPrompt,
  decide,
  extractShellPaths,
  hookSource,
  installWorkspaceBoundary,
  isInsideRoot,
  mergeHooksConfig,
};
