"use strict";
const { agentCredentials } = require("./desktop-credentials.cjs");
const PROVIDERS = {
  openai: {
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    key: "OPENAI_API_KEY",
  },
  anthropic: {
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com",
    key: "ANTHROPIC_API_KEY",
  },
  deepseek: {
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    key: "DEEPSEEK_API_KEY",
  },
  openrouter: {
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    key: "OPENROUTER_API_KEY",
  },
  google: {
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com",
    key: "GEMINI_API_KEY",
  },
};
// Never guess a destination for a platform token or an ambiguous provider key.
function modelConnection(type, env) {
  const endpoint = agentCredentials(type).endpoint;
  if (endpoint === "platform" || endpoint === "none") return null;
  const direct = {
    claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "anthropic"],
    codex: ["OPENAI_API_KEY", "OPENAI_BASE_URL", "openai"],
    gemini: ["GEMINI_API_KEY", "GOOGLE_GEMINI_BASE_URL", "google"],
    antigravity: ["GEMINI_API_KEY", "GOOGLE_GEMINI_BASE_URL", "google"],
    kimi: [
      "KIMI_API_KEY",
      "KIMI_BASE_URL",
      "openai",
      "https://api.moonshot.ai/v1",
    ],
    deepseek: ["DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL", "deepseek"],
    "mimo-code": [
      "LLM_API_KEY",
      "LLM_BASE_URL",
      "openai",
      "https://api.xiaomimimo.com/v1",
    ],
    "qwen-code": [
      "LLM_API_KEY",
      "LLM_BASE_URL",
      "openai",
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    ],
  }[type];
  if (direct) {
    const [keyName, baseName, provider, defaultBase] = direct;
    const route = {
      ...PROVIDERS[provider],
      apiKey: env[keyName],
      baseUrl: env[baseName] || defaultBase || PROVIDERS[provider].baseUrl,
    };
    if (type === "deepseek") {
      Object.assign(
        route,
        require("./adapters/deepseek-runtime").dshModelsEndpoint(
          env.DEEPSEEK_BASE_URL,
        ),
      );
    }
    return route.apiKey ? route : null;
  }
  if (["opencode", "openclaw", "hermes"].includes(type))
    return env.LLM_API_KEY
      ? {
          apiKey: env.LLM_API_KEY,
          baseUrl: env.LLM_BASE_URL || "https://api.openai.com/v1",
          protocol: "openai",
        }
      : null;
  if (type === "mini-swe-agent") {
    const provider = String(env.MSWEA_MODEL_NAME || "").split("/")[0];
    const p = PROVIDERS[provider];
    if (!p) return null;
    const baseName = {
      openai: "OPENAI_BASE_URL",
      anthropic: "ANTHROPIC_BASE_URL",
      deepseek: "DEEPSEEK_API_BASE",
    }[provider];
    return env[p.key]
      ? { ...p, apiKey: env[p.key], baseUrl: env[baseName] || p.baseUrl }
      : null;
  }
  const fields = {
    pi: ["PI_PROVIDER", "PI_API_KEY", "PI_BASE_URL"],
    aider: ["AIDER_PROVIDER", "LLM_API_KEY", "LLM_BASE_URL"],
    goose: [
      "GOOSE_PROVIDER",
      "GOOSE_PROVIDER__API_KEY",
      "GOOSE_PROVIDER__HOST",
    ],
    openworker: [
      "OPENWORKER_PROVIDER",
      "OPENWORKER_API_KEY",
      "OPENWORKER_BASE_URL",
    ],
  }[type];
  if (!fields) return null;
  const [providerName, keyName, baseName] = fields;
  let provider = env[providerName] || "";
  if (type === "aider" && (!provider || provider === "auto"))
    provider = String(env.AIDER_MODEL || "").split("/")[0];
  if (provider === "gemini") provider = "google";
  const p = PROVIDERS[provider];
  if (!p && !["custom", "openai-compatible"].includes(provider)) return null;
  if (!p && !env[baseName]) return null;
  const apiKey = env[keyName] || (p && env[p.key]);
  if (!apiKey) return null;
  const protocol =
    type === "pi" && env.PI_API_FORMAT === "anthropic-messages"
      ? "anthropic"
      : p?.protocol || "openai";
  return { apiKey, baseUrl: env[baseName] || p.baseUrl, protocol };
}
async function modelsFor(connector, type, env) {
  const { isCliLogin } = require("./env");
  const route = isCliLogin(env) ? null : modelConnection(type, env);
  if (!route) {
    const result = await connector.listCliModels(type, { agentEnv: env });
    return {
      models: result.models || [],
      source: result.models?.length ? "cli" : "none",
    };
  }
  let models;
  if (route.protocol === "gemini") {
    const url = new URL(
      route.baseUrl.replace(/\/+$/, "").replace(/\/v1beta$/, "") +
        "/v1beta/models",
    );
    const response = await fetch(url, {
      headers: { "x-goog-api-key": route.apiKey },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`模型目录请求失败（${response.status}）`);
    const result = await response.json();
    models = (result.models || [])
      .filter((m) => typeof m.name === "string")
      .slice(0, 100)
      .map((m) => ({
        id: m.name.replace(/^models\//, ""),
        label: m.displayName || m.name,
      }));
  } else {
    const { listEndpointModels } = require("./model-list");
    const result = await listEndpointModels(route);
    if (result.error)
      throw new Error("无法读取模型目录，请检查 API Key、端点与网络连接");
    models = result.models;
  }
  return {
    models: models.filter((m) => !JSON.stringify(m).includes(route.apiKey)),
    source: "api",
  };
}
module.exports = { modelConnection, modelsFor };
