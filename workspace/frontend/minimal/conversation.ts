import type { WorkspaceMessage } from "../lib/types";

const TRACE_TYPES = new Set(["status", "thinking", "loading", "todos", "tool_call", "tool_result"]);

export type TranscriptItem =
  | { kind: "message"; message: WorkspaceMessage; traces: WorkspaceMessage[] }
  | {
      kind: "working";
      id: string;
      senderName: string;
      traces: WorkspaceMessage[];
    };

function isTrace(message: WorkspaceMessage) {
  return (
    message.senderType !== "human" &&
    TRACE_TYPES.has(message.messageType) &&
    !message.metadata?.routing_assignment
  );
}

function repeatsReply(trace: WorkspaceMessage, reply: WorkspaceMessage) {
  // A tool's result remains an execution record even when quoted in the reply.
  if (trace.messageType === "tool_call" || trace.messageType === "tool_result" || trace.metadata?.tool_call || trace.metadata?.tool_name) return false;
  const left = trace.content.replace(/\s+/g, " ").trim();
  const right = reply.content.replace(/\s+/g, " ").trim();
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length < 24 || right.length < 24) return false;
  return left.startsWith(right) || right.startsWith(left);
}

// Traces precede the chat reply they belong to. Keep a single in-progress row
// where they start, then fold them under that agent's next chat message.
export function groupTranscript(messages: WorkspaceMessage[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const pending = new Map<string, WorkspaceMessage[]>();
  for (const message of messages) {
    if (typeof message.metadata?.cancelled_agent === "string") continue;
    if (isTrace(message)) {
      const existing = pending.get(message.senderName);
      if (existing) existing.push(message);
      else {
        const traces = [message];
        pending.set(message.senderName, traces);
        items.push({
          kind: "working",
          id: message.messageId,
          senderName: message.senderName,
          traces,
        });
      }
      continue;
    }
    const traces =
      message.senderType !== "human" &&
      (message.messageType || "chat") === "chat" &&
      !message.metadata?.routing_assignment
        ? pending.get(message.senderName)
        : undefined;
    if (traces) {
      pending.delete(message.senderName);
      const index = items.findIndex(
        (item) =>
          item.kind === "working" && item.senderName === message.senderName,
      );
      if (index >= 0) items.splice(index, 1);
      items.push({
        kind: "message",
        message,
        traces: traces.filter((trace) => !repeatsReply(trace, message)),
      });
      continue;
    }
    items.push({ kind: "message", message, traces: [] });
  }
  return items;
}

export function turnMarkers(items: TranscriptItem[]) {
  return items.flatMap((item) => {
    if (item.kind !== "message") return [];
    const message = item.message;
    if (message.metadata?.routing_assignment || message.metadata?.recalled) return [];
    if ((message.messageType || "chat") !== "chat") return [];
    const text = message.content.replace(/\s+/g, " ").trim();
    if (!text) return [];
    return [{
      id: message.messageId,
      senderName: message.senderName,
      senderType: message.senderType,
      text,
    }];
  });
}

export function thoughtSeconds(
  traces: WorkspaceMessage[],
  until?: string | null,
) {
  const start = Date.parse(traces[0]?.createdAt || "");
  const end = Date.parse(until || traces.at(-1)?.createdAt || "");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return null;
  return Math.max(1, Math.round((end - start) / 1000));
}

export function sessionMarkdown(
  title: string,
  messages: WorkspaceMessage[],
): string {
  const lines = messages.flatMap((message) => {
    if ((message.messageType || "chat") !== "chat") return [];
    if (message.metadata?.recalled) return [];
    const body = message.content.trim();
    if (!body) return [];
    return [`**${message.senderName || "Me"}**`, "", body, ""];
  });
  return `# ${title}\n\n${lines.join("\n")}`.trimEnd() + "\n";
}

export function mergeTranscript(
  current: WorkspaceMessage[],
  incoming: WorkspaceMessage[],
): WorkspaceMessage[] {
  const rows = new Map(current.map((message) => [message.messageId, message]));
  for (const message of incoming) rows.set(message.messageId, message);
  return [...rows.values()].sort(
    (a, b) =>
      (a.createdAt || "").localeCompare(b.createdAt || "") ||
      a.messageId.localeCompare(b.messageId),
  );
}
export function isOwnMessage(message: WorkspaceMessage, senderEmail: string) {
  return (
    message.senderType === "human" &&
    message.senderAddress?.toLowerCase() ===
      `human:${senderEmail.toLowerCase()}`
  );
}

export function canAssignMessage(
  message: WorkspaceMessage,
  senderEmail: string,
) {
  const choice = message.metadata?.routing_choice as
    { status?: string } | undefined;
  return (
    message.senderType === "human" &&
    message.senderAddress?.toLowerCase() ===
      `human:${senderEmail.toLowerCase()}` &&
    message.messageType === "chat" &&
    !message.metadata?.recalled &&
    !message.metadata?.routing_assignment &&
    !message.metadata?.approval_id &&
    !message.metadata?.approval &&
    choice?.status !== "assigned" &&
    message.targetAgents?.length === 1 &&
    message.targetAgents[0] === "__no_response__"
  );
}
