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
it("excludes human-uploaded files and collects agent-produced local deliverables", () => {
  const humanUpload = {
    id: "u1",
    filename: "uploaded_files/20261224_screenshot.png",
    channelName: "chat",
    status: "active",
    uploadedBy: "human:user",
    owner: "human:user",
  } as WorkspaceFile;
  const agentUpload = {
    id: "a1",
    filename: "people/local/notes.md",
    channelName: "chat",
    status: "active",
    uploadedBy: "openagents:cursor",
    owner: "openagents:cursor",
  } as WorkspaceFile;
  const humanMsg = {
    messageId: "hm1",
    sessionId: "chat",
    metadata: {
      attachments: [{ fileId: "u1", filename: humanUpload.filename }],
    },
    senderType: "human",
    senderName: "Miller",
    content: "看下截图",
    mentions: [],
    targetAgents: null,
    messageType: "chat",
    createdAt: null,
  } as WorkspaceMessage;
  const agentMsg = {
    messageId: "am1",
    sessionId: "chat",
    metadata: {
      tool_call: { name: "edit_file", args: { path: "/repo/src/app.ts" } },
    },
    senderType: "agent",
    senderName: "antigravity",
    content: "已完成 [AgentTeams.dmg](file:///repo/dist/AgentTeams.dmg)",
    mentions: [],
    targetAgents: null,
    messageType: "chat",
    createdAt: null,
  } as WorkspaceMessage;
  expect(
    sessionArtifacts("chat", [humanMsg, agentMsg], [humanUpload, agentUpload], "/repo"),
  ).toEqual([
    { filename: "src/app.ts", relativePath: "src/app.ts" },
    { filename: "dist/AgentTeams.dmg", relativePath: "dist/AgentTeams.dmg" },
    { fileId: "a1", filename: "people/local/notes.md" },
  ]);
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
  expect(html).not.toContain(">Changes<");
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
it("switches to the Files tab and opens the parent folder for local file previews", () => {
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ArtifactPanel, {
        artifacts: [],
        preview: {
          name: "cli-models.js",
          text: "const x = 1;",
          source: "Local · packages/agent-connector/src/cli-models.js",
          tab: "files",
          relativePath: "packages/agent-connector/src/cli-models.js",
          revision: 1,
        },
        onOpen: () => {},
        onClose: () => {},
      }),
    ),
  );
  expect(html).toMatch(/aria-pressed="true"[^>]*>Files</);
  expect(html).toContain("cli-models.js");
  expect(html).toContain("const x = 1;");
});
