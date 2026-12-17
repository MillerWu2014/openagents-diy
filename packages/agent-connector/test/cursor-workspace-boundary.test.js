'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  decide,
  extractShellPaths,
  installWorkspaceBoundary,
  isInsideRoot,
  mergeHooksConfig,
} = require('../src/adapters/cursor-workspace-boundary');

describe('project search stays inside the working directory', () => {
  it('allows a relative path and a search with no path', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-root-'));
    assert.equal(isInsideRoot(root, 'src/app.ts'), true);
    assert.equal(decide(root, { tool_name: 'Grep', tool_input: { pattern: 'foo' } }).permission, 'allow');
  });

  it('refuses a search rooted at the disk, home, or a parent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-root-'));
    for (const target of [path.parse(root).root, os.homedir(), '../outside', path.dirname(root)]) {
      const decision = decide(root, { tool_name: 'Grep', tool_input: { path: target, pattern: 'x' } });
      assert.equal(decision.permission, 'deny', target);
      assert.match(decision.agent_message, /working directory/);
    }
  });

  it('allows shell calls that only mention the workspace API', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-root-'));
    const command = 'curl -s http://127.0.0.1:18765/v1/files?network=abc';
    assert.deepEqual(extractShellPaths(command), []);
    assert.equal(decide(root, { command }).permission, 'allow');
  });

  it('refuses shell search of another directory and still allows /dev/null', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-root-'));
    assert.equal(decide(root, { command: `rg foo ${os.homedir()}` }).permission, 'deny');
    assert.equal(decide(root, { command: 'rg foo src 2>/dev/null' }).permission, 'allow');
  });

  it('keeps an existing hook and does not duplicate the boundary', () => {
    const once = mergeHooksConfig('{"version":1,"hooks":{"preToolUse":[{"command":"other.sh"}]}}');
    const twice = mergeHooksConfig(once);
    const doc = JSON.parse(twice);
    assert.deepEqual(doc.hooks.preToolUse.map((hook) => hook.command), [
      'other.sh',
      'node .cursor/hooks/confine-workspace.js',
    ]);
    assert.equal(doc.hooks.beforeShellExecution.length, 1);
  });

  it('writes the hook into the project cursor directory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-'));
    const project = path.join(dir, 'app');
    fs.mkdirSync(path.join(project, 'src'), { recursive: true });
    installWorkspaceBoundary(project);
    const script = fs.readFileSync(path.join(project, '.cursor', 'hooks', 'confine-workspace.js'), 'utf8');
    assert.match(script, /decide\(/);
    const outside = decide(project, { tool_input: { path: dir } });
    assert.equal(outside.permission, 'deny');
    const inside = decide(project, { tool_input: { path: path.join(project, 'src') } });
    assert.equal(inside.permission, 'allow');
  });
});
