import { useI18n } from "./i18n";
import { ConnectAgents } from "./ConnectAgents";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ChevronRight,
  Copy,
  FolderOpen,
  Globe,
  Laptop,
  Loader2,
  Plus,
} from "lucide-react";
import {
  chooseDirectory,
  local,
  native,
  nativeAvailable,
  parseInvite,
  inviteRequest,
  type Project,
  type DeviceStatus,
} from "./api";
import type { CloudAgentConfig, WorkspaceAgent } from "../lib/types";
import type { Client, Run } from "./model";
import { IconButton, Toggle, Modal } from "./components";
export function ProjectModal({
  convert,
  project,
  device,
  busy,
  run,
  onClose,
  onSaved,
}: {
  convert: boolean;
  project?: Project;
  device: DeviceStatus | null;
  busy: boolean;
  run: Run;
  onClose: () => void;
  onSaved: (p: Project, enabled: string[]) => Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(
    convert ? (project?.name === "Project" ? "" : project?.name || "") : "",
  );
  const [directory, setDirectory] = useState("");
  const [enabled, setEnabled] = useState<string[]>(
    device?.agents.filter((a) => a.ready).map((a) => a.type) || [],
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const resolvedDirectory = nativeAvailable()
        ? await native<string>("resolve_directory", { path: directory })
        : directory;
      const p =
        convert && project
          ? await local<Project>(`/projects/${project.slug}`, "PATCH", {
              directory: resolvedDirectory,
              name,
            })
          : await local<Project>("/projects", "POST", {
              name,
              directory: resolvedDirectory,
            });
      await onSaved(p, enabled);
    });
  };
  return (
    <Modal
      title={convert ? t("将对话转为项目") : t("新建本地项目")}
      subtitle={
        convert
          ? t("保留当前会话及全部消息，绑定目录后继续工作。")
          : t("绑定本地工作目录，一步进入协作。")
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-content">
        <label>
          {" " + t("项目名称") + " "}
          <input
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("例如：openagents-diy")}
          />
        </label>
        <label>
          {" " + t("本地工作目录") + " "}
          <div className="directory-input">
            <input
              required
              value={directory}
              onChange={(e) => setDirectory(e.target.value)}
              placeholder="/Users/…/Workspace/project"
            />
            <button
              type="button"
              title={t("选择文件夹")}
              onClick={() =>
                void run(async () => {
                  const p = await chooseDirectory();
                  if (p) {
                    setDirectory(p);
                    if (!name) setName(p.split("/").pop() || "");
                  }
                })
              }
            >
              <FolderOpen size={16} />
            </button>
          </div>
          <small>{t("被授权的本机智能体将以该目录作为工作路径。")}</small>
        </label>
        <div className="field-heading">
          {" " + t("启用本机智能体")}{" "}
          <small>
            {device
              ? t("已检测到 {0} 个 CLI", {
                  "0": device.agents.filter((a) => a.installed).length,
                })
              : t("请在桌面应用中检测")}
          </small>
        </div>
        <p className="muted">
          {" " +
            t(
              "下方列出已安装的本机智能体。创建项目后，可在「项目配置」中安装、授权或接入更多类型。",
            ) +
            " "}
        </p>
        <div className="agent-checks">
          {device?.agents
            .filter((a) => a.installed)
            .map((a) => (
              <label key={a.type}>
                <input
                  type="checkbox"
                  checked={enabled.includes(a.type)}
                  onChange={(e) =>
                    setEnabled((s) =>
                      e.target.checked
                        ? [...s, a.type]
                        : s.filter((t) => t !== a.type),
                    )
                  }
                />
                {a.label}
                <small>{a.ready ? t("已授权") : t("待授权或配置")}</small>
              </label>
            ))}
        </div>
        <footer>
          <button type="button" className="secondary-button" onClick={onClose}>
            {" " + t("取消") + " "}
          </button>
          <button
            className="primary-button"
            disabled={busy || !name.trim() || !directory.trim()}
          >
            {busy && <Loader2 className="spin" size={14} />}
            {convert ? t("绑定目录并继续") : t("创建并进入工作台")}
            <ChevronRight size={15} />
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function ProjectIdentity({
  project,
  busy,
  run,
  onSaved,
  onConvert,
}: {
  project?: Project;
  busy: boolean;
  run: Run;
  onSaved: (project: Project) => Promise<void>;
  onConvert: () => void;
}) {
  const { t } = useI18n();
  const remote = !!project?.endpoint;
  const [name, setName] = useState(project?.name || "");
  const [directory, setDirectory] = useState(project?.directory || "");
  useEffect(() => {
    setName(project?.name || "");
    setDirectory(project?.directory || "");
  }, [project?.slug, project?.endpoint, project?.name, project?.directory]);
  if (!project) return null;
  if (!project.directory && !remote)
    return (
      <div className="project-config">
        <p className="muted">{t("绑定目录后，智能体在该目录中工作。")}</p>
        <button type="button" className="secondary-button" onClick={onConvert}>
          <FolderOpen size={15} />
          {" " + t("转为项目") + " "}
        </button>
      </div>
    );
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (remote) return;
    void run(async () => {
      const resolvedDirectory = nativeAvailable()
        ? await native<string>("resolve_directory", { path: directory })
        : directory;
      const saved = await local<Project>(`/projects/${project.slug}`, "PATCH", {
        directory: resolvedDirectory,
        name: name.trim(),
      });
      await onSaved(saved);
    });
  };
  return (
    <form className="project-config" onSubmit={save}>
      {remote && (
        <p className="muted">
          {t("此项目在另一台电脑上，名称和目录只可查看。")}
        </p>
      )}
      <label>
        {" " + t("项目名称") + " "}
        <input
          required
          maxLength={80}
          value={remote ? project.name : name}
          disabled={remote}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {" " + t("本地工作目录") + " "}
        <div className="directory-input">
          <input
            required
            value={remote ? project.directory : directory}
            disabled={remote}
            onChange={(e) => setDirectory(e.target.value)}
            placeholder="/Users/…/Workspace/project"
          />
          {!remote && (
            <button
              type="button"
              title={t("选择文件夹")}
              onClick={() =>
                void run(async () => {
                  const picked = await chooseDirectory();
                  if (picked) setDirectory(picked);
                })
              }
            >
              <FolderOpen size={16} />
            </button>
          )}
        </div>
        {!remote && (
          <small>{t("被授权的本机智能体将以该目录作为工作路径。")}</small>
        )}
      </label>
      {!remote && (
        <button
          className="primary-button"
          disabled={busy || !name.trim() || !directory.trim()}
        >
          {busy && <Loader2 size={14} className="spin" />}
          {" " + t("保存项目配置") + " "}
        </button>
      )}
    </form>
  );
}
export function AgentsDrawer({
  project,
  client,
  busy,
  run,
  onClose,
  onPair,
  onRefresh,
  onSaved,
  onConvert,
}: {
  project?: Project;
  client: Client | null;
  busy: boolean;
  run: Run;
  onClose: () => void;
  onPair: () => void;
  onRefresh: () => Promise<void>;
  onSaved: (project: Project) => Promise<void>;
  onConvert: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState("local"),
    [cloud, setCloud] = useState<CloudAgentConfig[]>([]);
  const [provider, setProvider] = useState("openai"),
    [model, setModel] = useState(""),
    [key, setKey] = useState(""),
    [base, setBase] = useState("");
  const refresh = useCallback(async () => {
    if (client) setCloud(await client.listCloudAgents());
  }, [client]);
  useEffect(() => {
    void run(refresh);
  }, [refresh]);
  return (
    <Modal
      title={t("项目配置")}
      subtitle={t("查看并修改名称、工作目录和已接入的智能体。")}
      drawer
      onClose={onClose}
    >
      <ProjectIdentity
        project={project}
        busy={busy}
        run={run}
        onSaved={onSaved}
        onConvert={onConvert}
      />
      <div className="drawer-tabs">
        <button
          className={tab === "local" ? "active" : ""}
          onClick={() => setTab("local")}
        >
          <Laptop size={16} />
          {" " + t("本机智能体") + " "}
        </button>
        <button
          className={tab === "cloud" ? "active" : ""}
          onClick={() => setTab("cloud")}
        >
          <Globe size={16} />
          {" " + t("云端 API Key") + " "}
        </button>
      </div>
      <div className="drawer-content">
        {tab === "local" ? (
          <>
            <ConnectAgents
              project={project}
              client={client}
              onRefresh={onRefresh}
            />
            <div className="pair-prompt">
              <Laptop size={20} />
              <div>
                <strong>{t("接入其他电脑的执行能力")}</strong>
                <p>{t("远程设备配对与加入会话分别授权。")}</p>
              </div>
              <button
                className="subtle-button"
                disabled={!!project?.endpoint}
                onClick={onPair}
              >
                {" " + t("配对设备") + " "}
                <ChevronRight size={14} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="field-heading">
              {" " + t("已配置云端模型")}
              <small>
                {cloud.length}
                {" " + t("个")}
              </small>
            </div>
            {cloud.map((a) => (
              <div className="agent-row" key={a.agentName}>
                <div className="agent-icon">
                  <Globe size={21} />
                </div>
                <div>
                  <h3>{a.model}</h3>
                  <small>
                    @{a.agentName} · {a.apiKeyMasked}
                  </small>
                </div>
                <Toggle
                  label={t("启用 {0}", { "0": a.agentName })}
                  checked={a.status === "active"}
                  disabled={busy}
                  onChange={(enabled) =>
                    void run(async () => {
                      await client!.updateCloudAgent(a.agentName, {
                        status: enabled ? "active" : "paused",
                      });
                      await refresh();
                    })
                  }
                />
              </div>
            ))}
            <form
              className="cloud-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!client) return;
                void run(async () => {
                  const agentName = model
                    .replace(/[^a-zA-Z0-9_-]/g, "-")
                    .slice(0, 48);
                  const probe = await client.modelProbe({
                    provider: base
                      ? provider === "anthropic"
                        ? "custom-anthropic"
                        : "custom"
                      : provider,
                    model,
                    apiKey: key,
                    baseUrl: base || undefined,
                  });
                  if (!probe.ok)
                    throw new Error(
                      probe.error ||
                        t("模型验证失败，请检查 API Key、模型 ID 和地址"),
                    );
                  await client.addCloudAgent({
                    agentName,
                    provider: base
                      ? provider === "anthropic"
                        ? "custom-anthropic"
                        : "custom"
                      : provider,
                    model,
                    apiKey: key,
                    baseUrl: base || undefined,
                  });
                  setKey("");
                  setModel("");
                  await refresh();
                });
              }}
            >
              <h3>{t("接入新云端模型")}</h3>
              <label>
                {" " + t("提供商") + " "}
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                >
                  <option value="openai">{t("OpenAI 兼容")}</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="google">Google Gemini</option>
                </select>
              </label>
              <label>
                {" " + t("模型 ID") + " "}
                <input
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={t("例如 gpt-4o")}
                />
              </label>
              <label>
                API Key
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={t("输入模型提供商的 API Key")}
                />
              </label>
              <label>
                {" " + t("API 地址（可选）") + " "}
                <input
                  type="url"
                  value={base}
                  onChange={(e) => setBase(e.target.value)}
                  placeholder="https://api.example.com/v1"
                />
              </label>
              <button className="primary-button" disabled={!client || busy}>
                <Plus size={15} />
                {" " + t("验证并添加到当前项目") + " "}
              </button>
              <small>
                {t("由本地 FastAPI 代理请求，密钥不会写入浏览器存储。")}
              </small>
            </form>
          </>
        )}
      </div>
    </Modal>
  );
}
export function SettingsModal({
  project,
  client,
  apiOnline,
  device,
  theme,
  setTheme,
  displayName,
  setDisplayName,
  busy,
  run,
  onClose,
  notice,
  onConnector,
}: {
  project?: Project;
  client: Client | null;
  apiOnline: boolean;
  device: DeviceStatus | null;
  theme: string;
  setTheme: (s: string) => void;
  displayName: string;
  setDisplayName: (value: string) => void;
  busy: boolean;
  run: Run;
  onClose: () => void;
  notice: (s: string) => void;
  onConnector: (s: boolean) => Promise<void>;
}) {
  const { t, language, setLanguage } = useI18n();
  const [invite, setInvite] = useState(""),
    [autostart, setAutostart] = useState(false),
    [tray, setTray] = useState(false);
  useEffect(() => {
    if (nativeAvailable())
      void run(async () => {
        const { isEnabled } = await import("@tauri-apps/plugin-autostart");
        setAutostart(await isEnabled());
        const settings = await native<{
          minimizeToTray: boolean;
        }>("preferences");
        setTray(settings.minimizeToTray);
      });
  }, []);
  return (
    <Modal title={t("应用设置")} onClose={onClose}>
      <div className="settings-content">
        <section>
          <div className="field-heading">
            {" " + t("邀请加入当前项目会话") + " "}
            <button
              className="secondary-button"
              disabled={
                !client || busy || !project?.directory || !!project?.endpoint
              }
              onClick={() =>
                void run(async () => {
                  const result = await client!.createInvite("member");
                  setInvite(result.url);
                })
              }
            >
              <Plus size={14} />
              {" " + t("生成邀请码") + " "}
            </button>
          </div>
          <p className="muted">
            {" " + t("同局域网设备可加入项目会话，智能体仍在主机运行。") + " "}
          </p>
          {invite && (
            <div className="invite-code">
              <code>{invite}</code>
              <IconButton
                title={t("复制邀请")}
                onClick={() =>
                  void run(async () => {
                    await navigator.clipboard.writeText(invite);
                    notice(t("邀请已复制"));
                  })
                }
              >
                <Copy />
              </IconButton>
            </div>
          )}
        </section>
        <section>
          <h3>{t("本机连接器与服务")}</h3>
          <div className="setting-row">
            <div>
              <strong>{t("本地 API")}</strong>
              <small>{t("127.0.0.1:18765 · 项目与消息服务")}</small>
            </div>
            <span className={`state-label ${apiOnline ? "success" : ""}`}>
              {apiOnline ? t("可用") : t("未连接")}
            </span>
          </div>
          <div className="setting-row">
            <div>
              <strong>{t("运行本机智能体")}</strong>
              <small>{t("Agent Connector · 独立检测守护进程状态")}</small>
            </div>
            <Toggle
              label={t("运行本机连接器")}
              checked={!!device?.running}
              disabled={!nativeAvailable() || busy}
              onChange={(v) => void run(() => onConnector(v))}
            />
          </div>
        </section>
        <section>
          <h3>{t("界面与系统偏好")}</h3>
          <div className="setting-row">
            <div>
              <strong>{t("我的名字")}</strong>
              <small>{t("显示在你发出的消息上")}</small>
            </div>
            <input
              aria-label={t("我的名字")}
              value={displayName}
              placeholder={t("我")}
              maxLength={32}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="setting-row">
            <strong>{t("界面语言")}</strong>
            <select
              aria-label={t("界面语言")}
              value={language}
              onChange={(e) => setLanguage(e.target.value as "en" | "zh-CN")}
            >
              <option value="en">English</option>
              <option value="zh-CN">简体中文</option>
            </select>
          </div>
          <div className="setting-row">
            <div>
              <strong>{t("界面主题")}</strong>
              <small>{t("自动同步至所有项目视图")}</small>
            </div>
            <select
              aria-label={t("界面主题")}
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            >
              <option value="light">{t("浅色")}</option>
              <option value="dark">{t("深色")}</option>
              <option value="system">{t("跟随系统")}</option>
            </select>
          </div>
          <div className="setting-row">
            <strong>{t("开机时启动 AgentTeams")}</strong>
            <Toggle
              label={t("开机自启")}
              checked={autostart}
              disabled={!nativeAvailable() || busy}
              onChange={(v) =>
                void run(async () => {
                  const api = await import("@tauri-apps/plugin-autostart");
                  await (v ? api.enable() : api.disable());
                  setAutostart(v);
                })
              }
            />
          </div>
          <div className="setting-row">
            <strong>{t("关闭窗口时最小化到系统托盘")}</strong>
            <Toggle
              label={t("关闭时最小化到托盘")}
              checked={tray}
              disabled={!nativeAvailable() || busy}
              onChange={(v) =>
                void run(async () => {
                  await native("set_preferences", { minimizeToTray: v });
                  setTray(v);
                })
              }
            />
          </div>
        </section>
        <footer>
          <small>{t("更改自动保存")}</small>
          <button className="primary-button" onClick={onClose}>
            {" " + t("完成") + " "}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
export function PairModal({
  client,
  busy,
  run,
  onClose,
}: {
  client: Client | null;
  busy: boolean;
  run: Run;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  return (
    <Modal
      title={t("配对远程算力设备")}
      subtitle={t("将另一台电脑上的 CLI 接入当前项目执行任务。")}
      onClose={onClose}
    >
      <div className="form-content">
        <p className="muted">
          {" " +
            t(
              "此流程授予设备执行能力，独立于项目会话邀请。请只配对你信任的电脑。",
            ) +
            " "}
        </p>
        <button
          className="primary-button"
          disabled={!client || busy}
          onClick={() =>
            void run(async () => {
              const result = await local<{
                code: string;
              }>("/pair", "POST", {
                slug: client!.currentWorkspaceId(),
              });
              setCode(result.code);
            })
          }
        >
          <Plus size={15} />
          {" " + t("生成设备配对码") + " "}
        </button>
        {code && (
          <>
            <div className="pair-code">{code}</div>
            <p className="muted">
              {" " +
                t(
                  "在远程电脑上使用 Agent Connector，指定本机局域网 API 地址后输入配对码。",
                ) +
                " "}
            </p>
            <code className="pair-command">
              agent-connector device connect {code}
              {" " + t("--endpoint http://主机局域网IP:18765") + " "}
            </code>
          </>
        )}
        <footer>
          <button className="secondary-button" onClick={onClose}>
            {" " + t("完成") + " "}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
export function RoutineModal({
  client,
  agents,
  session,
  busy,
  run,
  onClose,
  onSaved,
}: {
  client: Client;
  agents: WorkspaceAgent[];
  session: string;
  busy: boolean;
  run: Run;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(""),
    [message, setMessage] = useState(""),
    [hour, setHour] = useState("09:00"),
    [source, setSource] = useState(agents[0]?.agentName || "");
  return (
    <Modal
      title={t("新建定时任务")}
      subtitle={t("按本机时区运行，并在新会话中保留结果。")}
      onClose={onClose}
    >
      <form
        className="form-content"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const [h, m] = hour.split(":").map(Number);
            await client.createRoutine({
              name,
              message,
              source: `openagents:${source}`,
              source_channel: session || undefined,
              hour: h,
              minute: m,
            });
            onSaved();
          });
        }}
      >
        <label>
          {" " + t("任务名称") + " "}
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("例如：每日代码质量巡检")}
          />
        </label>
        <label>
          {" " + t("执行智能体") + " "}
          <select
            required
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="" disabled>
              {" " + t("选择智能体") + " "}
            </option>
            {agents.map((a) => (
              <option key={a.agentName} value={a.agentName}>
                {a.displayName || a.agentName}
              </option>
            ))}
          </select>
        </label>
        <label>
          {" " + t("任务指令") + " "}
          <textarea
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("@智能体 检查项目并汇报结果…")}
          />
        </label>
        <label>
          {" " + t("每天运行时间") + " "}
          <input
            required
            type="time"
            value={hour}
            onChange={(e) => setHour(e.target.value)}
          />
        </label>
        <footer>
          <button type="button" className="secondary-button" onClick={onClose}>
            {" " + t("取消") + " "}
          </button>
          <button className="primary-button" disabled={busy || !source}>
            {" " + t("创建任务") + " "}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
export function JoinModal({
  initialUrl,
  busy,
  run,
  onClose,
  onJoined,
}: {
  initialUrl: string;
  busy: boolean;
  run: Run;
  onClose: () => void;
  onJoined: (p: Project) => Promise<void>;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState(initialUrl),
    [name, setName] = useState(""),
    [info, setInfo] = useState<{
      workspaceName: string;
      role: string;
      status: string;
    } | null>(null);
  return (
    <Modal
      title={t("加入局域网项目会话")}
      subtitle={t("加入后可参与对话，执行仍由主机上的智能体完成。")}
      onClose={onClose}
    >
      <form
        className="form-content"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const invite = parseInvite(url);
            const result = await inviteRequest<{
              slug: string;
              workspaceName: string;
              memberToken: string;
            }>(invite.endpoint, invite.code, name.trim());
            const identity = await fetch(
              `${invite.endpoint}/v1/workspaces/${result.slug}/me`,
              { headers: { Authorization: `Bearer ${result.memberToken}` } },
            );
            const me = await identity.json();
            if (!identity.ok) throw new Error(t("无法验证会话成员身份"));
            await onJoined({
              slug: result.slug,
              name: result.workspaceName,
              token: "",
              directory: t("远程主机目录"),
              endpoint: invite.endpoint,
              bearer: result.memberToken,
              memberEmail: me.data.email,
            });
          });
        }}
      >
        <label>
          {" " + t("项目邀请链接") + " "}
          <input
            required
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setInfo(null);
            }}
            placeholder="agentteams://join?host=…"
          />
        </label>
        <button
          type="button"
          className="secondary-button"
          disabled={busy || !url.trim()}
          onClick={() =>
            void run(async () => {
              const invite = parseInvite(url);
              setInfo(await inviteRequest(invite.endpoint, invite.code));
            })
          }
        >
          {" " + t("查看邀请") + " "}
        </button>
        {info && (
          <>
            <div className="invite-code">
              <strong>{info.workspaceName}</strong>
              <small>
                {info.role} · {info.status}
              </small>
            </div>
            <label>
              {" " + t("你的显示名称") + " "}
              <input
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("在会话中显示的名字")}
              />
            </label>
            <p className="muted">
              {" " +
                t("此次操作仅加入会话。远程设备执行能力需要另行配对授权。") +
                " "}
            </p>
          </>
        )}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose}>
            {" " + t("取消") + " "}
          </button>
          <button
            className="primary-button"
            disabled={!info || !name.trim() || busy}
          >
            {" " + t("加入会话") + " "}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
