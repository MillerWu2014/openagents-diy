import type { WorkspaceFile, WorkspaceMessage } from "../lib/types";
export type Artifact = { fileId?: string; filename: string };
/** Message attachments are available immediately; storage also covers unloaded history. */
export function sessionArtifacts(
  session: string,
  messages: WorkspaceMessage[],
  files: WorkspaceFile[],
): Artifact[] {
  const rows = new Map<string, Artifact>();
  for (const file of files) {
    if (file.channelName === session && file.status !== "deleted")
      rows.set(file.id, { fileId: file.id, filename: file.filename });
  }
  for (const message of messages) {
    if (
      message.sessionId !== session ||
      !Array.isArray(message.metadata?.attachments)
    )
      continue;
    for (const attachment of message.metadata.attachments) {
      if (!attachment || typeof attachment !== "object") continue;
      const f = attachment as Record<string, unknown>;
      if (typeof f.filename !== "string" || !f.filename) continue;
      const id =
        typeof f.fileId === "string"
          ? f.fileId
          : typeof f.file_id === "string"
            ? f.file_id
            : undefined;
      rows.set(id || f.filename, {
        fileId: id || undefined,
        filename: f.filename,
      });
    }
  }
  const ids = new Set(
    [...rows.values()].filter((f) => f.fileId).map((f) => f.filename),
  );
  return [...rows.values()]
    .filter((f) => f.fileId || !ids.has(f.filename))
    .reverse();
}
