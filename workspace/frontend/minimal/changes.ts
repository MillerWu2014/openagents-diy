import type { WorkspaceMessage } from "../lib/types";

const PATH_KEYS = new Set([
  "path",
  "file_path",
  "filePath",
  "target_file",
  "notebook_path",
  "file",
]);
const WRITE = /write|edit|patch|replace|delete|create|save|notebook|apply/i;
const READ = /read|grep|glob|list|search|find/i;

/** Relative project paths written during this conversation. */
export function changedPaths(
  messages: WorkspaceMessage[],
  session: string,
  root = "",
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const path = relativize(raw, root);
    if (!path || seen.has(path)) return;
    seen.add(path);
    found.push(path);
  };
  for (const message of messages) {
    if (message.sessionId !== session) continue;
    const legacy = message.content.match(/›\s+(\S+)$/);
    if (
      legacy &&
      WRITE.test(message.content) &&
      !READ.test(message.content.split("›")[0] || "")
    )
      add(legacy[1]);
    collect(message.metadata, add);
  }
  return found;
}

function collect(value: unknown, add: (path: string) => void) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, add);
    return;
  }
  const record = value as Record<string, unknown>;
  const name = [record.name, record.tool_name].find(
    (item) => typeof item === "string",
  );
  if (typeof name === "string" && WRITE.test(name) && !READ.test(name)) {
    for (const key of PATH_KEYS) {
      if (typeof record[key] === "string") add(record[key]);
    }
    const args = record.args ?? record.arguments ?? record.input;
    if (args && typeof args === "object" && !Array.isArray(args)) {
      for (const [key, item] of Object.entries(
        args as Record<string, unknown>,
      )) {
        if (PATH_KEYS.has(key) && typeof item === "string") add(item);
      }
    }
  }
  for (const item of Object.values(record)) collect(item, add);
}

function relativize(raw: string, root: string): string | null {
  let path = raw.trim().replace(/\\/g, "/");
  if (
    !path ||
    path.length > 500 ||
    /[\0\n]/.test(path) ||
    /^[a-z][a-z0-9+.-]*:\/\//i.test(path)
  )
    return null;
  const base = root.replace(/\\/g, "/").replace(/\/$/, "");
  if (base && (path === base || path.startsWith(`${base}/`)))
    path = path.slice(base.length).replace(/^\//, "");
  if (
    !path ||
    path.startsWith("/") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    return null;
  if (!path.includes("/") && !/\.[A-Za-z0-9]{1,12}$/.test(path)) return null;
  return path;
}
