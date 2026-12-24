const DEFAULT_SESSION_TITLES = new Set([
  "",
  "新会话",
  "新建会话",
  "未命名会话",
  "New chat",
  "New Thread",
  "Session 1",
]);

const UPLOAD_TIMESTAMP_PREFIX = /^\d{8}_\d{6}_/;

export function isDefaultSessionTitle(title?: string | null): boolean {
  return DEFAULT_SESSION_TITLES.has((title || "").trim());
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripMentions(text: string, knownAgents?: string[]): string {
  let cleaned = text;
  const names = (knownAgents || [])
    .map((name) => name.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const pattern = new RegExp(
      `(^|[\\s([{"'“‘（【])@${escapeRegExp(name)}(?=$|[\\s,.;:!?，。；：！？)\\]}"'”’）】])`,
      "gi",
    );
    cleaned = cleaned.replace(pattern, "$1");
  }
  cleaned = cleaned.replace(
    /^(?:\s*@[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?=$|[\s,.;:!?，。；：！？]))+/,
    "",
  );
  return cleaned;
}

function cleanAttachmentName(filename?: string): string {
  if (!filename) return "";
  const base = filename.split(/[\\/]/).pop() || "";
  return base.replace(UPLOAD_TIMESTAMP_PREFIX, "").trim();
}

function truncateTitle(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trimEnd()}…`;
}

export function deriveSessionTitle(
  text: string,
  attachments: Array<{ filename?: string }> = [],
  options: { knownAgents?: string[]; maxLength?: number; fallback?: string } = {},
): string {
  const maxLength = options.maxLength ?? 40;
  const raw = (text || "").trim();
  if (raw) {
    const withoutMentions = stripMentions(raw, options.knownAgents);
    const source = withoutMentions.trim() ? withoutMentions : raw;
    const firstLine =
      source
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean) || "";
    const normalized = firstLine
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/^(?:[#>]+\s*)+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (normalized) return truncateTitle(normalized, maxLength);
  }
  for (const item of attachments) {
    const name = cleanAttachmentName(item?.filename);
    if (name) return truncateTitle(name, maxLength);
  }
  return options.fallback ? truncateTitle(options.fallback.trim(), maxLength) : "";
}
