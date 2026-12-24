"use strict";
// Local Tauri bridge. Credential values travel on stdin, never in argv or status.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { AgentConnector, Daemon, adapters } = require("./index");
const {
  AUTH_MODE_KEY,
  CLI_LOGIN,
  isCliLogin,
  credentialKeys,
} = require("./env");
const {
  loginCommandOf,
  loginPlan,
  loginEnvFor,
  loginInstructions,
} = require("./agent-login");
const {
  credentialErrors,
  sortCredentialFields,
  agentCredentials,
} = require("./desktop-credentials.cjs");
const overrides = require("./desktop-auth-fields.json");
const ENDPOINT = "http://127.0.0.1:18765";
const ORDER = [
  "codex",
  "claude",
  "opencode",
  "hermes",
  "cursor",
  "deepseek",
  "openclaw",
  "gemini",
  "codebuddy",
  "antigravity",
  "pi",
  "kimi",
  "copilot",
  "cline",
  "aider",
  "goose",
  "amp",
  "codearts",
  "commandcode",
  "openworker",
];
function entries(connector) {
  return connector.registry
    .getCatalogSync()
    .filter((entry) => !entry.comingSoon && adapters.ADAPTER_MAP[entry.name]);
}
function entryFor(connector, type) {
  const entry = entries(connector).find((e) => e.name === type);
  if (!entry) throw new Error("此智能体没有可用的本机适配器");
  return entry;
}
function fieldsFor(connector, type) {
  const fields = [...(overrides[type] || connector.getEnvFields(type))];
  if (type === "codex" && !fields.some((f) => f.name === "CODEX_WIRE_API"))
    fields.push({
      name: "CODEX_WIRE_API",
      description: "自定义端点使用的 API 协议；留空沿用 CLI 默认值。",
      required: false,
      options: ["chat", "responses"],
    });
  return sortCredentialFields(fields.map((field) => ({ ...field })));
}
function ownsProject(agent, slug) {
  return (
    agent &&
    (agent.desktop_project === slug ||
      agent.network === slug ||
      agent.name === `${agent.type}-${slug}`)
  );
}
function instanceFor(connector, type, slug, name) {
  const configured = connector.config.getAgents();
  if (name) {
    const agent = configured.find((a) => a.name === name);
    if (agent && (agent.type !== type || !ownsProject(agent, slug)))
      throw new Error("该实例属于其他智能体或项目");
    return agent || null;
  }
  return (
    configured.find((a) => a.type === type && ownsProject(a, slug)) || null
  );
}
function healthFor(connector, type, agentEnv) {
  try {
    return connector.healthCheck(type, {
      cliLogin: isCliLogin(agentEnv),
      agentEnv,
    });
  } catch {
    return {
      installed: false,
      ready: false,
      reason: "detection_failed",
      message: "检测失败，请重试",
    };
  }
}
function daemonRunning(connector) {
  const pid = connector.getDaemonPid();
  if (pid)
    try {
      process.kill(pid, 0);
      return true;
    } catch {}
  return false;
}
function sanitizedHealth(health) {
  return {
    installed: !!health.installed,
    ready: !!health.ready,
    compatible: health.compatible ?? null,
    authStatus: health.auth_status || null,
    reason: health.reason || null,
    version: health.version || null,
    message: health.message || "",
  };
}
function statusRow(
  connector,
  entry,
  agent,
  running,
  defaultDirectory,
  detect = false,
) {
  const info = connector.installer.getInstallInfo(entry.name);
  // Full auth/version probes are reserved for installed/configured types.
  const health =
    info.installed || agent || detect
      ? healthFor(connector, entry.name, agent?.env)
      : { installed: false, ready: false };
  const live = connector.getDaemonStatus()?.agents?.[agent?.name];
  return {
    ...sanitizedHealth(health),
    type: entry.name,
    label: entry.label || entry.name,
    name: agent?.name || entry.name,
    enabled: !!agent?.network,
    configured: !!agent,
    status: running
      ? live?.state || live?.status || (agent?.network ? "等待连接" : "未启用")
      : "连接器未运行",
    directory: agent?.path || defaultDirectory,
  };
}
async function projectFor(payload) {
  const response = await fetch(`${ENDPOINT}/v1/local/projects`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("本地项目服务不可用");
  const rows = (await response.json()).data;
  const project = rows.find((p) => p.slug === payload.project?.slug);
  if (!project) throw new Error("项目不存在");
  const directory = project.directory || path.join(os.homedir(), ".teams");
  if (!project.directory) fs.mkdirSync(directory, { recursive: true });
  if (!fs.statSync(directory).isDirectory())
    throw new Error("工作路径不是目录");
  return { ...project, directory };
}
function environmentFor(
  connector,
  entry,
  payload,
  existing,
  { skipModel = false, skipRequired = false } = {},
) {
  const fields = fieldsFor(connector, entry.name),
    allowed = new Set(fields.map((f) => f.name));
  const supplied = payload.values || {};
  if (typeof supplied !== "object" || Array.isArray(supplied))
    throw new Error("配置格式无效");
  const result = { ...(existing?.env || {}) };
  for (const [name, value] of Object.entries(supplied)) {
    if (!allowed.has(name)) throw new Error(`不支持的配置字段：${name}`);
    if (
      typeof value !== "string" ||
      value.length > 65536 ||
      value.includes("\0")
    )
      throw new Error(`配置字段无效：${name}`);
    const field = fields.find((f) => f.name === name);
    // A blank masked password means keep the saved value; explicit clearing is separate.
    if (field.password && !value) continue;
    if (value) result[name] = value;
    else delete result[name];
  }
  for (const name of payload.clearFields || []) {
    if (!allowed.has(name)) throw new Error("无法清除此配置字段");
    delete result[name];
  }
  if (!["cli", "key"].includes(payload.authMode))
    throw new Error("请选择 CLI 授权或专用配置");
  const cli = payload.authMode === "cli";
  if (cli && !loginCommandOf(entry))
    throw new Error("此智能体不支持 CLI 账号授权");
  if (cli) {
    for (const name of credentialKeys(entry.name, connector.registry))
      delete result[name];
    for (const field of fields) if (field.password) delete result[field.name];
    result[AUTH_MODE_KEY] = CLI_LOGIN;
  } else delete result[AUTH_MODE_KEY];
  for (const field of fields) {
    if (
      !result[field.name] &&
      field.default !== undefined &&
      !(
        cli &&
        (field.password ||
          credentialKeys(entry.name, connector.registry).has(field.name))
      )
    )
      result[field.name] = String(field.default);
    const required = cli ? field.requiredWithLogin : field.required;
    if (
      !skipRequired &&
      required &&
      !(skipModel && /_MODEL(_NAME)?$/.test(field.name)) &&
      !String(result[field.name] || "").trim()
    )
      throw new Error(`请填写 ${field.name}`);
    if (
      result[field.name] &&
      field.options &&
      !field.options.includes(result[field.name])
    )
      throw new Error(`${field.name} 不在可选范围内`);
  }
  const errors = credentialErrors(entry.name, result);
  if (Object.keys(errors).length)
    throw new Error(
      "此地址是模型 API；该智能体的地址字段仅用于厂商平台或企业部署",
    );
  return result;
}
async function bind(connector, project, name) {
  const metadata = await connector.workspace.getWorkspaceMetadata(
    project.slug,
    project.token,
  );
  if (!metadata) throw new Error("无法读取项目");
  connector.config.addNetwork({
    id: metadata.workspaceId || metadata.id,
    slug: project.slug,
    name: project.name,
    token: project.token,
    endpoint: ENDPOINT,
  });
  connector.connectWorkspace(name, project.slug);
  connector.sendDaemonCommand("reload");
  connector.sendDaemonCommand(`start:${name}`);
}
async function execute(action, payload = {}) {
  if (action === "changes") {
    const project = await projectFor(payload);
    if (
      !payload.project.directory ||
      project.directory !== payload.project.directory
    )
      throw new Error("项目目录已变更，请刷新项目");
    return require("./desktop-changes.cjs").changes(project.directory, payload);
  }
  if (!process.env.OPENAGENTS_DESKTOP_CONFIG) require("./storage-home.cjs").migrateStorage();
  const connector = new AgentConnector({
    configDir:
      process.env.OPENAGENTS_DESKTOP_CONFIG ||
      path.join(os.homedir(), ".teams", "desktop-local"),
    workspaceEndpoint: ENDPOINT,
    registryUrl: `${ENDPOINT}/v1/agent-registry`,
  });
  if (action === "daemon") {
    const daemon = connector.createDaemon();
    if (Daemon.runningDaemonPid(daemon.config.configDir)) return;
    await daemon.start();
    return;
  }
  if (action === "daemon-status") return { running: daemonRunning(connector) };
  const defaultDirectory = path.join(os.homedir(), ".teams");
  if (action === "status" || action === "catalog") {
    const running = daemonRunning(connector),
      configured = connector.config.getAgents();
    const catalog = entries(connector);
    if (action === "catalog") {
      // Browsing the catalog does not execute every CLI's version/login command.
      const rows = catalog.map((entry) => ({
        type: entry.name,
        label: entry.label || entry.name,
        description: entry.description || "",
        tags: entry.tags || [],
        installed: connector.installer.getInstallInfo(entry.name).installed,
        loginCommand: loginCommandOf(entry),
        installable:
          !!entry.install?.[
            process.platform === "darwin"
              ? "macos"
              : process.platform === "win32"
                ? "windows"
                : "linux"
          ],
        collaboration: entry.support?.collaboration !== false,
      }));
      rows.sort(
        (a, b) =>
          (ORDER.indexOf(a.type) < 0 ? 999 : ORDER.indexOf(a.type)) -
            (ORDER.indexOf(b.type) < 0 ? 999 : ORDER.indexOf(b.type)) ||
          a.label.localeCompare(b.label),
      );
      return {
        entries: rows,
        instances: configured
          .filter((a) => ownsProject(a, payload.slug))
          .map((a) => ({
            ...statusRow(
              connector,
              entryFor(connector, a.type),
              a,
              running,
              defaultDirectory,
            ),
            displayName: a.display_name || a.name,
          })),
        defaultDirectory,
      };
    }
    return {
      running,
      hostname: os.hostname(),
      defaultDirectory,
      // Names currently bound to this project. Stale workspace members are not included.
      projectSlug: payload.slug || null,
      projectAgents: payload.slug
        ? configured
            .filter((agent) => agent.network && ownsProject(agent, payload.slug))
            .map((agent) => agent.name)
        : [],
      agents: catalog.map((entry) =>
        statusRow(
          connector,
          entry,
          configured.find(
            (a) => a.type === entry.name && ownsProject(a, payload.slug),
          ),
          running,
          defaultDirectory,
        ),
      ),
    };
  }
  if (action === "install") {
    const entry = entryFor(connector, payload.type);
    if (
      !entry.install?.[
        process.platform === "darwin"
          ? "macos"
          : process.platform === "win32"
            ? "windows"
            : "linux"
      ]
    )
      throw new Error("此智能体没有适用于当前系统的自动安装方式");
    const result = await connector.install(entry.name);
    if (!result.success)
      throw new Error(result.error || "安装失败，请查看该 CLI 的安装要求");
    return { ok: true };
  }
  if (
    ![
      "detail",
      "login-plan",
      "models",
      "probe",
      "configure",
      "enable",
      "disable",
      "rebind",
    ].includes(action)
  )
    throw new Error("Unsupported desktop action");
  const project = await projectFor(payload);
  if (action === "rebind") {
    for (const agent of connector.config
      .getAgents()
      .filter((a) => a.network === project.slug)) {
      connector.config.updateAgent(agent.name, { path: project.directory });
      connector.sendDaemonCommand(`restart:${agent.name}`);
    }
    return { ok: true };
  }
  if (
    action === "detail" ||
    action === "login-plan" ||
    action === "models" ||
    action === "probe" ||
    action === "configure"
  ) {
    const entry = entryFor(connector, payload.type),
      existing = instanceFor(connector, entry.name, project.slug, payload.name);
    const fields = fieldsFor(connector, entry.name);
    if (action === "detail") {
      const values = {},
        savedFields = [];
      for (const field of fields) {
        const value = existing?.env?.[field.name];
        if (value && field.password) savedFields.push(field.name);
        else if (value !== undefined) values[field.name] = String(value);
      }
      const login = loginCommandOf(entry);
      return {
        type: entry.name,
        label: entry.label || entry.name,
        fields,
        values,
        savedFields,
        name: existing?.name || `${entry.name}-${project.slug}`,
        sharedConfiguration: entry.name === "hermes",
        configured: !!existing,
        enabled: !!existing?.network,
        authMode: existing
          ? isCliLogin(existing.env)
            ? "cli"
            : "key"
          : login
            ? "cli"
            : "key",
        loginCommand: login,
        loginHints: loginInstructions(
          entry.name,
          loginEnvFor(entry.name, [existing?.env || {}]),
        ),
        health: sanitizedHealth(
          healthFor(
            connector,
            entry.name,
            existing?.env ||
              (login ? { [AUTH_MODE_KEY]: CLI_LOGIN } : undefined),
          ),
        ),
        cliHealth: login
          ? sanitizedHealth(
              healthFor(connector, entry.name, {
                ...(existing?.env || {}),
                [AUTH_MODE_KEY]: CLI_LOGIN,
              }),
            )
          : null,
        credentials: agentCredentials(entry.name),
        directory: project.directory,
      };
    }
    if (action === "login-plan") {
      const plan = loginPlan(entry, {
        env: { ...process.env, SSH_CONNECTION: "", SSH_TTY: "" },
      });
      if (!plan) throw new Error("此智能体使用配置字段接入，无 CLI 授权命令");
      const health = healthFor(connector, entry.name, existing?.env);
      if (!health.installed || !health.binary)
        throw new Error("请先安装智能体 CLI");
      return {
        binary: health.binary,
        args: plan.args,
        clearEnv: [...credentialKeys(entry.name, connector.registry)],
        env: loginEnvFor(entry.name, [
          payload.values || {},
          existing?.env || {},
        ]),
        directory: project.directory,
      };
    }
    const env = environmentFor(connector, entry, payload, existing, {
      skipModel: action === "models",
      skipRequired: action === "models",
    });
    if (action === "models") {
      try {
        return await require("./desktop-models.cjs").modelsFor(
          connector,
          entry.name,
          env,
        );
      } catch {
        throw new Error("无法读取模型目录，请检查授权、端点和网络连接");
      }
    }
    if (action === "probe") {
      let result;
      try {
        result = await connector.probeAgentType(entry.name, {
          agentEnv: env,
          workingDir: project.directory,
        });
      } catch {
        throw new Error("智能体连接测试失败，请检查授权或配置");
      }
      // Return only a verdict; upstream diagnostics can contain echoed credentials.
      return {
        ok: result.ok ?? null,
        code: result.code,
        method: result.method,
        message:
          result.ok === true
            ? result.method === "none"
              ? "静态检测通过"
              : "连接测试通过"
            : result.ok === null
              ? "此智能体需要在实际运行时确认授权"
              : "连接测试未通过，请检查授权、模型与配置后重试",
      };
    }
    const name =
      payload.name || existing?.name || `${entry.name}-${project.slug}`;
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(name))
      throw new Error(
        "实例名称仅支持字母、数字、短横线和下划线（最多 100 字符）",
      );
    const health = healthFor(connector, entry.name, env);
    if (payload.enabled && (!health.installed || health.compatible === false))
      throw new Error("请先安装兼容版本的 CLI");
    // An unverifiable sign-in is not a denial; it is confirmed on first execution.
    if (payload.enabled && !health.ready && health.auth_status !== "unknown")
      throw new Error("尚未完成授权或配置，请先授权或选择仅保存配置");
    if (!existing)
      connector.addAgent({
        name,
        type: entry.name,
        path: project.directory,
        env,
      });
    else {
      connector.config.updateAgent(name, { env, path: project.directory });
      connector._configureAgentNativeAuth(entry.name, env, name);
    }
    connector.config.updateAgent(name, { desktop_project: project.slug });
    if (payload.enabled) await bind(connector, project, name);
    else if (existing?.network) {
      connector.disconnectWorkspace(name);
      connector.sendDaemonCommand(`stop:${name}`);
    }
    return { ok: true, name, enabled: !!payload.enabled };
  }
  for (const type of payload.types || []) {
    const entry = entryFor(connector, type),
      existing = instanceFor(connector, type, project.slug, payload.name);
    const name = existing?.name || `${type}-${project.slug}`;
    if (action === "disable") {
      if (existing) {
        connector.disconnectWorkspace(name);
        connector.sendDaemonCommand(`stop:${name}`);
      }
      continue;
    }
    // Re-enabling a keyed agent must retain its selected authentication mode.
    const env =
      existing?.env ||
      (loginCommandOf(entry) ? { [AUTH_MODE_KEY]: CLI_LOGIN } : {});
    const health = healthFor(connector, type, env);
    if (
      !health.installed ||
      health.compatible === false ||
      (!health.ready && health.auth_status !== "unknown")
    )
      throw new Error(
        `${entry.label || type} 尚未完成安装或配置，请从 Connect Agents 配置接入`,
      );
    if (!existing)
      connector.addAgent({ name, type, path: project.directory, env });
    else connector.config.updateAgent(name, { path: project.directory });
    connector.config.updateAgent(name, { desktop_project: project.slug });
    await bind(connector, project, name);
  }
  return { ok: true };
}
if (require.main === module) {
  if (process.argv[2] === "daemon")
    execute("daemon").catch(() => {
      process.stderr.write("连接器启动失败");
      process.exitCode = 1;
    });
  else {
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      input += chunk;
    });
    process.stdin.on("end", async () => {
      try {
        const { action, payload } = JSON.parse(input);
        process.stdout.write(JSON.stringify(await execute(action, payload)));
      } catch (error) {
        process.stderr.write(error.message || "本机接入操作失败");
        process.exitCode = 1;
      }
    });
  }
}
module.exports = { execute, entries, fieldsFor, environmentFor };
