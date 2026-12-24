"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { modelConnection, modelsFor, catalogModelsFor } = require("../src/desktop-models.cjs");
test("platform credentials never get sent to a guessed model endpoint", () => {
  for (const type of [
    "codebuddy",
    "cursor",
    "amp",
    "codearts",
    "qoder",
    "qoder-cn",
    "kiro",
    "commandcode",
  ])
    assert.equal(
      modelConnection(type, {
        LLM_API_KEY: "platform-token",
        LLM_BASE_URL: "https://relay.example/v1",
      }),
      null,
      type,
    );
});
test("provider-selected keys use their own endpoint and protocol", () => {
  const route = modelConnection("mini-swe-agent", {
    MSWEA_MODEL_NAME: "anthropic/claude-model",
    ANTHROPIC_API_KEY: "anthropic-test",
    OPENAI_API_KEY: "openai-test",
  });
  assert.equal(route.apiKey, "anthropic-test");
  assert.equal(route.protocol, "anthropic");
  assert.equal(route.baseUrl, "https://api.anthropic.com");
  assert.equal(
    modelConnection("pi", { PI_PROVIDER: "custom", PI_API_KEY: "key" }),
    null,
  );
  assert.equal(
    modelConnection("aider", {
      AIDER_PROVIDER: "auto",
      LLM_API_KEY: "ambiguous-key",
    }),
    null,
  );
  assert.equal(
    modelConnection("qwen-code", { LLM_API_KEY: "qwen-key" }).baseUrl,
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
  );
});
test("DeepSeek model discovery reuses the existing harness endpoint contract", () => {
  const route = modelConnection("deepseek", {
    DEEPSEEK_API_KEY: "dsh-key",
    DEEPSEEK_BASE_URL: "https://api.deepseek.com/anthropic",
  });
  assert.equal(route.protocol, "openai");
  assert.equal(route.baseUrl, "https://api.deepseek.com/v1");
});
test("CLI login lists account models without sending a stale key to an API", async () => {
  let received;
  const connector = {
    listCliModels: async (type, opts) => {
      received = { type, opts };
      return { models: [{ id: "account-model" }] };
    },
  };
  const result = await modelsFor(connector, "codex", {
    OPENAGENTS_AUTH_MODE: "cli_login",
    OPENAI_API_KEY: "stale-key",
  });
  assert.equal(result.source, "cli");
  assert.equal(received.type, "codex");
  assert.equal(received.opts.maxModels, 500);
  assert.equal(result.models[0].id, "account-model");
});

test("Cursor and Antigravity resolve models through the CLI lister", async () => {
  const calls = [];
  const connector = {
    listCliModels: async (type, opts) => {
      calls.push({ type, opts });
      return { models: [{ id: `${type}-model`, label: `${type} label` }] };
    },
  };
  const cursorCli = await modelsFor(connector, "cursor", {
    OPENAGENTS_AUTH_MODE: "cli_login",
  });
  const cursorKey = await modelsFor(connector, "cursor", {
    CURSOR_API_KEY: "cur-key",
  });
  const agyCli = await modelsFor(connector, "antigravity", {
    OPENAGENTS_AUTH_MODE: "cli_login",
    GEMINI_API_KEY: "stale-key",
  });
  assert.equal(cursorCli.source, "cli");
  assert.equal(cursorKey.source, "cli");
  assert.equal(agyCli.source, "cli");
  assert.deepEqual(
    calls.map((c) => c.type),
    ["cursor", "cursor", "antigravity"],
  );
  assert.equal(calls[1].opts.agentEnv.CURSOR_API_KEY, "cur-key");
});

test("expanded provider routes cover OpenWorker Qwen/Kimi and MOONSHOT_API_KEY", () => {
  assert.equal(
    modelConnection("openworker", {
      OPENWORKER_PROVIDER: "qwen",
      OPENWORKER_API_KEY: "qwen-key",
    }).baseUrl,
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
  );
  assert.equal(
    modelConnection("openworker", {
      OPENWORKER_PROVIDER: "kimi",
      OPENWORKER_API_KEY: "kimi-key",
    }).baseUrl,
    "https://api.moonshot.ai/v1",
  );
  assert.equal(
    modelConnection("kimi", { MOONSHOT_API_KEY: "moonshot-key" }).apiKey,
    "moonshot-key",
  );
});

test("catalog fallback serves curated models for all supported agents without a live CLI or key, except custom relays", async () => {
  const emptyConnector = {
    listCliModels: async () => ({ models: [] }),
  };
  for (const type of [
    "qwen-code",
    "mimo-code",
    "deepseek",
    "kimi",
    "hermes",
    "opencode",
    "gemini",
    "copilot",
    "cline",
    "kiro",
    "codearts",
    "codebuddy",
    "commandcode",
    "aider",
    "goose",
    "mini-swe-agent",
    "openworker",
    "pi",
    "qoder",
    "qoder-cn",
    "claude",
    "codex",
    "cursor",
    "antigravity",
  ]) {
    const res = await modelsFor(emptyConnector, type, {});
    assert.equal(res.source, "catalog", type);
    assert.ok(res.models.length > 0, `${type} should have catalog models`);
  }

  const kimiCli = await modelsFor(emptyConnector, "kimi", {
    OPENAGENTS_AUTH_MODE: "cli_login",
  });
  assert.equal(kimiCli.source, "catalog");
  assert.ok(kimiCli.models.some((m) => m.id === "kimi-k2.6"));

  const openworkerQwen = catalogModelsFor(emptyConnector, "openworker", {
    OPENWORKER_PROVIDER: "qwen",
  });
  assert.ok(openworkerQwen.some((m) => m.id === "qwen3.8-flash"));

  const customRelay = await modelsFor(emptyConnector, "qwen-code", {
    LLM_BASE_URL: "https://my-relay.example/v1",
  });
  assert.equal(customRelay.source, "none");
  assert.deepEqual(customRelay.models, []);
});
