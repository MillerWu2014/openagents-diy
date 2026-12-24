"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { AgentConnector, WorkspaceClient } = require("../src/index");
const { Config } = require("../src/config");
const { execute } = require("../src/desktop-bridge.cjs");

test("desktop CLI uses the server project directory and keeps other projects intact", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oa-desktop-bridge-"));
  const configDir = path.join(root, "config"),
    directory = path.join(root, "project");
  fs.mkdirSync(directory);
  const previous = process.env.OPENAGENTS_DESKTOP_CONFIG;
  process.env.OPENAGENTS_DESKTOP_CONFIG = configDir;
  const health = AgentConnector.prototype.healthCheck;
  const metadata = WorkspaceClient.prototype.getWorkspaceMetadata;
  const fetch = global.fetch;
  t.after(() => {
    AgentConnector.prototype.healthCheck = health;
    WorkspaceClient.prototype.getWorkspaceMetadata = metadata;
    global.fetch = fetch;
    if (previous === undefined) delete process.env.OPENAGENTS_DESKTOP_CONFIG;
    else process.env.OPENAGENTS_DESKTOP_CONFIG = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  AgentConnector.prototype.healthCheck = () => ({
    installed: true,
    ready: true,
  });
  WorkspaceClient.prototype.getWorkspaceMetadata = async () => ({
    workspaceId: "project-id",
  });
  global.fetch = async (url) => {
    assert.equal(url, "http://127.0.0.1:18765/v1/local/projects");
    return {
      ok: true,
      json: async () => ({
        data: [
          { slug: "p", name: "Project", token: "do-not-expose", directory },
        ],
      }),
    };
  };
  const config = new Config(configDir);
  config.addAgent({ name: "other", type: "codex", path: root });
  config.addNetwork({
    id: "other-id",
    slug: "other-project",
    token: "other-secret",
    endpoint: "http://127.0.0.1:18765",
  });
  config.setAgentNetwork("other", "other-project");
  await execute("enable", {
    project: {
      slug: "p",
      directory: "/untrusted-renderer-cwd",
      token: "untrusted",
    },
    types: ["codex"],
  });
  const saved = new Config(configDir);
  assert.equal(saved.getAgent("codex-p").path, directory);
  assert.equal(saved.getAgent("other").network, "other-project");
  const status = await execute("status", { slug: "p" });
  assert.equal(status.defaultDirectory, path.join(os.homedir(), ".teams"));
  assert.equal(
    status.agents.find((a) => a.type === "codex").directory,
    directory,
  );
  assert.ok(!JSON.stringify(status).includes("do-not-expose"));
  await execute("disable", { project: { slug: "p" }, types: ["codex"] });
  assert.ok(!new Config(configDir).getAgent("codex-p").network);
  assert.equal(
    new Config(configDir).getAgent("other").network,
    "other-project",
  );
});

function setupDesktop(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oa-connect-agents-"));
  const configDir = path.join(root, "config"),
    directory = path.join(root, "project");
  fs.mkdirSync(directory);
  const previous = process.env.OPENAGENTS_DESKTOP_CONFIG;
  process.env.OPENAGENTS_DESKTOP_CONFIG = configDir;
  const health = AgentConnector.prototype.healthCheck;
  const metadata = WorkspaceClient.prototype.getWorkspaceMetadata,
    fetch = global.fetch;
  AgentConnector.prototype.healthCheck = (_type, opts) => ({
    installed: true,
    ready: true,
    binary: "/usr/bin/test-cli",
    auth_status: "ready",
  });
  WorkspaceClient.prototype.getWorkspaceMetadata = async () => ({
    workspaceId: "project-id",
  });
  global.fetch = async (url) => {
    assert.equal(url, "http://127.0.0.1:18765/v1/local/projects");
    return {
      ok: true,
      json: async () => ({
        data: [{ slug: "p", name: "P", directory, token: "project-secret" }],
      }),
    };
  };
  t.after(() => {
    AgentConnector.prototype.healthCheck = health;
    WorkspaceClient.prototype.getWorkspaceMetadata = metadata;
    global.fetch = fetch;
    if (previous === undefined) delete process.env.OPENAGENTS_DESKTOP_CONFIG;
    else process.env.OPENAGENTS_DESKTOP_CONFIG = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    configDir,
    directory,
    project: { slug: "p" },
    connector: new AgentConnector({
      configDir,
      workspaceEndpoint: "http://127.0.0.1:18765",
      registryUrl: "http://127.0.0.1:18765/v1/agent-registry",
    }),
  };
}

test("Connect Agents includes every bundled runtime adapter, beyond the original four", async (t) => {
  const f = setupDesktop(t);
  const { entries, fieldsFor } = require("../src/desktop-bridge.cjs");
  const types = entries(f.connector).map((e) => e.name);
  assert.ok(types.length > 20);
  for (const type of [
    "hermes",
    "cursor",
    "aider",
    "goose",
    "qwen-code",
    "kiro",
    "codearts",
    "codebuddy",
    "qoder-cn",
  ])
    assert.ok(types.includes(type), type);
  assert.ok(
    fieldsFor(f.connector, "claude").some(
      (f) => f.name === "ANTHROPIC_API_KEY",
    ),
  );
  assert.ok(
    fieldsFor(f.connector, "gemini").some((f) => f.name === "GEMINI_API_KEY"),
  );
  assert.deepEqual(
    fieldsFor(f.connector, "codearts")
      .filter((f) => f.required)
      .map((f) => f.name)
      .sort(),
    ["CODEARTS_CLI_AK", "CODEARTS_CLI_SK"],
  );
});

test("specialized credentials save to the project instance without exposing saved keys", async (t) => {
  const f = setupDesktop(t),
    name = "huawei-p";
  await execute("configure", {
    project: f.project,
    type: "codearts",
    name,
    authMode: "key",
    values: {
      CODEARTS_CLI_AK: "access-key-test",
      CODEARTS_CLI_SK: "secret-key-test",
    },
    enabled: false,
  });
  const config = new Config(f.configDir);
  assert.equal(config.getAgent(name).path, f.directory);
  assert.ok(!config.getAgent(name).network);
  const detail = await execute("detail", {
    project: f.project,
    type: "codearts",
    name,
  });
  assert.deepEqual(detail.savedFields.sort(), [
    "CODEARTS_CLI_AK",
    "CODEARTS_CLI_SK",
  ]);
  assert.ok(!JSON.stringify(detail).includes("secret-key-test"));
  await execute("configure", {
    project: f.project,
    type: "codearts",
    name,
    authMode: "key",
    values: {
      CODEARTS_CLI_AK: "",
      CODEARTS_CLI_SK: "",
      CODEARTS_MODEL: "huawei/model",
    },
    enabled: true,
  });
  const saved = new Config(f.configDir).getAgent(name);
  assert.equal(saved.env.CODEARTS_CLI_SK, "secret-key-test");
  assert.equal(saved.network, "p");
  assert.equal(new Config(f.configDir).getAgents().length, 1);
});

test("switching an instance to CLI login clears its key and endpoint while preserving model selection", async (t) => {
  const f = setupDesktop(t);
  const { environmentFor } = require("../src/desktop-bridge.cjs");
  const entry = f.connector.registry.getEntry("codex");
  const existing = {
    env: {
      OPENAI_API_KEY: "old-key",
      OPENAI_BASE_URL: "https://relay.example/v1",
      CODEX_MODEL: "custom-model",
    },
  };
  const cli = environmentFor(
    f.connector,
    entry,
    { authMode: "cli", values: { CODEX_MODEL: "account-model" } },
    existing,
  );
  assert.equal(cli.OPENAGENTS_AUTH_MODE, "cli_login");
  assert.equal(cli.OPENAI_API_KEY, undefined);
  assert.equal(cli.OPENAI_BASE_URL, undefined);
  assert.equal(cli.CODEX_MODEL, "account-model");
  assert.equal(existing.env.OPENAI_API_KEY, "old-key");
});

test("configured keyed agents can be re-enabled without silently switching to CLI authentication", async (t) => {
  const f = setupDesktop(t);
  let checked;
  const config = new Config(f.configDir);
  config.addAgent({
    name: "deepseek-p",
    type: "deepseek",
    path: f.directory,
    env: { DEEPSEEK_API_KEY: "test-key" },
  });
  config.updateAgent("deepseek-p", { desktop_project: "p" });
  AgentConnector.prototype.healthCheck = (type, opts) => {
    checked = { type, ...opts };
    return { installed: true, ready: true };
  };
  await execute("enable", { project: f.project, types: ["deepseek"] });
  assert.equal(checked.cliLogin, false);
  assert.equal(checked.agentEnv.DEEPSEEK_API_KEY, "test-key");
  assert.equal(
    new Config(f.configDir).getAgent("deepseek-p").env.OPENAGENTS_AUTH_MODE,
    undefined,
  );
});

test("configuration rejects foreign instances, unknown env fields and model endpoints in platform fields", async (t) => {
  const f = setupDesktop(t);
  new Config(f.configDir).addAgent({
    name: "elsewhere",
    type: "codex",
    path: f.directory,
  });
  await assert.rejects(
    execute("detail", { project: f.project, type: "codex", name: "elsewhere" }),
    /其他/,
  );
  await assert.rejects(
    execute("configure", {
      project: f.project,
      type: "aider",
      name: "aider-p",
      authMode: "key",
      values: { NODE_OPTIONS: "--require evil.js" },
    }),
    /不支持的配置/,
  );
  await assert.rejects(
    execute("configure", {
      project: f.project,
      type: "codebuddy",
      name: "cb-p",
      authMode: "key",
      values: { CODEBUDDY_BASE_URL: "https://api.openai.com/v1" },
    }),
    /模型 API/,
  );
  assert.equal(new Config(f.configDir).getAgent("cb-p"), null);
});

test("model discovery can run before choosing a required model, but saving still validates it", async (t) => {
  const f = setupDesktop(t);
  const { environmentFor } = require("../src/desktop-bridge.cjs");
  const entry = f.connector.registry.getEntry("opencode");
  const payload = {
    authMode: "key",
    values: {
      LLM_API_KEY: "test-key",
      LLM_BASE_URL: "https://relay.example/v1",
    },
  };
  assert.doesNotThrow(() =>
    environmentFor(f.connector, entry, payload, null, { skipModel: true }),
  );
  assert.throws(
    () => environmentFor(f.connector, entry, payload, null),
    /LLM_MODEL/,
  );
  const qwenModels = await execute("models", {
    project: f.project,
    type: "qwen-code",
    authMode: "key",
    values: {},
  });
  assert.equal(qwenModels.source, "catalog");
  assert.ok(qwenModels.models.some((m) => m.id === "qwen3.8-flash"));

  const deepseekModels = await execute("models", {
    project: f.project,
    type: "deepseek",
    authMode: "key",
    values: {},
  });
  assert.equal(deepseekModels.source, "catalog");
  assert.ok(deepseekModels.models.some((m) => m.id === "deepseek-v4-flash"));
});
