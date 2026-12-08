export type MentionAgent = { agentName: string; displayName?: string | null };
export type MentionHandle = { handle: string; agentName: string };
export type MentionSpan = { text: string; agentName?: string };

export function mentionHandles(agents: MentionAgent[]): MentionHandle[] {
  const rows: MentionHandle[] = [];
  const seen = new Set<string>();
  for (const agent of agents) {
    for (const raw of [agent.agentName, agent.displayName]) {
      const handle = raw?.trim();
      if (!handle || seen.has(handle)) continue;
      seen.add(handle);
      rows.push({ handle, agentName: agent.agentName });
    }
  }
  return rows.sort(
    (a, b) =>
      b.handle.length - a.handle.length || a.handle.localeCompare(b.handle),
  );
}

function pattern(handles: MentionHandle[]) {
  const body = handles
    .map((row) => row.handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  return new RegExp(
    `(?<![A-Za-z0-9_@.+-])@(${body})(?![A-Za-z0-9_@+-]|\\.[A-Za-z0-9_])`,
    "g",
  );
}

export function mentionSpans(
  text: string,
  agents: MentionAgent[],
): MentionSpan[] {
  const handles = mentionHandles(agents);
  if (!text || !handles.length) return [{ text }];
  const byHandle = new Map(handles.map((row) => [row.handle, row.agentName]));
  const parts: MentionSpan[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern(handles))) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ text: text.slice(cursor, index) });
    parts.push({
      text: match[0],
      agentName: byHandle.get(match[1]),
    });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts.length ? parts : [{ text }];
}

/** Rewrite display-name tags to agent names and list who was addressed, in order. */
export function canonicalizeMentions(text: string, agents: MentionAgent[]) {
  const names: string[] = [];
  const seen = new Set<string>();
  const next = mentionSpans(text, agents)
    .map((part) => {
      if (!part.agentName) return part.text;
      if (!seen.has(part.agentName)) {
        seen.add(part.agentName);
        names.push(part.agentName);
      }
      return `@${part.agentName}`;
    })
    .join("");
  return { text: next, names };
}

/** The @token being typed at the caret, if any. */
export function mentionQuery(text: string, cursor: number) {
  const before = text.slice(0, Math.max(0, cursor));
  const match = /(?:^|[^A-Za-z0-9_@.+-])@([A-Za-z0-9_-]*)$/.exec(before);
  if (!match) return null;
  const query = match[1];
  return { start: before.length - query.length - 1, query };
}
