import type { WorkspaceMessage } from "../lib/types";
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
