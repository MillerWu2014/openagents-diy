import { expect, it } from "vitest";
import { mergeTranscript } from "./conversation";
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
