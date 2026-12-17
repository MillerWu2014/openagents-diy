import { expect, it } from "vitest";
import {
  groupTranscript,
  isOwnMessage,
  mergeTranscript,
  sessionMarkdown,
  thoughtSeconds,
  turnMarkers,
} from "./conversation";
import type { WorkspaceMessage } from "../lib/types";
const message = (messageId: string, createdAt: string, content: string) =>
  ({ messageId, createdAt, content }) as WorkspaceMessage;
it("keeps loaded history when live messages arrive, without duplicates", () => {
  const older = message("old", "2026-12-01", "history");
  const current = message("current", "2026-12-07", "partial");
  const updated = message("current", "2026-12-07", "complete");
  expect(mergeTranscript([older, current], [updated])).toEqual([
    older,
    updated,
  ]);
});
it("copies a conversation as markdown and skips traces", () => {
  const chat = (
    messageId: string,
    senderName: string,
    content: string,
  ): WorkspaceMessage => ({
    messageId,
    sessionId: "thread",
    senderType: "human",
    senderName,
    content,
    mentions: [],
    targetAgents: null,
    messageType: "chat",
    metadata: {},
    createdAt: "2026-12-16T00:00:00.000Z",
  });
  const text = sessionMarkdown("Daily review", [
    chat("1", "Me", "Check the build"),
    { ...chat("2", "codex", "Build passed"), messageType: "status" },
    chat("3", "codex", "Build passed"),
  ]);
  expect(text).toBe(
    "# Daily review\n\n**Me**\n\nCheck the build\n\n**codex**\n\nBuild passed\n",
  );
});
it("sorts an older history page before the current conversation", () => {
  const recent = message("recent", "2026-12-07", "recent");
  const older = message("older", "2026-12-01", "older");
  expect(mergeTranscript([recent], [older])).toEqual([older, recent]);
});

import { canAssignMessage } from "./conversation";
const unassigned = (): WorkspaceMessage => ({
  messageId: "m1",
  sessionId: "thread",
  senderType: "human",
  senderName: "Me",
  senderAddress: "human:local@localhost",
  content: "Please review",
  mentions: [],
  targetAgents: ["__no_response__"],
  messageType: "chat",
  metadata: {},
  createdAt: null,
});
it("recognizes only the signed-in sender as the local person", () => {
  const row = unassigned();
  expect(isOwnMessage(row, "local@localhost")).toBe(true);
  expect(isOwnMessage(row, "someone@localhost")).toBe(false);
  expect(isOwnMessage({ ...row, senderType: "agent" }, "local@localhost")).toBe(
    false,
  );
});

it("offers assignment for the sender's unanswered message, including dismissed routing", () => {
  const row = unassigned();
  expect(canAssignMessage(row, "local@localhost")).toBe(true);
  row.metadata = { routing_choice: { status: "dismissed" } };
  expect(canAssignMessage(row, "local@localhost")).toBe(true);
});
it("does not offer assignment for another sender, agent, recalled, approved or already assigned messages", () => {
  expect(canAssignMessage(unassigned(), "someone@localhost")).toBe(false);
  for (const patch of [
    { senderType: "agent" },
    { targetAgents: ["codex"] },
    { metadata: { recalled: true } },
    { metadata: { approval_id: "approval" } },
    { metadata: { routing_assignment: { agent: "codex" } } },
    { metadata: { routing_choice: { status: "assigned" } } },
  ])
    expect(
      canAssignMessage({ ...unassigned(), ...patch }, "local@localhost"),
    ).toBe(false);
});

const row = (
  messageId: string,
  senderName: string,
  messageType: string,
  content = "",
  createdAt: string | null = null,
): WorkspaceMessage =>
  ({
    messageId,
    sessionId: "thread",
    senderType: senderName === "me" ? "human" : "agent",
    senderName,
    content,
    mentions: [],
    targetAgents: null,
    messageType,
    metadata: {},
    createdAt,
  }) as WorkspaceMessage;

it("folds an agent's traces under its reply, not between other messages", () => {
  const human = row("h", "me", "chat", "explain");
  const status = row("s", "cursor", "status", "running", "2026-12-08T03:15:00Z");
  const thought = row("t", "cursor", "thinking", "recall the definition", "2026-12-08T03:15:30Z");
  const other = row("c", "codex", "chat", "unrelated");
  const reply = row("r", "cursor", "chat", "KL divergence", "2026-12-08T03:16:00Z");
  expect(groupTranscript([human, status, thought, other, reply])).toEqual([
    { kind: "message", message: human, traces: [] },
    { kind: "message", message: other, traces: [] },
    { kind: "message", message: reply, traces: [status, thought] },
  ]);
  expect(thoughtSeconds([status, thought], reply.createdAt)).toBe(60);
});

it("drops a thinking draft that repeats the reply", () => {
  const human = row("h", "me", "chat", "explain");
  const note = row("t", "cursor", "thinking", "KL 散度正好出现在前面 MOPO 的正则项里。我先把定义讲清楚。");
  const draft = row(
    "d",
    "cursor",
    "thinking",
    "KL 散度衡量的是样本实际来自分布 P，你却按另一个分布 Q 去描述它。",
  );
  const reply = row("r", "cursor", "chat", draft.content);
  expect(groupTranscript([human, note, draft, reply])).toEqual([
    { kind: "message", message: human, traces: [] },
    { kind: "message", message: reply, traces: [note] },
  ]);
});

it("keeps one in-progress row until that agent replies", () => {
  const human = row("h", "me", "chat");
  const first = row("s", "cursor", "status");
  const second = row("t", "cursor", "thinking");
  expect(groupTranscript([human, first, second])).toEqual([
    { kind: "message", message: human, traces: [] },
    { kind: "working", id: "s", senderName: "cursor", traces: [first, second] },
  ]);
  expect(thoughtSeconds([first])).toBeNull();
});

it("marks each chat turn and skips traces, recalls, and assignments", () => {
  const human = row("h", "me", "chat", "请把窗口改成 4096");
  const note = row("s", "cursor", "status", "thinking");
  const reply = row("r", "cursor", "chat", "已改完");
  const follow = row("h2", "me", "chat", "再看一下阈值");
  const recalled = { ...row("x", "me", "chat", "撤回"), metadata: { recalled: true } };
  const assigned = {
    ...row("a", "me", "chat", "交给 cursor"),
    metadata: { routing_assignment: { agent: "cursor" } },
  };
  expect(turnMarkers(groupTranscript([human, note, reply, follow, recalled, assigned])).map((turn) => turn.id)).toEqual(["h", "r", "h2"]);
});
