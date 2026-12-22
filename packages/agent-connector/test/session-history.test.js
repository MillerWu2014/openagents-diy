'use strict';

const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const BaseAdapter = require('../src/adapters/base');
const Codex = require('../src/adapters/codex');
const Claude = require('../src/adapters/claude');

function message(id, content = id, extra = {}) {
  return { messageId: id, sessionId: 'general', senderName: 'Maya', senderType: 'human', content, ...extra };
}

function reply(id, trigger, name = 'bot') {
  return message(id, id, { senderType: 'agent', senderName: name,
    metadata: { in_reply_to: trigger, status_kind: 'completed' } });
}

function fixture(t, Type = Codex) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'native-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const history = [message('old-context')];
  const prompts = [];
  const errors = [];
  const make = () => {
    const a = new BaseAdapter({ workspaceId: 'workspace', agentName: 'bot', channelName: 'general', token: 'fake' });
    Object.setPrototypeOf(a, Type.prototype);
    return Object.assign(a, {
      client: { getRecentMessages: async () => history.slice() },
      _channelThreads: Type === Codex ? {} : undefined, _channelSessions: {},
      _sessionsFile: path.join(dir, 'sessions.json'), _codexBin: 'codex', _useCliMode: true,
      workingDir: dir, agentEnv: {}, _log() {}, _schedulePresenceHeartbeat() {},
      async _prefetchPinnedContext() {}, async _autoTitleChannel() {}, _adoptImportedThread() {},
      _buildSystemContext: () => 'system', async sendResponse() {}, async sendStatus() {},
      async sendError(ch, error) { errors.push(error); },
      async _spawnCodex(args, env, channel, prompt) {
        prompts.push(prompt);
        this._channelThreads[channel] ||= 'thread-one';
        return { responseText: 'done', exitCode: 0 };
      },
    });
  };
  async function run(a, id, extra) {
    const trigger = message(id, id, extra);
    await a._channelWorker(trigger.sessionId, { ...trigger });
    history.push(trigger);
  }
  return { make, history, prompts, errors, run };
}

it('Codex resumes across restarts, preserving concurrent messages and excluding only known replies', async t => {
  const { make, history, prompts, errors, run } = fixture(t);
  const first = make();
  await run(first, 'initial');
  assert.match(prompts[0], /old-context/);
  history.push(message('concurrent'), reply('own-answer', 'initial'), reply('peer', 'initial', 'other'),
    reply('different-run', 'unrelated'), message('human', 'same name', { senderName: 'bot' }));
  const next = make();
  next._channelThreads.general = 'thread-one';
  await run(next, 'follow-up');
  assert.doesNotMatch(prompts[1], /old-context|initial|own-answer/);
  assert.match(prompts[1], /concurrent[\s\S]*peer[\s\S]*different-run[\s\S]*same name[\s\S]*follow-up/);
  history.push(reply('late', 'initial'), reply('answer', 'follow-up'));
  await run(next, 'again');
  assert.doesNotMatch(prompts[2], /RECENT THREAD|late|answer/);
  assert.match(prompts[2], /again$/);
  assert.deepEqual(errors, []);
});

it('Codex stale retry uses full history and keeps the current request and instructions once', async t => {
  const { make, history, prompts, run } = fixture(t);
  const a = make();
  await run(a, 'first');
  history.push(reply('prior-answer', 'first'), message('new-detail'));
  a._spawnCodex = async (args, env, channel, prompt) => {
    prompts.push(prompt);
    if (args.includes('resume')) return { exitCode: 1, stderr: 'no rollout found for thread id' };
    a._channelThreads.general = 'new-thread';
    return { exitCode: 0, responseText: 'ok' };
  };
  a.client.getSharedContext = async () => ({ apply: true, shared_instructions: 'Only staging' });
  await run(a, 'retry-me', { senderEmail: 'owner@example.com' });
  assert.equal(prompts.length, 3);
  assert.doesNotMatch(prompts[1], /old-context|prior-answer/);
  assert.match(prompts[2], /old-context[\s\S]*prior-answer/);
  for (const prompt of prompts.slice(1)) {
    for (const item of ['Only staging', 'new-detail', 'retry-me']) assert.equal(prompt.split(item).length, 2);
  }
});

