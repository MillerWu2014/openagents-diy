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
export type ThinkingActionCategory =
  | "read"
  | "search"
  | "edit"
  | "test"
  | "typecheck"
  | "build"
  | "git"
  | "command"
  | "plan"
  | "tool";

export type ThinkingStep =
  | {
      id: string;
      kind: "thought";
      summary: string;
      full: string;
      status: ExecutionEntry["status"];
    }
  | {
      id: string;
      kind: "action";
      category: ThinkingActionCategory;
      toolName: string;
      targets: string[];
      count: number;
      status: ExecutionEntry["status"];
    }
  | {
      id: string;
      kind: "status";
      summary: string;
      status: ExecutionEntry["status"];
    }
  | {
      id: string;
      kind: "error";
      toolName?: string;
      summary: string;
      status: "error";
    };

const NOISE_STATUS_RE =
  /^(?:thinking|working|processing|still\s+(?:working|processing)|queued|idle|starting|loading)\.{0,3}$/i;

const READ_TOOL_RE =
  /^(?:read_file|view_file|view_file_outline|view_code_item|list_dir|find_by_name|glob|read|cat|ls|workspace_read_file|workspace_get_history|workspace_read_knowledge)$/i;
const SEARCH_TOOL_RE =
  /^(?:grep|grep_search|ripgrep|search_web|web_search|search|find|rg)$/i;
const EDIT_TOOL_RE =
  /^(?:edit_file|write_file|write_to_file|replace_file_content|multi_replace_file_content|apply_patch|edit|write|patch|create_file|delete_file)$/i;
const COMMAND_TOOL_RE =
  /^(?:run_command|bash|shell|execute|terminal|command|run|exec)$/i;
const PLAN_TOOL_RE =
  /^(?:update_steps|workspace_put_todos|todowrite|todo_write|todos|plan)$/i;

function conciseText(raw: string, maxLength = 160): string {
  const lines = (raw || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^(?:[#>\-*+]\s*)+/, "").trim())
    .filter(Boolean);
  if (!lines.length) return "";
  let text = lines[0];
  if (text.length < 24 && !/[。！？.!?]$/.test(text) && lines[1]) {
    text = `${text} ${lines[1]}`;
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trimEnd()}…`;
}

function basename(pathLike: string): string {
  const cleaned = pathLike
    .trim()
    .replace(/^['"`]+|['"`]+$/g, "")
    .replace(/[\\]+/g, "/")
    .replace(/\/+$/, "");
  if (!cleaned) return "";
  return cleaned.split("/").pop() || cleaned;
}

function previewPayload(entry: ExecutionEntry): string {
  const legacy = entry.content.match(/^[\w.:-]{1,80}\s+›\s*([\s\S]*)$/);
  return (legacy ? legacy[1] : entry.content).trim();
}

function parseMaybeJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const pathMatch = trimmed.match(
      /"(?:AbsolutePath|TargetFile|Path|file_path|path|CommandLine|command|Query|query|pattern)"\s*:\s*"([^"]+)"/,
    );
    if (pathMatch) return { _extracted: pathMatch[1] };
  }
  return null;
}

