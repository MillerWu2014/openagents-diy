import { expect, it } from "vitest";
import { changedPaths } from "./changes";
import type { WorkspaceMessage } from "../lib/types";

const message = (
  metadata: WorkspaceMessage["metadata"],
  content = "",
): WorkspaceMessage =>
  ({
    messageId: "m",
    sessionId: "chat",
    metadata,
    content,
    senderType: "agent",
    senderName: "codex",
    mentions: [],
    targetAgents: null,
    messageType: "status",
    createdAt: null,
  }) as WorkspaceMessage;

it("keeps files a write tool changed and drops reads, other sessions, and paths outside the project", () => {
  expect(
    changedPaths(
      [
        message({
          tool_call: {
            name: "apply_patch",
            args: { file_path: "/work/src/app.ts" },
          },
        }),
        message({
          tool_call: { name: "read_file", args: { file_path: "secret.env" } },
        }),
        message({ tool_call: { name: "write", args: { path: "../outside.ts" } } }),
        {
          ...message({
            tool_call: { name: "write", args: { path: "other.md" } },
          }),
          sessionId: "other",
        },
        message({}, "write_file › notes/todo.md"),
        message(
          {},
          'edit_file › {"Path":"/work/workspace/frontend/minimal/translations.ts"}',
        ),
        message(
          {},
          'write_file › {"Path":"/work/src/truncated.ts","Content":"very long...',
        ),
        message({}, 'edit_file › {"foo":"bar"}'),
      ],
      "chat",
      "/work",
    ),
  ).toEqual([
    "src/app.ts",
    "notes/todo.md",
    "workspace/frontend/minimal/translations.ts",
    "src/truncated.ts",
  ]);
});