for (const reason of ['failure', 'stop', 'history unavailable', 'delivery failure']) {
  it('does not advance after ' + reason, async t => {
    const { make, history, prompts, run } = fixture(t);
    const a = make();
    await run(a, 'initial');
    history.push(message('keep-me'));
    const spawn = a._spawnCodex;
    const client = a.client;
    const send = a.sendResponse;
    if (reason === 'failure') a._spawnCodex = async () => ({ turnFailed: true, exitCode: 1, responseText: 'partial' });
    if (reason === 'stop') a._spawnCodex = async () => { a._stopGeneration++; return { exitCode: 0, responseText: 'late' }; };
    if (reason === 'history unavailable') a.client = { async getRecentMessages() { throw Error('offline'); } };
    if (reason === 'delivery failure') a.sendResponse = async () => { throw Error('disk'); };
    await run(a, 'unsynced');
    Object.assign(a, { _spawnCodex: spawn, client, sendResponse: send });
    await run(a, 'final');
    assert.match(prompts.at(-1), /keep-me[\s\S]*unsynced/);
    assert.doesNotMatch(prompts.at(-1), /old-context/);
  });
}

it('rebuilds when the native id changes, the cursor disappears or the checkpoint is corrupt', async t => {
  const { make, history, prompts, run } = fixture(t);
  const a = make();
  await run(a, 'initial');
  a._channelThreads.general = 'other';
  await run(a, 'second');
  history.pop();
  await run(a, 'third');
  const store = a._sessionsFile + '.history';
  const file = path.join(store, fs.readdirSync(store)[0]);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /old-context/);
  fs.writeFileSync(file, '{');
  await run(a, 'fourth');
  assert.equal(prompts.length, 4);
  for (const prompt of prompts) assert.match(prompt, /old-context/);
});

it('Claude live process gets a delta and its context-limit retry gets the full window', async t => {
  const { make, history, prompts, run, errors } = fixture(t, Claude);
  const a = make();
  const proc = () => ({ alive: true, spawnMode: 'execute', msgChannel: 'general', lastErrorText: '' });
  a._titledSessions.add('general');
  a._channelSessions.general = 'live';
  Object.assign(a, {
    _persistentProcs: { general: proc() }, _resetIdleTimer() {}, _saveSessions() {},
    async _fetchGlossary() { return { error: true }; }, async _queueTodoNudge() {},
    async _killPersistentProc() { delete this._persistentProcs.general; },
    async getBrowserEnabled() { return false; }, _buildClaudeCmd() { return { cmd: ['claude'] }; },
    _spawnPersistentProc: proc, async _buildChannelRecap() { return null; },
    async _sendToPersistentProc(pp, content) {
      prompts.push(content);
      pp.lastResponseText = [prompts.length === 2 ? 'Prompt is too long' : 'ok'];
      pp.everPostedAnything = true;
      return { resultEvent: {} };
    },
  });
  await run(a, 'first');
  history.push(reply('own-answer', 'first'), message('peer-update'));
  await run(a, 'second');
  assert.deepEqual(errors, []);
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /old-context/);
  assert.doesNotMatch(prompts[1], /old-context|own-answer/);
  assert.match(prompts[1], /peer-update/);
  assert.match(prompts[2], /old-context[\s\S]*own-answer[\s\S]*peer-update/);
});

