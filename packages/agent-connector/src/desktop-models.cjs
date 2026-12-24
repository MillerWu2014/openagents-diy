"use strict";
const fs = require("fs");
const path = require("path");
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
  kimi: {
    protocol: "openai",
    baseUrl: "https://api.moonshot.ai/v1",
    key: "MOONSHOT_API_KEY",
  },
  qwen: {
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    key: "DASHSCOPE_API_KEY",
  },
  xai: {
    protocol: "openai",
    baseUrl: "https://api.x.ai/v1",
    key: "XAI_API_KEY",
  },
  mistral: {
    protocol: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    key: "MISTRAL_API_KEY",
  },
  together: {
    protocol: "openai",
    baseUrl: "https://api.together.xyz/v1",
    key: "TOGETHER_API_KEY",
  },
  fireworks: {
    protocol: "openai",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    key: "FIREWORKS_API_KEY",
  },
  minimax: {
    protocol: "openai",
    baseUrl: "https://api.minimax.io/v1",
    key: "MINIMAX_API_KEY",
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
    const apiKey =
      type === "kimi"
        ? env.KIMI_API_KEY || env.MOONSHOT_API_KEY
        : env[keyName];
    const route = {
      ...PROVIDERS[provider],
      apiKey,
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
function normalizeCatalogModels(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Map();
  for (const m of list) {
    const id = String(
      typeof m === "string" ? m : (m && m.id) || "",
    ).trim();
    if (!id || seen.has(id)) continue;
    const label =
      m && typeof m === "object" && typeof m.label === "string" && m.label.trim()
        ? m.label.trim()
        : id;
    seen.set(id, { id, label });
  }
  return [...seen.values()];
}

function loadProviderCatalog(provider) {
  const safe = String(provider || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(safe)) return [];
  const candidates = [
    path.join(__dirname, "..", "..", "..", "cloud_providers", `${safe}.json`),
    path.join(
      __dirname,
      "..",
      "..",
      "..",
      "workspace",
      "backend",
      "cloud_providers",
      `${safe}.json`,
    ),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      const models = normalizeCatalogModels(data && data.models);
      if (models.length) return models;
    } catch {}
  }
  return [];
}

function registryEntryFor(connector, type) {
  const entry = connector?.registry?.getEntry?.(type);
  if (entry) return entry;
  try {
    const bundled = require("../registry.json");
    if (Array.isArray(bundled)) return bundled.find((e) => e.name === type) || null;
  } catch {}
  return null;
}

function catalogModelsFor(connector, type, env = {}) {
  const entry = registryEntryFor(connector, type);
  if (entry) {
    if (Array.isArray(entry.models) && entry.models.length) {
      return normalizeCatalogModels(entry.models);
    }
    if (entry.models && typeof entry.models === "object" && entry.models.provider) {
      const models = loadProviderCatalog(entry.models.provider);
      if (models.length) return models;
    }
  }
  const providerField = {
    openworker: "OPENWORKER_PROVIDER",
    pi: "PI_PROVIDER",
    aider: "AIDER_PROVIDER",
    goose: "GOOSE_PROVIDER",
  }[type];
  if (providerField) {
    let provider = String(env[providerField] || "").trim().toLowerCase();
    if (!provider && type === "openworker") provider = "openai";
    if (provider === "gemini") provider = "google";
    if (provider === "openai-codex") provider = "openai";
    if (provider === "kimi") return catalogModelsFor(connector, "kimi", {});
    if (provider === "qwen") return catalogModelsFor(connector, "qwen-code", {});
    if (provider) {
      const models = loadProviderCatalog(provider);
      if (models.length) return models;
    }
  }
  return [];
}

function usesCustomBaseUrl(connector, type, env = {}) {
  const baseFields = {
    claude: ["ANTHROPIC_BASE_URL", "https://api.anthropic.com"],
    codex: ["OPENAI_BASE_URL", "https://api.openai.com/v1"],
    gemini: ["GOOGLE_GEMINI_BASE_URL", "https://generativelanguage.googleapis.com"],
    antigravity: ["GOOGLE_GEMINI_BASE_URL", "https://generativelanguage.googleapis.com"],
    kimi: ["KIMI_BASE_URL", "https://api.moonshot.ai/v1"],
    deepseek: ["DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1"],
    "mimo-code": ["LLM_BASE_URL", "https://api.xiaomimimo.com/v1"],
    "qwen-code": ["LLM_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1"],
    opencode: ["LLM_BASE_URL", "https://api.openai.com/v1"],
    openclaw: ["LLM_BASE_URL", "https://api.openai.com/v1"],
    hermes: ["LLM_BASE_URL", ""],
    pi: ["PI_BASE_URL", ""],
    aider: ["LLM_BASE_URL", ""],
    goose: ["GOOSE_PROVIDER__HOST", ""],
    openworker: ["OPENWORKER_BASE_URL", ""],
  }[type];
  if (!baseFields) return false;
  const [name, defaultBase] = baseFields;
  const actual = String(env[name] || "").trim().replace(/\/+$/, "");
  if (!actual) return false;
  const fallback = String(defaultBase || "").trim().replace(/\/+$/, "");
  if (fallback && actual.toLowerCase() === fallback.toLowerCase()) return false;
  const entry = registryEntryFor(connector, type);
  const field = (entry?.env_config || []).find((f) => f.name === name);
  const fieldDefault = String(field?.default || "").trim().replace(/\/+$/, "");
  if (fieldDefault && actual.toLowerCase() === fieldDefault.toLowerCase()) return false;
  return true;
}

async function modelsFor(connector, type, env) {
  const { isCliLogin } = require("./env");
  const cliLogin = isCliLogin(env);
  const route = cliLogin ? null : modelConnection(type, env);
  if (!route) {
    const result = await connector.listCliModels(type, {
      agentEnv: env,
      maxModels: 500,
    });
    if (result?.models?.length) {
      return {
        models: result.models,
        source: "cli",
      };
    }
    if (cliLogin || !usesCustomBaseUrl(connector, type, env)) {
      const catalog = catalogModelsFor(connector, type, env);
      if (catalog.length) {
        return {
          models: catalog,
          source: "catalog",
        };
      }
    }
    return {
      models: [],
      source: "none",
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
module.exports = { modelConnection, modelsFor, catalogModelsFor };
