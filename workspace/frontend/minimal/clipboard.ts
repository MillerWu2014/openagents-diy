import { native, nativeAvailable } from "./api";

export async function writeClipboard(text: string): Promise<void> {
  if (nativeAvailable()) await native("copy_text", { text });
  else await navigator.clipboard.writeText(text);
}

export interface ClipboardImagePayload {
  contentType: string;
  dataBase64: string;
  filename?: string;
}

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
  "image/x-icon": "ico",
};

const GENERIC_IMAGE_NAMES = new Set([
  "",
  "image",
  "image.png",
  "image.jpg",
  "image.jpeg",
  "image.webp",
  "image.gif",
  "blob",
  "screenshot.png",
  "pasted-image.png",
]);

export function extensionForMime(mime: string): string {
  const normalized = (mime || "").split(";")[0].trim().toLowerCase();
  return MIME_EXTENSIONS[normalized] || "png";
}

function timestamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

export function normalizePastedFile(
  file: File,
  index: number,
  now = new Date(),
): File {
  const rawName = (file.name || "").trim();
  const isImage =
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(rawName);
  if (rawName && !GENERIC_IMAGE_NAMES.has(rawName.toLowerCase())) {
    return file;
  }
  const mime = file.type || (isImage ? "image/png" : "application/octet-stream");
  const ext = isImage ? extensionForMime(mime) : "bin";
  const suffix = index > 0 ? `-${index + 1}` : "";
  const prefix = isImage ? "screenshot" : "pasted-file";
  const name = `${prefix}-${timestamp(now)}${suffix}.${ext}`;
  return new File([file], name, {
    type: mime,
    lastModified: file.lastModified || now.getTime(),
  });
}

export function extractClipboardFiles(
  data: Pick<DataTransfer, "items" | "files" | "getData"> | null | undefined,
  now = new Date(),
): { files: File[]; preventDefault: boolean } {
  if (!data) return { files: [], preventDefault: false };
  const raw: File[] = [];
  if (data.items && data.items.length > 0) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (!item) continue;
      if (item.kind === "file" || (item.type && item.type.startsWith("image/"))) {
        const file = item.getAsFile();
        if (file) raw.push(file);
      }
    }
  }
  if (raw.length === 0 && data.files && data.files.length > 0) {
    for (let i = 0; i < data.files.length; i++) {
      const file = data.files[i];
      if (file) raw.push(file);
    }
  }
  if (raw.length === 0) return { files: [], preventDefault: false };

  const plainText =
    typeof data.getData === "function" ? (data.getData("text/plain") || "").trim() : "";
  const textMatchesFilename =
    !!plainText &&
    raw.some((file) => file.name && file.name.trim() === plainText);
  const files = raw.map((file, i) => normalizePastedFile(file, i, now));
  return {
    files,
    preventDefault: !plainText || textMatchesFilename,
  };
}

export function base64ToImageFile(
  payload: ClipboardImagePayload,
  now = new Date(),
): File {
  const binary = atob(payload.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const mime = payload.contentType || "image/png";
  const ext = extensionForMime(mime);
  const name =
    (payload.filename || "").trim() || `screenshot-${timestamp(now)}.${ext}`;
  return new File([bytes], name, { type: mime, lastModified: now.getTime() });
}

export function isImageAttachment(file: {
  filename?: string;
  contentType?: string;
}): boolean {
  if (file.contentType && /^image\/(png|jpe?g|gif|webp|bmp|x-icon)$/i.test(file.contentType)) {
    return true;
  }
  return !!(
    file.filename && /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(file.filename)
  );
}

export const PASTED_TEXT_CHAR_THRESHOLD = 500;
export const PASTED_TEXT_LINE_THRESHOLD = 5;

export interface PastedTextStats {
  text: string;
  charCount: number;
  lineCount: number;
  snippet: string;
}

export function normalizeLineEndings(text: string): string {
  return (text || "").replace(/\r\n?/g, "\n");
}

export function inspectPastedText(raw: string): PastedTextStats {
  const text = normalizeLineEndings(raw);
  const charCount = text.length;
  const lineCount = charCount === 0 ? 0 : text.split("\n").length;
  const firstNonEmpty =
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) || "";
  const snippet =
    firstNonEmpty.length > 36
      ? `${firstNonEmpty.slice(0, 36)}…`
      : firstNonEmpty;
  return { text, charCount, lineCount, snippet };
}

export function shouldAttachPastedText(raw: string): boolean {
  const { text, charCount, lineCount } = inspectPastedText(raw);
  if (!text.trim()) return false;
  return (
    charCount >= PASTED_TEXT_CHAR_THRESHOLD ||
    lineCount >= PASTED_TEXT_LINE_THRESHOLD
  );
}

export function pastedTextToFile(
  raw: string,
  index = 0,
  now = new Date(),
): File {
  const normalized = normalizeLineEndings(raw);
  const suffix = index > 0 ? `-${index + 1}` : "";
  const name = `pasted-${timestamp(now)}${suffix}.txt`;
  return new File([normalized], name, {
    type: "text/plain;charset=utf-8",
    lastModified: now.getTime(),
  });
}
