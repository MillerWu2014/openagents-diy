import type { WorkspaceFile, WorkspaceMessage } from "../lib/types";
import { changedPaths } from "./changes";
import { documentLink, projectRelativePath } from "./document-links";

export type Artifact = {
  fileId?: string;
  filename: string;
  relativePath?: string;
};

function isHumanUploadedFile(file: WorkspaceFile): boolean {
  const by = (file.uploadedBy || "").trim().toLowerCase();
  const owner = (file.owner || "").trim().toLowerCase();
  return by.startsWith("human:") || owner.startsWith("human:");
}

const MD_LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g;

function extractAgentLinkedFiles(
  content: string,
  root: string,
): string[] {
  if (!root || !content) return [];
  const found: string[] = [];
  for (const match of content.matchAll(MD_LINK_RE)) {
    const href = match[1];
    if (!href) continue;
    const link = documentLink(href, "http://127.0.0.1:18765");
    if (!link || link.fileId) continue;
    const rel = projectRelativePath(root, link.path);
    if (!rel || rel.endsWith("/")) continue;
    // Ignore bare directories without an extension unless they look like a known file (e.g. Makefile).
    const base = rel.split("/").pop() || "";
    if (!base.includes(".") && !/^(Makefile|Dockerfile|LICENSE|README)$/i.test(base))
      continue;
    found.push(rel);
  }
  return found;
}

/**
 * Artifacts produced by agents in this conversation:
 * - Agent-uploaded files in project storage (excluding user-uploaded inputs)
 * - Attachments posted by agents in this session
 * - Local project files written or linked as outputs by agents in this session
 */
export function sessionArtifacts(
  session: string,
  messages: WorkspaceMessage[],
  files: WorkspaceFile[],
  root = "",
): Artifact[] {
  const rows = new Map<string, Artifact>();
  for (const file of files) {
    if (
      file.channelName === session &&
      file.status !== "deleted" &&
      !isHumanUploadedFile(file)
    )
      rows.set(file.id, { fileId: file.id, filename: file.filename });
  }
  for (const message of messages) {
    if (message.sessionId !== session || message.senderType === "human")
      continue;
    if (Array.isArray(message.metadata?.attachments)) {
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
    if (
      root &&
      (message.messageType || "chat") === "chat" &&
      !message.metadata?.recalled
    ) {
      for (const rel of extractAgentLinkedFiles(message.content, root)) {
        rows.set(`local:${rel}`, { filename: rel, relativePath: rel });
      }
    }
  }
  if (root) {
    for (const rel of changedPaths(messages, session, root)) {
      rows.set(`local:${rel}`, { filename: rel, relativePath: rel });
    }
  }
  const ids = new Set(
    [...rows.values()].filter((f) => f.fileId).map((f) => f.filename),
  );
  return [...rows.values()]
    .filter((f) => f.fileId || !ids.has(f.filename))
    .reverse();
}
