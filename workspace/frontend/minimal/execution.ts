import type { WorkspaceMessage } from "../lib/types";
export type ExecutionEntry = {
  id: string;
  name: string;
  content: string;
  kind: "thinking" | "tool" | "status";
  status: "running" | "success" | "error" | "recorded";
  args?: unknown;
  result?: unknown;
  error?: string;
  duration?: number;
  startedAt?: number;
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function executionEntries(traces: WorkspaceMessage[]): ExecutionEntry[] {
  const entries = new Map<string, ExecutionEntry>();
  for (const trace of traces) {
    const meta = trace.metadata || {};
    const tool = object(meta.tool_call);
    const named = tool.name ?? meta.tool_name;
    const legacy =
      trace.messageType === "status"
        ? trace.content.match(/^([\w.:-]{1,80})\s+›\s*([\s\S]*)$/)
        : null;
    const name = typeof named === "string" ? named : legacy?.[1];
    const callId = tool.id ?? meta.tool_call_id;
    const id =
      typeof callId === "string"
        ? `${trace.senderName}:${callId}`
        : trace.messageId;
    const previous = entries.get(id);
    const raw =
      tool.status ??
      meta.tool_status ??
      meta.status_kind ??
      (name || previous?.kind === "tool" ? meta.status : undefined);
    const errorValue = tool.error ?? meta.error;
    const error =
      typeof errorValue === "string" ? errorValue : object(errorValue).message;
    const status: ExecutionEntry["status"] =
      typeof error === "string" || ["error", "failed"].includes(String(raw))
        ? "error"
        : ["success", "completed"].includes(String(raw))
          ? "success"
          : ["running", "started"].includes(String(raw))
            ? "running"
            : "recorded";
    const duration = tool.duration_ms ?? meta.duration_ms;
    const started = Date.parse(trace.createdAt || "");
    entries.set(id, {
      ...previous,
      id,
      name: name || previous?.name || trace.messageType,
      content: trace.content,
      kind:
        name || previous?.kind === "tool"
          ? "tool"
          : trace.messageType === "thinking"
            ? "thinking"
            : "status",
      status,
      args: tool.arguments ?? tool.args ?? meta.arguments ?? previous?.args,
      result: Object.hasOwn(tool, "result")
        ? tool.result
        : Object.hasOwn(meta, "tool_result")
          ? meta.tool_result
          : previous?.result,
      error: typeof error === "string" ? error : undefined,
      duration:
        typeof duration === "number" &&
        Number.isFinite(duration) &&
        duration >= 0
          ? duration
          : previous?.duration,
      startedAt:
        previous?.startedAt ?? (Number.isFinite(started) ? started : undefined),
    });
  }
  return [...entries.values()];
}
function cancelledWaits(messages: WorkspaceMessage[]) {
  const cancelled = new Set<string>();
  for (const message of messages) {
    const id = message.metadata?.cancelled_message_id;
    const agent = message.metadata?.cancelled_agent;
    if (typeof id === "string" && typeof agent === "string")
      cancelled.add(`${id}\0${agent}`);
  }
  return cancelled;
}

/** Only explicit agent targets create a wait indicator; no invented routing.
 * `agents`, when given, is this project's roster: a target that is not on it
 * can never report status, so it does not get a pill. */
export function waitingRequests(
  messages: WorkspaceMessage[],
  agents?: { agentName: string }[],
) {
  const waiting = new Map<
    string,
    { agent: string; message: WorkspaceMessage }
  >();
  const cancelled = cancelledWaits(messages);
  const recalled = new Set(
    messages.flatMap((message) =>
      typeof message.metadata?.recalled_message_id === "string"
        ? [message.metadata.recalled_message_id]
        : [],
    ),
  );
  for (const message of messages) {
    const assignment = object(message.metadata?.routing_assignment);
    if (
      typeof assignment.agent === "string" &&
      typeof assignment.message_id === "string"
    ) {
      if (
        !recalled.has(assignment.message_id) &&
        !cancelled.has(`${assignment.message_id}\0${assignment.agent}`)
      )
        waiting.set(assignment.agent, { agent: assignment.agent, message });
      continue;
    }
    if (message.senderType === "human") {
      if (
        message.metadata?.recalled ||
        message.metadata?.recalled_message_id ||
        recalled.has(message.messageId)
      )
        continue;
      const choice = object(message.metadata?.routing_choice);
      const targets = (
        Array.isArray(message.targetAgents) && message.targetAgents.length
          ? message.targetAgents
          : Array.isArray(message.mentions)
            ? message.mentions
            : []
      ).filter((agent): agent is string => typeof agent === "string");
      for (const agent of choice.status === "assigned" &&
      typeof choice.agent === "string"
        ? [...targets, choice.agent]
        : targets) {
        if (agent && !agent.startsWith("__") && !cancelled.has(`${message.messageId}\0${agent}`))
          waiting.set(agent, { agent, message });
      }
    } else {
      const pending = waiting.get(message.senderName);
      if (!pending) continue;
      const replyTo = message.metadata?.in_reply_to;
      if (typeof replyTo === "string" && replyTo !== pending.message.messageId)
        continue;
      waiting.delete(message.senderName);
    }
  }
  const rows = [...waiting.values()];
  if (!agents) return rows;
  const names = new Set(agents.map((agent) => agent.agentName));
  return rows.filter((row) => names.has(row.agent));
}
export function originalRequest(
  messages: WorkspaceMessage[],
  response: WorkspaceMessage,
  email: string,
): WorkspaceMessage | undefined {
  const index = messages.findIndex(
    (row) => row.messageId === response.messageId,
  );
  const linked = response.metadata?.in_reply_to;
  const original =
    typeof linked === "string"
      ? messages.find((row) => row.messageId === linked)
      : messages
          .slice(0, index)
          .reverse()
          .find((row) => row.senderType === "human");
  const targets = original
    ? (original.targetAgents || original.mentions || []).filter(
        (agent) => !agent.startsWith("__"),
      )
    : [];
  const choice = object(original?.metadata?.routing_choice);
  if (choice.status === "assigned" && typeof choice.agent === "string")
    targets.push(choice.agent);
  const unique = [...new Set(targets)];
  return unique.length === 1 &&
    unique[0] === response.senderName &&
    original &&
    original.senderType === "human" &&
    original.senderAddress?.toLowerCase() === `human:${email.toLowerCase()}` &&
    !original.metadata?.recalled &&
    (typeof linked === "string" ||
      (original.targetAgents || original.mentions || []).includes(
        response.senderName,
      ))
    ? original
    : undefined;
}
