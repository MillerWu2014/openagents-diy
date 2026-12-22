'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { buildThreadHistory } = require('./thread-history');

// The polling cursor counts delivered events. This checkpoint counts only
// successful native turns, and never stores conversation text or credentials.
function checkpointFile(adapter, channel) {
  const key = createHash('sha256').update(JSON.stringify([
    adapter.endpoint, adapter.workspaceId, adapter.agentName, channel,
  ])).digest('hex');
  return path.join(adapter._historyDirectory || adapter._sessionsFile + '.history', key + '.json');
}

// File-backed CLIs can silently create a fresh transcript under the same name.
function transcriptId(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.isFile() && stat.size) return JSON.stringify([file, stat.dev, stat.ino, stat.birthtimeMs]);
  } catch {}
  return null;
}

function nativeSession(adapter, channel) {
  if (adapter._historySessionId) return adapter._historySessionId(channel);
  const value = (adapter._channelThreads || adapter._channelSessions || adapter._channelConversations)?.[channel];
  return typeof value === 'string' ? value : value?.sessionId;
}

class SessionHistory {
  constructor(adapter, channel, current, messages, full, includedIds) {
    this.includedIds = includedIds;
    this.file = checkpointFile(adapter, channel);
    this.channel = channel;
    this.current = current;
    this.messages = messages;
    this.full = full;
    this.agent = adapter.agentName;
    this.completed = false;
    this.previous = [];
  }

  // Called at the actual resume decision, including retries. The original
  // prompt always carries the full bounded window for a fresh CLI attempt.
  prompt(content, sessionId) {
    this.previous = [];
    if (!sessionId || !this.full) return content;
    let saved;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
    catch { return content; }
    if (saved?.sessionId !== sessionId || !Array.isArray(saved.triggers)) return content;
    const boundary = saved.triggers.at(-1);
    const index = this.messages.findIndex(m => m.sessionId === this.channel && m.messageId === boundary);
    // A deleted or aged-out boundary cannot safely delimit a delta.
    if (index < 0 || !boundary) return content;
    this.previous = saved.triggers;
    const unseen = this.messages.slice(index + 1).filter(m => !(
      m.senderType === 'agent' && m.senderName === this.agent &&
      m.metadata?.status_kind === 'completed' && this.previous.includes(m.metadata.in_reply_to)
    ));
    const delta = buildThreadHistory(unseen, this.channel, this.current);
    // Keep owner instructions, attachments and the current request intact.
    const block = this.full.trimEnd();
    const start = content.indexOf(block);
    if (start < 0) return content;
    const end = start + block.length;
    return content.slice(0, start) + delta + content.slice(end + (content[end] === '\n' ? 1 : 0));
  }

  save(sessionId) {
    if (!this.completed || !sessionId) return;
    // A reply can be published after another trigger (including outbox retries).
    const triggers = [...this.previous, this.current.messageId].slice(-100);
    const tmp = this.file + '.' + randomUUID();
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify({ sessionId, triggers }), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch {}
      throw err;
    }
  }
}

module.exports = { SessionHistory, nativeSession, transcriptId };
