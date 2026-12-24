import { describe, expect, it } from "vitest";
import {
  base64ToImageFile,
  extractClipboardFiles,
  isImageAttachment,
  normalizePastedFile,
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