it('Aider only uses a delta while restoring the same transcript file', async t => {
  const { make, history, prompts, errors, run } = fixture(t, require('../src/adapters/aider'));
  const a = make();
  delete a._sessionsFile;
  Object.assign(a, {
    _aiderBin: 'aider', _sessionsDir: a.workingDir, _historyDirectory: path.join(a.workingDir, 'history'),
    _resolveConfig: () => ({}), _ensureLocalGitExclude() {},
    async _spawnAider(cmd, channel) {
      prompts.push(fs.readFileSync(cmd[cmd.indexOf('--message-file') + 1], 'utf8'));
      fs.appendFileSync(this._chatHistoryFile(channel), 'turn\n');
      return { text: 'done' };
    },
  });
  await run(a, 'first');
  history.push(reply('mine', 'first'));
  await run(a, 'next');
  fs.renameSync(a._chatHistoryFile('general'), path.join(a.workingDir, 'old.md'));
  await run(a, 'last');
  assert.deepEqual(errors, []);
  assert.match(prompts[0], /old-context/);
  assert.equal(prompts[1], 'next');
  assert.match(prompts[2], /old-context[\s\S]*mine/);
});

it('isolates agents, channels and workspaces even for identical session and message ids', async t => {
  const { make, prompts, run } = fixture(t);
  await run(make(), 'initial');
  for (const change of [{ agentName: 'peer' }, { workspaceId: 'other' }, { endpoint: 'other' }]) {
    const a = Object.assign(make(), change);
    a._channelThreads.general = 'thread-one';
    await run(a, 'more');
    assert.match(prompts.at(-1), /old-context/);
  }
  const a = make();
  a._channelThreads.second = 'thread-one';
  a.client.getRecentMessages = async () => ['old-context', 'initial'].map(id => message(id, id, { sessionId: 'second' }));
  await run(a, 'other-channel', { sessionId: 'second' });
  assert.match(prompts.at(-1), /old-context/);
});

it('direct API fallback does not consume or advance a native cursor', async t => {
  const { make, run, prompts } = fixture(t);
  const a = make();
  await run(a, 'initial');
  a._useCliMode = false;
  a._directMode = true;
  a._handleViaDirectApi = async content => prompts.push(content);
  await run(a, 'api-only');
  a._useCliMode = true;
  await run(a, 'resumed');
  assert.match(prompts[1], /old-context/);
  assert.match(prompts[2], /api-only/);
  assert.doesNotMatch(prompts[2], /old-context/);
});

it('empty first window establishes a cursor and a guest cannot replace it', async t => {
  const { make, history, run, prompts } = fixture(t);
  history.length = 0;
  const a = make();
  await run(a, 'initial');
  history.push(reply('mine', 'initial'));
  await run(a, 'guest', { metadata: { guest: true } });
  await run(a, 'owner');
  assert.match(prompts.at(-1), /guest/);
  assert.doesNotMatch(prompts.at(-1), /initial|mine/);
});

it('OpenCode retries an explicitly missing native session once with full context', async t => {
  const { make, prompts, run, errors } = fixture(t, require('../src/adapters/opencode'));
  const a = make();
  Object.assign(a, {
    _freshChannels: new Set(), _preflight: () => ({ ok: true }), _opencodeBinary: 'opencode',
    _resolveCwd: () => a.workingDir, _ensureCustomProviderConfig() {}, _resolveModel: () => 'test/model',
    _composePrompt: content => content, _serverEnabled: () => true, _turnContextFile: () => null,
    _spawnEnv: () => ({}), _buildRunArgs: () => [],
    async _runViaServer({ sessionId, fullPrompt }) {
      prompts.push(fullPrompt);
      if (sessionId) throw Object.assign(Error('unknown session'), { missingNativeSession: true });
      a._channelSessions.general = 'native-' + prompts.length;
      return 'done';
    },
  });
  await run(a, 'initial');
  await run(a, 'next');
  assert.deepEqual(errors, []);
  assert.equal(prompts.length, 3);
  assert.equal(prompts[1], 'next');
  assert.match(prompts[2], /old-context[\s\S]*initial/);
});
