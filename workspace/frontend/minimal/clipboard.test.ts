import { describe, expect, it } from "vitest";
import {
  base64ToImageFile,
  extractClipboardFiles,
  inspectPastedText,
  isImageAttachment,
  normalizePastedFile,
  PASTED_TEXT_CHAR_THRESHOLD,
  PASTED_TEXT_LINE_THRESHOLD,
  pastedTextToFile,
  shouldAttachPastedText,
} from "./clipboard";

const fixedDate = new Date(2026, 11, 24, 16, 30, 5);

describe("clipboard screenshot attachment helpers", () => {
  it("normalizes anonymous or generic pasted screenshot names with a timestamp", () => {
    const anon = new File([new Uint8Array([1, 2, 3])], "image.png", {
      type: "image/png",
    });
    const renamed = normalizePastedFile(anon, 0, fixedDate);
    expect(renamed.name).toBe("screenshot-20261224-163005.png");
    expect(renamed.type).toBe("image/png");

    const second = normalizePastedFile(
      new File([new Uint8Array([4])], "", { type: "image/jpeg" }),
      1,
      fixedDate,
    );
    expect(second.name).toBe("screenshot-20261224-163005-2.jpg");

    const named = new File([new Uint8Array([5])], "architecture-diagram.png", {
      type: "image/png",
    });
    expect(normalizePastedFile(named, 0, fixedDate).name).toBe(
      "architecture-diagram.png",
    );
  });

  it("extracts screenshot files from clipboardData.items and prevents stray default paste", () => {
    const png = new File([new Uint8Array([137, 80, 78, 71])], "image.png", {
      type: "image/png",
    });
    const items = [
      { kind: "file", type: "image/png", getAsFile: () => png },
    ] as unknown as DataTransferItemList;
    const result = extractClipboardFiles(
      {
        items,
        files: [] as unknown as FileList,
        getData: () => "",
      },
      fixedDate,
    );
    expect(result.preventDefault).toBe(true);
    expect(result.files).toHaveLength(1);
    expect(result.files[0].name).toBe("screenshot-20261224-163005.png");
  });

  it("falls back to clipboardData.files when items is empty and suppresses Finder filename text", () => {
    const photo = new File([new Uint8Array([1, 2])], "capture.png", {
      type: "image/png",
    });
    const result = extractClipboardFiles(
      {
        items: [] as unknown as DataTransferItemList,
        files: [photo] as unknown as FileList,
        getData: (type: string) => (type === "text/plain" ? "capture.png" : ""),
      },
      fixedDate,
    );
    expect(result.preventDefault).toBe(true);
    expect(result.files.map((f) => f.name)).toEqual(["capture.png"]);
  });

  it("does not intercept ordinary text paste", () => {
    const items = [
      { kind: "string", type: "text/plain", getAsFile: () => null },
    ] as unknown as DataTransferItemList;
    const result = extractClipboardFiles({
      items,
      files: [] as unknown as FileList,
      getData: () => "hello world",
    });
    expect(result.files).toEqual([]);
    expect(result.preventDefault).toBe(false);
  });

  it("decodes native clipboard image payloads into uploadable PNG File instances", async () => {
    const file = base64ToImageFile(
      {
        contentType: "image/png",
        dataBase64: Buffer.from("png-bytes").toString("base64"),
      },
      fixedDate,
    );
    expect(file.name).toBe("screenshot-20261224-163005.png");
    expect(file.type).toBe("image/png");
    expect(file.size).toBe(9);
  });

  it("detects raster image attachments while excluding non-image files", () => {
    expect(isImageAttachment({ filename: "shot.png" })).toBe(true);
    expect(isImageAttachment({ contentType: "image/webp" })).toBe(true);
    expect(isImageAttachment({ filename: "vector.svg", contentType: "image/svg+xml" })).toBe(false);
    expect(isImageAttachment({ filename: "notes.md", contentType: "text/markdown" })).toBe(false);
  });
});

describe("long pasted text attachment helpers", () => {
  it("triggers attachment when text reaches >= 500 chars or >= 5 lines", () => {
    expect(PASTED_TEXT_CHAR_THRESHOLD).toBe(500);
    expect(PASTED_TEXT_LINE_THRESHOLD).toBe(5);

    expect(shouldAttachPastedText("")).toBe(false);
    expect(shouldAttachPastedText("   \n\n\n\n\n  ")).toBe(false);
    expect(shouldAttachPastedText("a".repeat(499))).toBe(false);
    expect(shouldAttachPastedText("a".repeat(500))).toBe(true);

    expect(shouldAttachPastedText("l1\nl2\nl3\nl4")).toBe(false);
    expect(shouldAttachPastedText("l1\nl2\nl3\nl4\nl5")).toBe(true);
    expect(shouldAttachPastedText("l1\r\nl2\r\nl3\r\nl4\r\nl5")).toBe(true);
  });

  it("extracts accurate line/char stats and a trimmed first-line snippet", () => {
    const stats = inspectPastedText(
      "\n\n  First meaningful line with extra details that exceeds thirty six chars  \r\nsecond line",
    );
    expect(stats.lineCount).toBe(4);
    expect(stats.charCount).toBe(stats.text.length);
    expect(stats.text.includes("\r")).toBe(false);
    expect(stats.snippet.startsWith("First meaningful line")).toBe(true);
    expect(stats.snippet.endsWith("…")).toBe(true);
  });

  it("builds a UTF-8 plain text File with timestamped filename and normalized newlines", async () => {
    const f1 = pastedTextToFile("line1\r\nline2", 0, fixedDate);
    expect(f1.name).toBe("pasted-20261224-163005.txt");
    expect(f1.type).toBe("text/plain;charset=utf-8");
    expect(await f1.text()).toBe("line1\nline2");

    const f2 = pastedTextToFile("more text", 1, fixedDate);
    expect(f2.name).toBe("pasted-20261224-163005-2.txt");
  });
});
