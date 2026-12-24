import { groupTranscript } from "./conversation";
import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import type { WorkspaceMessage } from "../lib/types";
import {
  executionEntries,
  originalRequest,
  thinkingSteps,
  waitingRequests,
} from "./execution";
import { ExecutionTrail } from "./ExecutionTrail";
import { I18nProvider } from "./i18n";
const row = (
  id: string,
  patch: Partial<WorkspaceMessage> = {},
): WorkspaceMessage => ({
  messageId: id,
  sessionId: "chat",
  senderType: "human",
  senderAddress: "human:local@localhost",
  senderName: "Me",
  content: "Review the file",
  messageType: "chat",
  mentions: ["codex", "cursor"],
  targetAgents: ["codex", "cursor"],
  metadata: {},
  createdAt: "2026-12-15T00:00:00Z",
  ...patch,
});
it("waits independently for each addressed agent and ignores unrelated activity", () => {
  expect(
    waitingRequests([
      row("request"),
      row("other", { senderType: "agent", senderName: "claude" }),
    ]).map((r) => r.agent),
  ).toEqual(["codex", "cursor"]);
  expect(
    waitingRequests([
      row("request"),
      row("received", {
        senderType: "agent",
        senderName: "codex",
        messageType: "status",
      }),
    ]).map((r) => r.agent),
  ).toEqual(["cursor"]);
});
it("does not let a reply to an older turn acknowledge a new request", () => {
  const rows = [
    row("old"),
    row("new"),
    row("reply", {
      senderType: "agent",
      senderName: "codex",
      metadata: { in_reply_to: "old" },
    }),
  ];
  expect(
    waitingRequests(rows).find((r) => r.agent === "codex")?.message.messageId,
  ).toBe("new");
});
it("drops only the cancelled agent and still waits for a later request", () => {
  const request = row("request");
  expect(
    waitingRequests([
      request,
      row("cancel", {
        targetAgents: ["__no_response__"],
        mentions: [],
        messageType: "status",
        metadata: { cancelled_message_id: "request", cancelled_agent: "codex" },
      }),
    ]).map((item) => item.agent),
  ).toEqual(["cursor"]);
  expect(
    waitingRequests([
      request,
      row("cancel", {
        targetAgents: ["__no_response__"],
        mentions: [],
        messageType: "status",
        metadata: { cancelled_message_id: "request", cancelled_agent: "codex" },
      }),
      row("again"),
    ]).map((item) => item.agent),
  ).toEqual(["cursor", "codex"]);
});
it("hides a wait for an agent that is not in this project", () => {
  expect(
    waitingRequests([row("request")], [{ agentName: "codex-5cfac7e" }]).map(
      (item) => item.agent,
    ),
  ).toEqual([]);
  expect(
    waitingRequests([row("request")], [{ agentName: "cursor" }]).map(
      (item) => item.agent,
    ),
  ).toEqual(["cursor"]);
});
it("does not invent waiting agents for unaddressed or no-response messages", () => {
  expect(
    waitingRequests([row("unaddressed", { targetAgents: null, mentions: [] })]),
  ).toEqual([]);
  expect(
    waitingRequests([row("skipped", { targetAgents: ["__no_response__"] })]),
  ).toEqual([]);
});
it("tracks subsequent manual assignment without duplicating the original message", () => {
  const original = row("unaddressed", { targetAgents: [], mentions: [] });
  expect(
    waitingRequests([
      original,
      row("assignment", {
        senderType: "human",
        metadata: {
          routing_assignment: {
            agent: "codex",
            message_id: original.messageId,
          },
        },
      }),
    ]).map((r) => r.agent),
  ).toEqual(["codex"]);
});
it("renders legacy tool activity as recorded, without inventing results or success", () => {
  const [entry] = executionEntries([
    row("trace", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "read_file › README.md",
    }),
  ]);
  expect(entry.name).toBe("read_file");
  expect(entry.kind).toBe("tool");
  expect(entry.status).toBe("recorded");
  expect(entry.result).toBeUndefined();
  expect(entry.duration).toBeUndefined();
});
it("merges correlated tool events and honors actual results and failures", () => {
  const start = row("start", {
    senderName: "codex",
    metadata: {
      tool_call: {
        id: "call",
        name: "shell",
        status: "running",
        args: { command: "pwd" },
      },
    },
  });
  const finish = row("end", {
    senderName: "codex",
    metadata: {
      tool_call: {
        id: "call",
        name: "shell",
        status: "error",
        error: "Permission denied",
        duration_ms: 120,
      },
    },
  });
  const entries = executionEntries([start, finish]);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    status: "error",
    args: { command: "pwd" },
    error: "Permission denied",
    duration: 120,
  });
});
it("only offers retry for the owner's matching original request", () => {
  const request = row("request", {
    targetAgents: ["codex"],
    mentions: ["codex"],
  });
  const response = row("response", {
    senderType: "agent",
    senderName: "codex",
    metadata: { in_reply_to: "request" },
  });
  expect(
    originalRequest([request, response], response, "local@localhost"),
  ).toBe(request);
  expect(
    originalRequest([request, response], response, "other@localhost"),
  ).toBeUndefined();
  const other = row("other", { senderAddress: "human:other@localhost" });
  expect(
    originalRequest(
      [request, other, response],
      { ...response, metadata: {} },
      "local@localhost",
    ),
  ).toBeUndefined();
});
it("shows actual execution details without manufacturing a tool result", () => {
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ExecutionTrail, {
        traces: [
          row("trace", {
            senderType: "agent",
            messageType: "status",
            content: "read_file › README.md",
          }),
        ],
      }),
    ),
  );
  expect(html).toContain("read_file");
  expect(html).toContain("README.md");
  expect(html).not.toContain('data-status="success"');
});
it("vendors only local React code, with no network clients, CDN assets, or runtime registry", () => {
  for (const name of ["thinking-loader", "tool-call-card", "message-actions"]) {
    const source = readFileSync(
      new URL(`vendor/affectui/${name}.tsx`, import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(
      /\b(?:fetch|WebSocket|XMLHttpRequest|EventSource)\s*\(/,
    );
    expect(source).not.toMatch(
      /(?:https?:\/\/|@import\s|url\(\s*["']?https?:)/,
    );
    expect(source).not.toMatch(/from\s+["'](?!react["']|\.\.?\/)/);
  }
  const config = JSON.parse(
    readFileSync(
      new URL("../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  );
  expect(config.bundle.resources["../minimal/vendor/affectui/LICENSE"]).toBe(
    "licenses/affectui-LICENSE.txt",
  );
});

it("clears a manually assigned request on its correlated response and skips recalled requests", () => {
  const original = row("original", { targetAgents: [], mentions: [] });
  const assigned = row("assigned", {
    metadata: {
      routing_assignment: { agent: "codex", message_id: "original" },
    },
  });
  const response = row("response", {
    senderType: "agent",
    senderName: "codex",
    metadata: { in_reply_to: "assigned" },
  });
  expect(waitingRequests([original, assigned, response])).toEqual([]);
  expect(
    waitingRequests([
      row("request"),
      row("recalled", {
        metadata: { recalled_message_id: "request" },
        targetAgents: [],
        mentions: [],
      }),
    ]),
  ).toEqual([]);
});
it("pairs a structured result lacking a repeated tool name and preserves a null result", () => {
  const start = row("start", {
    senderName: "codex",
    metadata: { tool_call: { id: "call", name: "lookup", status: "running" } },
  });
  const finish = row("finish", {
    senderName: "codex",
    metadata: {
      tool_call_id: "call",
      tool_result: null,
      tool_status: "success",
    },
  });
  expect(executionEntries([start, finish])).toMatchObject([
    { name: "lookup", kind: "tool", result: null, status: "success" },
  ]);
});

it("does not offer a single-agent retry that would re-address a multi-agent request", () => {
  const request = row("request");
  const response = row("reply", {
    senderType: "agent",
    senderName: "codex",
    metadata: { in_reply_to: "request" },
  });
  expect(
    originalRequest([request, response], response, "local@localhost"),
  ).toBeUndefined();
});

it("retains tool results that happen to match the final reply", () => {
  const trace = row("tool", {
    senderType: "agent",
    senderName: "codex",
    messageType: "tool_result",
    content: "Found 3 files",
  });
  const reply = row("reply", {
    senderType: "agent",
    senderName: "codex",
    content: "Found 3 files",
  });
  expect(groupTranscript([trace, reply])).toMatchObject([
    { kind: "message", traces: [trace] },
  ]);
});

it("distills raw traces into concise thinking steps and merges consecutive tool actions", () => {
  const entries = executionEntries([
    row("s1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "thinking...",
    }),
    row("t1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "thinking",
      content: "先查看现有执行轨迹组件的结构，确认思考过程如何与工具记录分层展示。\n后续再补充样式和测试。",
    }),
    row("r1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "read_file › /Users/demo/workspace/frontend/minimal/ExecutionTrail.tsx",
    }),
    row("r2", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: 'read_file › {"Path":"/Users/demo/workspace/frontend/minimal/styles.css"}',
    }),
    row("e1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "edit_file › /Users/demo/workspace/frontend/minimal/ExecutionTrail.tsx",
    }),
    row("c1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "run_command › npm --prefix workspace/frontend test -- minimal",
    }),
    row("err1", {
      senderType: "agent",
      senderName: "codex",
      metadata: {
        tool_call: {
          id: "bad",
          name: "run_command",
          status: "error",
          error: "Command exited with code 1",
        },
      },
    }),
  ]);
  const steps = thinkingSteps(entries);
  expect(steps).toHaveLength(5);
  expect(steps[0]).toMatchObject({
    kind: "thought",
    summary: "先查看现有执行轨迹组件的结构，确认思考过程如何与工具记录分层展示。",
  });
  expect(steps[1]).toMatchObject({
    kind: "action",
    category: "read",
    count: 2,
    targets: ["ExecutionTrail.tsx", "styles.css"],
  });
  expect(steps[2]).toMatchObject({
    kind: "action",
    category: "edit",
    count: 1,
    targets: ["ExecutionTrail.tsx"],
  });
  expect(steps[3]).toMatchObject({
    kind: "action",
    category: "test",
    count: 1,
  });
  expect(steps[4]).toMatchObject({
    kind: "error",
    toolName: "run_command",
    summary: "Command exited with code 1",
  });
});

it("collapses completed thinking into one line and keeps a secondary execution details entry", () => {
  const traces = [
    row("t1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "thinking",
      content: "先核对现有样式和组件结构",
      createdAt: "2026-12-15T00:00:00Z",
    }),
    row("r1", {
      senderType: "agent",
      senderName: "codex",
      messageType: "status",
      content: "read_file › README.md",
      createdAt: "2026-12-15T00:00:05Z",
    }),
  ];

  const completedHtml = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ExecutionTrail, {
        traces,
        until: "2026-12-15T00:00:08Z",
      }),
    ),
  );
  expect(completedHtml).toContain('aria-expanded="false"');
  expect(completedHtml).toContain("Thought process");
  expect(completedHtml).toContain("先核对现有样式和组件结构");
  expect(completedHtml).toContain("Execution details (2)");

  const liveHtml = renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(ExecutionTrail, {
        live: true,
        liveName: "codex",
        traces,
      }),
    ),
  );
  expect(liveHtml).toContain('aria-expanded="true"');
  expect(liveHtml).toContain("codex");
  expect(liveHtml).toContain("Inspected README.md");
});