function extractStringField(
  obj: Record<string, unknown> | null | undefined,
  keys: string[],
): string {
  if (!obj) return "";
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function extractToolTarget(
  entry: ExecutionEntry,
  category: ThinkingActionCategory,
): string {
  const argsObj = object(entry.args);
  const rawPreview = previewPayload(entry);
  const parsedPreview = parseMaybeJson(rawPreview);
  const pathKeys = [
    "AbsolutePath",
    "TargetFile",
    "Path",
    "file_path",
    "path",
    "file",
    "_extracted",
  ];
  const queryKeys = ["Query", "query", "pattern", "regex", "_extracted"];
  const cmdKeys = ["toolSummary", "CommandLine", "command", "cmd", "_extracted"];

  if (category === "read" || category === "edit") {
    const raw =
      extractStringField(argsObj, pathKeys) ||
      extractStringField(parsedPreview, pathKeys) ||
      (parsedPreview ? "" : rawPreview.split(/\s+/)[0] || "");
    const base = basename(raw);
    if (base && !base.startsWith("{") && base.length <= 64) return base;
    return "";
  }
  if (category === "search") {
    const raw =
      extractStringField(argsObj, queryKeys) ||
      extractStringField(parsedPreview, queryKeys) ||
      (parsedPreview ? "" : rawPreview);
    return conciseText(raw, 42);
  }
  if (
    category === "command" ||
    category === "test" ||
    category === "typecheck" ||
    category === "build" ||
    category === "git"
  ) {
    const summary =
      extractStringField(argsObj, ["toolSummary"]) ||
      extractStringField(parsedPreview, ["toolSummary"]);
    if (summary) return conciseText(summary, 48);
    if (category !== "command") return "";
    const raw =
      extractStringField(argsObj, cmdKeys) ||
      extractStringField(parsedPreview, cmdKeys) ||
      (parsedPreview ? "" : rawPreview);
    const cleaned = raw
      .replace(/^zsh\s+-lc\s+['"]?/, "")
      .replace(/['"]$/, "")
      .trim();
    return conciseText(cleaned, 48);
  }
  if (category === "plan") return "";
  const fallback =
    extractStringField(argsObj, [...pathKeys, ...queryKeys, ...cmdKeys]) ||
    extractStringField(parsedPreview, [...pathKeys, ...queryKeys, ...cmdKeys]) ||
    (parsedPreview ? "" : rawPreview);
  return conciseText(fallback, 48);
}

function classifyTool(entry: ExecutionEntry): {
  category: ThinkingActionCategory;
  target: string;
} {
  const name = entry.name || "";
  if (PLAN_TOOL_RE.test(name)) return { category: "plan", target: "" };
  if (READ_TOOL_RE.test(name)) {
    return { category: "read", target: extractToolTarget(entry, "read") };
  }
  if (SEARCH_TOOL_RE.test(name)) {
    return { category: "search", target: extractToolTarget(entry, "search") };
  }
  if (EDIT_TOOL_RE.test(name)) {
    return { category: "edit", target: extractToolTarget(entry, "edit") };
  }
  if (COMMAND_TOOL_RE.test(name)) {
    const argsObj = object(entry.args);
    const rawPreview = previewPayload(entry);
    const parsedPreview = parseMaybeJson(rawPreview);
    const cmdText =
      extractStringField(argsObj, ["CommandLine", "command", "cmd"]) ||
      extractStringField(parsedPreview, [
        "CommandLine",
        "command",
        "cmd",
        "_extracted",
      ]) ||
      rawPreview;
    if (
      /\b(?:pytest|vitest|jest|mocha|playwright)\b|\b(?:npm|pnpm|yarn|cargo|go)\b[^;&|\n]*\btest\b|\bnode\s+--test\b/i.test(
        cmdText,
      )
    ) {
      return { category: "test", target: extractToolTarget(entry, "test") };
    }
    if (/\b(?:typecheck|tsc|mypy|pyright)\b/i.test(cmdText)) {
      return {
        category: "typecheck",
        target: extractToolTarget(entry, "typecheck"),
      };
    }
    if (
      /\b(?:desktop:build|tauri\s+build|vite\s+build|cargo\s+build)\b|\b(?:npm|pnpm|yarn)\b[^;&|\n]*\brun\s+build\b/i.test(
        cmdText,
      )
    ) {
      return { category: "build", target: extractToolTarget(entry, "build") };
    }
    if (/\bgit\s+(?:status|diff|log|show|branch)\b/i.test(cmdText)) {
      return { category: "git", target: extractToolTarget(entry, "git") };
    }
    return { category: "command", target: extractToolTarget(entry, "command") };
  }
  return { category: "tool", target: extractToolTarget(entry, "tool") };
}

/**
 * Distills raw trace entries into concise, high-signal thinking points and
 * merged key-action summaries so users follow the agent's reasoning without
 * wading through noisy low-level tool logs.
 */
export function thinkingSteps(entries: ExecutionEntry[]): ThinkingStep[] {
  const steps: ThinkingStep[] = [];
  for (const entry of entries) {
    if (entry.status === "error") {
      steps.push({
        id: entry.id,
        kind: "error",
        toolName: entry.kind === "tool" ? entry.name : undefined,
        summary:
          conciseText(entry.error || entry.content, 160) ||
          entry.name ||
          "Error",
        status: "error",
      });
      continue;
    }

    if (entry.kind === "thinking") {
      const full = entry.content.trim();
      const summary = conciseText(full, 180);
      if (!summary || NOISE_STATUS_RE.test(summary)) continue;
      const previous = steps.at(-1);
      if (previous?.kind === "thought" && previous.full === full) continue;
      steps.push({
        id: entry.id,
        kind: "thought",
        summary,
        full,
        status: entry.status,
      });
      continue;
    }

    if (entry.kind === "tool") {
      const { category, target } = classifyTool(entry);
      const previous = steps.at(-1);
      if (
        previous?.kind === "action" &&
        previous.category === category &&
        (category !== "tool" || previous.toolName === entry.name)
      ) {
        previous.count += 1;
        if (target && !previous.targets.includes(target)) {
          previous.targets.push(target);
        }
        if (entry.status === "running") previous.status = "running";
        continue;
      }
      steps.push({
        id: entry.id,
        kind: "action",
        category,
        toolName: entry.name,
        targets: target ? [target] : [],
        count: 1,
        status: entry.status,
      });
      continue;
    }

    if (entry.name === "todos") {
      const previous = steps.at(-1);
      if (previous?.kind === "action" && previous.category === "plan") {
        previous.count += 1;
        continue;
      }
      steps.push({
        id: entry.id,
        kind: "action",
        category: "plan",
        toolName: "todos",
        targets: [],
        count: 1,
        status: entry.status,
      });
      continue;
    }

    const summary = conciseText(entry.content, 140);
    if (!summary || NOISE_STATUS_RE.test(summary)) continue;
    const previous = steps.at(-1);
    if (previous?.kind === "status" && previous.summary === summary) continue;
    steps.push({
      id: entry.id,
      kind: "status",
      summary,
      status: entry.status,
    });
  }
  return steps;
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
