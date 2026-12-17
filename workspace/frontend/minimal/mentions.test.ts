import { expect, it } from "vitest";
import {
  agentsForProject,
  canonicalizeMentions,
  mentionQuery,
  mentionSpans,
} from "./mentions";

const agents = [
  { agentName: "cursor", displayName: "Cursor" },
  { agentName: "codex", displayName: "codex" },
];

it("reads an @token at the caret, including a second one later in the sentence", () => {
  const text = "@cursor你对刚刚的内容进行总结。@cod";
  expect(mentionQuery(text, 7)).toEqual({ start: 0, query: "cursor" });
  expect(mentionQuery(text, text.length)).toEqual({
    start: text.lastIndexOf("@"),
    query: "cod",
  });
  expect(mentionQuery("mail name@cursor.com", 16)).toBeNull();
  expect(mentionQuery("@cursor-extra", 13)).toEqual({
    start: 0,
    query: "cursor-extra",
  });
});

it("colors each addressed agent and ignores emails, code-like longer names", () => {
  const text = "@cursor你总结。@codex你验收。name@cursor.com";
  const named = mentionSpans(text, agents).filter((part) => part.agentName);
  expect(named.map((part) => part.agentName)).toEqual(["cursor", "codex"]);
});

it("offers only the agents bound to the current local project", () => {
  const rows = [
    { agentName: "codex", agentType: "codex", status: "online" },
    { agentName: "codex-5cfac7e0", agentType: "codex", status: "online" },
    { agentName: "cursor", agentType: "cursor", status: "online" },
    { agentName: "helper", agentType: "cloud:openai", status: "online" },
    { agentName: "gone", agentType: "codex", status: "removed" },
  ];
  expect(
    agentsForProject(rows, { slug: "5cfac7e0" }).map((agent) => agent.agentName),
  ).toEqual(["codex-5cfac7e0", "helper"]);
  expect(
    agentsForProject(rows, {
      slug: "5cfac7e0",
      boundNames: ["my-codex", "helper"],
    }).map((agent) => agent.agentName),
  ).toEqual(["helper"]);
  expect(
    agentsForProject(
      [...rows, { agentName: "my-codex", agentType: "codex", status: "online" }],
      { slug: "5cfac7e0", boundNames: ["my-codex"] },
    ).map((agent) => agent.agentName),
  ).toEqual(["helper", "my-codex"]);
  expect(
    agentsForProject(rows, { remote: true, slug: "5cfac7e0" }).map(
      (agent) => agent.agentName,
    ),
  ).toEqual(["codex", "codex-5cfac7e0", "cursor", "helper"]);
});

it("sends display-name tags as agent names, in the order they appear", () => {
  expect(
    canonicalizeMentions("@Cursor你总结。@codex你验收。", agents),
  ).toEqual({
    text: "@cursor你总结。@codex你验收。",
    names: ["cursor", "codex"],
  });
});
