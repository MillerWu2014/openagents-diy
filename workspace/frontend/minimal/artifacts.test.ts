import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { sessionArtifacts } from "./artifacts";
import { ArtifactPanel } from "./ArtifactPanel";
import { I18nProvider } from "./i18n";
import type { WorkspaceMessage, WorkspaceFile } from "../lib/types";
const message = (attachments: unknown, sessionId = "chat") =>
  ({ messageId: "message", sessionId, metadata: { attachments }, senderType: "agent", senderName: "agent", content: "", mentions: [], targetAgents: null, messageType: "chat", createdAt: null }) as WorkspaceMessage;
const stored = (id: string, channelName: string, status = "active") =>
  ({ id, filename: `${id}.md`, channelName, status }) as WorkspaceFile;
it("shows existing and newly arrived generated attachments immediately", () => {
  const original = message([
    { file_id: "a", filename: "people/local/report.md" },
  ]);
  expect(sessionArtifacts("chat", [original], [])).toEqual([
    { fileId: "a", filename: "people/local/report.md" },
  ]);
  expect(
    sessionArtifacts(
      "chat",
      [original, message([{ fileId: "b", filename: "new.md" }])],
      [],
    ),
  ).toHaveLength(2);
});
it("deduplicates repeated attachments and storage records", () => {
  const file = { fileId: "a", filename: "a.md" };
  expect(
    sessionArtifacts(
      "chat",
      [message([file, file, { filename: "a.md" }])],
      [stored("a", "chat")],
    ),
  ).toEqual([file]);
});
it("includes older files from this conversation and excludes other sessions and trash", () => {
  expect(
    sessionArtifacts(
      "chat",
      [message([{ fileId: "x", filename: "other.md" }], "other")],
      [
        stored("old", "chat"),
        stored("x", "other"),
        stored("deleted", "chat", "deleted"),
      ],
    ),
  ).toEqual([{ fileId: "old", filename: "old.md" }]);
});
it("ignores malformed metadata without losing valid filenames", () => {
  expect(
    sessionArtifacts(
      "chat",
      [
        message(null),
        message([null, "bad", {}, { filename: "" }, { filename: "local.md" }]),
      ],
      [],
    ),
  ).toEqual([{ fileId: undefined, filename: "local.md" }]);
});
it("renders the file list before selecting a preview", () => {
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ArtifactPanel, {
        artifacts: [{ fileId: "a", filename: "people/report.md" }],
        preview: null,
        onOpen: () => {},
        onClose: () => {},
      }),
    ),
  );
  expect(html).toContain("report.md");
  expect(html).toContain('class="artifact-item"');
  expect(html).toContain("Files");
  expect(html).toContain("Changes");
});
it("keeps the file list visible while showing document content", () => {
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ArtifactPanel, {
        artifacts: [{ fileId: "a", filename: "report.md" }],
        preview: {
          name: "report.md",
          text: "# Document content",
          source: "storage",
        },
        onOpen: () => {},
        onClose: () => {},
      }),
    ),
  );
  expect(html).toContain('class="artifact-item"');
  expect(html).toContain("<h1>Document content</h1>");
});
