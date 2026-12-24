import type { WorkspaceMessage } from "../lib/types";

const PATH_KEYS = new Set([
  "path",
  "Path",
  "absolutePath",
  "AbsolutePath",
  "file_path",
  "filePath",
  "FilePath",
  "target_file",
  "TargetFile",
  "notebook_path",
  "file",
]);
const JSON_PATH_RE =
  /"(?:Path|AbsolutePath|TargetFile|FilePath|path|absolutePath|file_path|filePath|target_file|notebook_path|file)"\s*:\s*"((?:\\.|[^"\\])+)"/;
const WRITE = /write|edit|patch|replace|delete|create|save|notebook|apply/i;
const READ = /read|grep|glob|list|search|find/i;

function extractLegacyPath(tail: string): string[] {
  const trimmed = tail.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const found: string[] = [];
        for (const [key, value] of Object.entries(parsed)) {
          if (PATH_KEYS.has(key) && typeof value === "string") found.push(value);
        }
        return found;
      }
    } catch {
      const match = trimmed.match(JSON_PATH_RE);
      if (match?.[1]) {
        try {
          return [JSON.parse(`"${match[1]}"`) as string];
        } catch {
          return [match[1]];
        }
      }
    }
    return [];
  }
  const token = trimmed.match(/^\S+$/);
  return token ? [token[0]] : [];
}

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
    const sep = message.content.indexOf("›");
    if (sep >= 0) {
      const head = message.content.slice(0, sep);
      const tail = message.content.slice(sep + 1);
      if (WRITE.test(head) && !READ.test(head)) {
        for (const candidate of extractLegacyPath(tail)) add(candidate);
      }
    }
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
    /[\0\n\r{}'"<>|]/.test(path) ||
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
