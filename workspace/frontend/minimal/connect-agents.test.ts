import { describe, expect, it } from "vitest";
import {
  agentModelOptions,
  filterAgents,
  initialAgentValues,
  requiredAgentField,
  visibleAgentFields,
  type AgentCatalog,
  type AgentDetail,
} from "./connect-agents";
const catalog: AgentCatalog = {
  entries: [
    {
      type: "codex",
      label: "Codex",
      description: "Coding",
      tags: ["openai"],
      installed: true,
      loginCommand: "codex login",
      installable: true,
      collaboration: true,
    },
    {
      type: "qwen-code",
      label: "Qwen Code",
      description: "通义智能体",
      tags: ["alibaba"],
      installed: false,
      loginCommand: null,
      installable: true,
      collaboration: true,
    },
  ],
  instances: [
    {
      name: "codex-project",
      type: "codex",
      label: "Codex",
      installed: true,
      ready: true,
      enabled: true,
      status: "online",
      directory: "/project",
    },
  ],
  defaultDirectory: ".teams",
};
describe("Connect Agents gallery and credential form", () => {
  it("keeps uninstalled adapters discoverable and searches labels, vendors and Chinese descriptions", () => {
    expect(filterAgents(catalog, "", "all")).toHaveLength(2);
    expect(filterAgents(catalog, "ALIBABA", "all").map((e) => e.type)).toEqual([
      "qwen-code",
    ]);
    expect(filterAgents(catalog, "通义", "all").map((e) => e.type)).toEqual([
      "qwen-code",
    ]);
    expect(filterAgents(catalog, "", "connected").map((e) => e.type)).toEqual([
      "codex",
    ]);
    expect(filterAgents(catalog, "", "installed").map((e) => e.type)).toEqual([
      "codex",
    ]);
  });
  const detail = {
    fields: [
      { name: "LLM_API_KEY", password: true, required: true },
      {
        name: "LLM_BASE_URL",
        default: "https://relay.example/v1",
        required: true,
      },
      { name: "LLM_MODEL", required: true, requiredWithLogin: true },
    ],
    values: { LLM_API_KEY: "must-not-prefill", LLM_MODEL: "account-model" },
    savedFields: ["LLM_API_KEY"],
  } as unknown as AgentDetail;
  it("never prefills a saved password into a browser form", () => {
    expect(initialAgentValues(detail)).toEqual({
      LLM_BASE_URL: "https://relay.example/v1",
      LLM_MODEL: "account-model",
    });
  });
  it("keeps required model settings on CLI sign-in but hides API credentials and endpoints", () => {
    expect(visibleAgentFields(detail, "cli").map((f) => f.name)).toEqual([
      "LLM_MODEL",
    ]);
    expect(requiredAgentField(detail.fields[0], "cli")).toBe(false);
    expect(requiredAgentField(detail.fields[2], "cli")).toBe(true);
    expect(requiredAgentField(detail.fields[0], "key")).toBe(true);
  });
});

describe("local model options", () => {
  it("keeps the provider order and distinguishes identical display names by ID", () => {
    expect(
      agentModelOptions(
        [
          { id: "relay/b", label: "Chat" },
          { id: "relay/a", label: "Chat" },
          { id: "relay/b" },
          { id: "" },
        ],
        "relay/a",
      ),
    ).toEqual([
      { id: "relay/b", label: "Chat (relay/b)" },
      { id: "relay/a", label: "Chat (relay/a)" },
    ]);
  });
  it("keeps a saved override when the catalog changes or is unavailable", () => {
    expect(agentModelOptions([], "custom")).toEqual([
      { id: "custom", label: "custom" },
    ]);
    expect(agentModelOptions([{ id: "new" }], "old").map((m) => m.id)).toEqual([
      "new",
      "old",
    ]);
    expect(agentModelOptions([], "")).toEqual([]);
  });
});
