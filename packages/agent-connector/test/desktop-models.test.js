"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { modelConnection, modelsFor } = require("../src/desktop-models.cjs");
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
  assert.equal(result.models[0].id, "account-model");
});
