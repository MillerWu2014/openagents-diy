import { AgentIcon } from "./Brand";
import {
  connectionTestState,
  type ConnectionTestResult,
  type ConnectionTestState,
} from "./connection-test";
import { useI18n } from "./i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Loader2,
  Info,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Terminal,
  X,
  CircleCheck,
  CircleX,
  CircleAlert,
} from "lucide-react";
import { native, nativeAvailable, type Project } from "./api";
import type { Client } from "./model";
import { Empty, IconButton, Toggle } from "./components";
import {
  agentModelOptions,
  type AgentModel,
  type AgentField,
  filterAgents,
  initialAgentValues,
  requiredAgentField,
  visibleAgentFields,
  type AgentCatalog,
  type AgentDetail,
  type AgentFilter,
} from "./connect-agents";
export function ConnectAgents({
  project,
  client,
  onRefresh,
}: {
  project?: Project;
  client: Client | null;
  onRefresh: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<AgentCatalog | null>(null);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState<AgentFilter>("all");
  const [detail, setDetail] = useState<AgentDetail | null>(null),
    [values, setValues] = useState<Record<string, string>>({});
  const [name, setName] = useState(""),
    [authMode, setAuthMode] = useState<"cli" | "key">("cli"),
    [clearFields, setClearFields] = useState<string[]>([]);
  const [operation, setOperation] = useState(""),
    [error, setError] = useState(""),
    [feedback, setFeedback] = useState("");
  const [connectionTest, setConnectionTest] =
    useState<ConnectionTestState | null>(null);
  useEffect(() => {
    setConnectionTest(null);
  }, [
    detail?.type,
    detail?.name,
    project?.slug,
    project?.endpoint,
    values,
    authMode,
    name,
    clearFields,
  ]);
  const [modelRevision, setModelRevision] = useState(0);
  const invalidateModels = () => setModelRevision((v) => v + 1);
  const active = useRef(true),
    revision = useRef(0),
    working = useRef(false);
  const enabled = nativeAvailable() && !!project && !project.endpoint;
  const fetchCatalog = async () => {
    if (nativeAvailable())
      return native<AgentCatalog>("connector", {
        action: "catalog",
        payload: { slug: project?.slug },
      });
    if (!client)
      return { entries: [], instances: [], defaultDirectory: ".teams" };
    const entries = await client.getAgentCatalog();
    return {
      entries: entries.map((e) => ({
        type: e.name,
        label: e.label,
        description: e.description,
        tags: e.tags || [],
        installed: false,
        loginCommand: null,
        installable: false,
        collaboration: true,
      })),
      instances: [],
      defaultDirectory: ".teams",
    };
  };
  const act = async (label: string, action: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setOperation(label);
    setError("");
    setFeedback("");
    try {
      await action();
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      working.current = false;
      if (active.current) setOperation("");
    }
  };
  const reload = async () => {
    const result = await fetchCatalog();
    if (active.current) setCatalog(result);
  };
  useEffect(() => {
    active.current = true;
    const generation = ++revision.current;
    setDetail(null);
    setValues({});
    setCatalog(null);
    setError("");
    setOperation(t("读取智能体目录"));
    void fetchCatalog()
      .then((rows) => {
        if (active.current && revision.current === generation) setCatalog(rows);
      })
      .catch((e) => {
        if (active.current && revision.current === generation)
          setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (active.current && revision.current === generation) setOperation("");
      });
    return () => {
      active.current = false;
      revision.current++;
    };
  }, [project?.slug, project?.endpoint]);
  const showDetail = async (type: string, instanceName?: string) => {
    const result = await native<AgentDetail>("connector", {
      action: "detail",
      payload: { type, name: instanceName, project },
    });
    if (!active.current) return;
    setDetail(result);
    setName(result.name);
    setAuthMode(result.authMode);
    setValues(initialAgentValues(result));
    setClearFields([]);
    invalidateModels();
  };
  const payload = () => ({
    project,
    type: detail!.type,
    name,
    authMode,
    values,
    clearFields,
  });
  const save = (connect: boolean) =>
    void act(connect ? t("保存并接入项目") : t("保存配置"), async () => {
      await native("connector", {
        action: "configure",
        payload: { ...payload(), enabled: connect },
      });
      await reload();
      if (active.current) await onRefresh();
      setValues({});
      setDetail(null);
      setFeedback(
        connect ? t("智能体已接入当前项目") : t("配置已保存在本机，可稍后启用"),
      );
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(true);
  };
  const busy = !!operation;
  const changeMode = (mode: "cli" | "key") => {
    setAuthMode(mode);
    setFeedback("");
    invalidateModels();
    if (mode === "cli")
      setValues((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([key]) =>
              !detail!.fields.some((f) => f.name === key && f.password),
          ),
        ),
      );
  };
  const known =
    detail && catalog?.entries.find((entry) => entry.type === detail.type);
  return (
    <div className="connect-agents">
      {error && (
        <div className="connect-error" role="alert">
          {t(error)}
          <IconButton title={t("关闭接入错误")} onClick={() => setError("")}>
            <X />
          </IconButton>
        </div>
      )}
      {operation && (
        <div className="connect-progress" role="status">
          <Loader2 className="spin" size={14} />
          {t(operation)}
          {t(operation) === t("安装智能体") && (
            <small>{t("首次安装可能需要数分钟，请保持应用开启。")}</small>
          )}
        </div>
      )}
      {feedback && (
        <div className="connect-feedback" role="status">
          <Info size={14} />
          {t(feedback)}
        </div>
      )}
      {!detail ? (
        <>
          <div className="connect-heading">
            <div>
              <h3>Connect Agents</h3>
              <p>{t("接入本机已有 CLI，或安装并配置新的智能体。")}</p>
            </div>
            <IconButton
              title={t("重新检测智能体目录")}
              disabled={busy}
              onClick={() =>
                void act(t("重新检测"), async () => {
                  await reload();
                  if (active.current) await onRefresh();
                })
              }
            >
              <RefreshCw />
            </IconButton>
          </div>
          {!nativeAvailable() && (
            <p className="connect-hint">
              {" " +
                t("浏览器仅预览目录；安装、授权及配置请在桌面应用中操作。") +
                " "}
            </p>
          )}
          {!!project?.endpoint && (
            <p className="connect-hint">
              {" " +
                t(
                  "这是远程会话。请在运行智能体的主机上配置接入，远程执行另行配对。",
                ) +
                " "}
            </p>
          )}
          <label className="connect-search">
            <Search size={15} />
            <input
              aria-label={t("搜索智能体")}
              placeholder={t("搜索名称、厂商或能力…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="connect-filters" aria-label={t("智能体筛选")}>
            {(
              [
                { id: "all", label: t("全部") },
                { id: "installed", label: t("已安装") },
                { id: "connected", label: t("已接入") },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                aria-pressed={filter === item.id}
                className={filter === item.id ? "active" : ""}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
            <small>
              {catalog?.entries.length ?? 0}
              {" " + t("种可接入")}
            </small>
          </div>
          {!!catalog?.instances.length && (
            <section className="connected-agents">
              <div className="field-heading">
                {" " + t("当前项目实例")}
                <small>
                  {catalog.instances.length}
                  {" " + t("个")}
                </small>
              </div>
              {catalog.instances.map((agent) => (
                <div className="connected-agent" key={agent.name}>
                  <AgentIcon type={agent.type} size={22} />
                  <div>
                    <strong>{agent.displayName || agent.name}</strong>
                    <small>
                      {agent.label} ·{" "}
                      {agent.enabled ? t(agent.status) : t("未启用")}
                    </small>
                  </div>
                  <IconButton
                    title={t("配置 {0}", { "0": agent.name })}
                    disabled={!enabled || busy}
                    onClick={() =>
                      void act(t("读取配置"), () =>
                        showDetail(agent.type, agent.name),
                      )
                    }
                  >
                    <Settings2 />
                  </IconButton>
                  <Toggle
                    label={t("启用 {0}", { "0": agent.name })}
                    checked={agent.enabled}
                    disabled={!enabled || busy}
                    onChange={(value) =>
                      void act(
                        value ? t("启用智能体") : t("停用智能体"),
                        async () => {
                          await native("connector", {
                            action: value ? "enable" : "disable",
                            payload: {
                              project,
                              types: [agent.type],
                              name: agent.name,
                            },
                          });
                          await reload();
                          if (active.current) await onRefresh();
                        },
                      )
                    }
                  />
                </div>
              ))}
            </section>
          )}
          <div className="agent-catalog-list">
            {catalog &&
              filterAgents(catalog, query, filter).map((entry) => (
                <button
                  key={entry.type}
                  className="agent-catalog-card"
                  disabled={!enabled || busy}
                  onClick={() =>
                    void act(t("读取配置"), () => showDetail(entry.type))
                  }
                >
                  <div className="agent-icon">
                    <AgentIcon type={entry.type} size={24} />
                  </div>
                  <div className="catalog-card-copy">
                    <strong>{entry.label}</strong>
                    <small>{entry.description}</small>
                    <span className="catalog-tags">
                      {!nativeAvailable() ? (
                        <span>{t("待桌面端检测")}</span>
                      ) : entry.installed ? (
                        <span className="success">{t("已安装")}</span>
                      ) : (
                        <span>{t("未安装")}</span>
                      )}
                      {entry.loginCommand && <span>{t("CLI 授权")}</span>}
                      {!entry.collaboration && <span>{t("独立执行")}</span>}
                    </span>
                  </div>
                  <ChevronRight size={15} />
                </button>
              ))}
          </div>
          {catalog && !filterAgents(catalog, query, filter).length && (
            <Empty
              icon={<Search />}
              title={t("没有匹配的智能体")}
              description={t("尝试其他名称，或切换至全部目录。")}
            />
          )}
          {!catalog && !busy && (
            <button
              className="secondary-button"
              onClick={() => void act(t("读取智能体目录"), reload)}
            >
              {" " + t("重试读取目录") + " "}
            </button>
          )}
        </>
      ) : (
        <form className="connect-configuration" onSubmit={submit}>
          <div className="connect-detail-header">
            <IconButton
              title={t("返回智能体目录")}
              disabled={busy}
              onClick={() => {
                setDetail(null);
                setValues({});
                setFeedback("");
                setError("");
              }}
            >
              <ArrowLeft />
            </IconButton>
            <div>
              <h3>{detail.label}</h3>
              <small>
                {detail.health.version || detail.type} ·{" "}
                {detail.health.installed ? t("已安装") : t("未安装")}
              </small>
            </div>
            {detail.configured && (
              <button
                type="button"
                className="subtle-button"
                disabled={busy}
                onClick={() => {
                  setName(
                    `${detail.type}-${project!.slug}-${Date.now().toString(36).slice(-4)}`,
                  );
                  setDetail({ ...detail, configured: false, enabled: false });
                  setValues(
                    Object.fromEntries(
                      detail.fields
                        .filter((f) => !f.password)
                        .map((f) => [
                          f.name,
                          values[f.name] || f.default || "",
                        ]),
                    ),
                  );
                  setClearFields(detail.savedFields);
                }}
              >
                <Plus size={13} />
                {" " + t("新实例") + " "}
              </button>
            )}
          </div>
          <p className="connect-context">
            <span>{t("运行目录")}</span>
            <code>{detail.directory}</code>
          </p>
          {!detail.health.installed && (
            <div className="connect-install">
              <p>{t("先安装此智能体的运行环境，再完成授权或配置。")}</p>
              <button
                type="button"
                className="primary-button"
                disabled={busy || !known?.installable}
                onClick={() =>
                  void act(t("安装智能体"), async () => {
                    await native("connector", {
                      action: "install",
                      payload: { type: detail.type },
                    });
                    await reload();
                    await showDetail(
                      detail.type,
                      detail.configured ? detail.name : undefined,
                    );
                    setFeedback(t("安装完成，请继续配置授权"));
                  })
                }
              >
                <Download size={14} />
                {" " + t("安装") + " "}
                {detail.label}
              </button>
              {!known?.installable && (
                <small>
                  {" " +
                    t("当前系统暂不支持自动安装，请手动安装 CLI 后重新检测。") +
                    " "}
                </small>
              )}
            </div>
          )}
          {detail.sharedConfiguration && (
            <p className="connect-hint">
              {" " +
                t(
                  "Hermes 共用本机 CLI 原生配置，修改账号或端点可能影响本机其他 Hermes 实例。",
                ) +
                " "}
            </p>
          )}
          <label>
            {" " + t("实例名称") + " "}
            <input
              required
              pattern="[a-zA-Z0-9_-]{1,100}"
              maxLength={100}
              disabled={busy || detail.configured}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                invalidateModels();
              }}
            />
            <small>{t("用于会话中的 @ 点名；不同实例可独立命名。")}</small>
          </label>
          {detail.loginCommand && (
            <div className="segmented auth-mode" aria-label={t("接入方式")}>
              <button
                type="button"
                className={authMode === "cli" ? "active" : ""}
                disabled={busy}
                onClick={() => changeMode("cli")}
              >
                {" " + t("CLI 账号授权") + " "}
              </button>
              {!!detail.fields.length && (
                <button
                  type="button"
                  className={authMode === "key" ? "active" : ""}
                  disabled={busy}
                  onClick={() => changeMode("key")}
                >
                  {" " + t("API Key / 专用配置") + " "}
                </button>
              )}
            </div>
          )}
          {authMode === "cli" && detail.loginCommand && (
            <div className="connect-login">
              <div className="field-heading">
                {" " + t("使用智能体自己的账号") + " "}
                <small>
                  {detail.cliHealth?.ready
                    ? t("CLI 授权已就绪")
                    : t("等待授权或检测")}
                </small>
              </div>
              <code>{detail.loginCommand}</code>
              <p>
                {" " +
                  t(
                    "在终端中完成该 CLI 的登录流程，然后返回重新检测。切换到此方式会停用该实例保存的 API Key。",
                  ) +
                  " "}
              </p>
              {detail.loginHints.map((hint, i) => (
                <small key={i}>{t(hint)}</small>
              ))}
              <div className="connect-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || !detail.health.installed}
                  onClick={() =>
                    void act(t("打开授权终端"), async () => {
                      await native("connector_login", {
                        payload: {
                          project,
                          type: detail.type,
                          name: detail.configured ? detail.name : undefined,
                          values,
                        },
                      });
                      setFeedback(t("授权终端已打开，完成后请点击重新检测"));
                    })
                  }
                >
                  <Terminal size={14} />
                  {" " + t("在终端授权") + " "}
                </button>
                <button
                  type="button"
                  className="subtle-button"
                  disabled={busy}
                  onClick={() =>
                    void act(t("重新检测授权"), async () => {
                      const result = await native<AgentDetail>("connector", {
                        action: "detail",
                        payload: {
                          project,
                          type: detail.type,
                          name: detail.configured ? detail.name : undefined,
                        },
                      });
                      setDetail(result);
                      invalidateModels();
                      setFeedback(
                        result.cliHealth?.ready
                          ? t("检测完成，当前配置已就绪")
                          : t(
                              "检测完成；若 CLI 无法静态确认授权，可保存配置后进行连接测试",
                            ),
                      );
                    })
                  }
                >
                  <RefreshCw size={14} />
                  {" " + t("重新检测") + " "}
                </button>
              </div>
            </div>
          )}
          <div className="connect-fields">
            {visibleAgentFields(detail, authMode).map((field) =>
              /_MODEL(_NAME)?$/.test(field.name) ? (
                <ModelPicker
                  key={`${detail.type}-${detail.name}-${authMode}-${detail.configured}-${modelRevision}-${field.name}`}
                  field={field}
                  value={values[field.name] ?? field.default ?? ""}
                  required={requiredAgentField(field, authMode)}
                  disabled={busy}
                  installed={detail.health.installed}
                  autoLoad={
                    authMode === "cli" ||
                    !detail.fields.some(
                      (f) => f.password && Boolean(values[f.name]),
                    )
                  }
                  load={async () => {
                    const result = await native<{ models?: AgentModel[] }>(
                      "connector",
                      {
                        action: "models",
                        payload: payload(),
                      },
                    );
                    return result.models || [];
                  }}
                  onChange={(id) => {
                    setValues((s) => ({ ...s, [field.name]: id }));
                    setFeedback("");
                  }}
                />
              ) : (
                <label key={field.name}>
                  {field.name}
                  {requiredAgentField(field, authMode) && (
                    <span className="required"> *</span>
                  )}
                  {field.options ? (
                    <select
                      value={values[field.name] ?? field.default ?? ""}
                      disabled={busy}
                      onChange={(e) => {
                        invalidateModels();
                        setValues((s) => ({
                          ...s,
                          [field.name]: e.target.value,
                        }));
                      }}
                    >
                      <option value="">{t("使用默认值")}</option>
                      {field.options.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.password ? "password" : "text"}
                      autoComplete="off"
                      required={
                        requiredAgentField(field, authMode) &&
                        !(
                          field.password &&
                          detail.savedFields.includes(field.name) &&
                          !clearFields.includes(field.name)
                        )
                      }
                      disabled={busy}
                      value={values[field.name] || ""}
                      placeholder={
                        field.password &&
                        detail.savedFields.includes(field.name) &&
                        !clearFields.includes(field.name)
                          ? t("已保存；留空保留原值")
                          : field.placeholder || ""
                      }
                      onChange={(e) => {
                        invalidateModels();
                        setValues((s) => ({
                          ...s,
                          [field.name]: e.target.value,
                        }));
                        setFeedback("");
                      }}
                    />
                  )}
                  <small>{t(field.description || "")}</small>
                  {field.password &&
                    detail.savedFields.includes(field.name) && (
                      <button
                        type="button"
                        className="subtle-button"
                        disabled={busy}
                        onClick={() => {
                          invalidateModels();
                          setValues((s) => ({ ...s, [field.name]: "" }));
                          setClearFields((s) =>
                            s.includes(field.name)
                              ? s.filter((k) => k !== field.name)
                              : [...s, field.name],
                          );
                        }}
                      >
                        {clearFields.includes(field.name)
                          ? t("撤销清除")
                          : t("清除此已保存凭证")}
                      </button>
                    )}
                </label>
              ),
            )}
          </div>
          {detail.credentials.probeable === "never" && (
            <p className="connect-hint">
              {" " +
                t(
                  "此智能体使用自己的平台或账号协议，不能通过普通模型 API 验证；连接测试将按该 CLI 的能力检查，不会把静态检测说成实际调用成功。",
                ) +
                " "}
            </p>
          )}
          <div className="connect-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={busy || !detail.health.installed}
              onClick={() =>
                void act(t("测试智能体连接"), async () => {
                  const generation = revision.current;
                  setConnectionTest({ status: "testing" });
                  try {
                    const result = await native<ConnectionTestResult>(
                      "connector",
                      { action: "probe", payload: payload() },
                    );
                    if (active.current && generation === revision.current)
                      setConnectionTest(connectionTestState(result));
                  } catch (error) {
                    if (active.current && generation === revision.current)
                      setConnectionTest({
                        status: "failed",
                        staticOnly: false,
                        message:
                          error instanceof Error
                            ? error.message
                            : String(error),
                      });
                  }
                })
              }
            >
              {connectionTest?.status === "testing" ? (
                <Loader2 className="spin" size={14} />
              ) : (
                <RefreshCw size={14} />
              )}
              {" " +
                t(
                  connectionTest?.status === "testing"
                    ? "正在测试…"
                    : connectionTest
                      ? "重新测试"
                      : "测试连接",
                ) +
                " "}
            </button>
          </div>
          {connectionTest && (
            <div
              className={`connection-test-result ${connectionTest.status}`}
              role={connectionTest.status === "failed" ? "alert" : "status"}
              aria-live="polite"
              aria-atomic="true"
            >
              {connectionTest.status === "testing" ? (
                <Loader2 className="spin" size={20} />
              ) : connectionTest.status === "passed" ? (
                <CircleCheck size={20} />
              ) : connectionTest.status === "failed" ? (
                <CircleX size={20} />
              ) : (
                <CircleAlert size={20} />
              )}
              <div>
                <strong>
                  {t(
                    connectionTest.status === "testing"
                      ? "正在测试连接"
                      : connectionTest.status === "passed"
                        ? "连接测试通过"
                        : connectionTest.status === "failed"
                          ? "连接测试未通过"
                          : connectionTest.staticOnly
                            ? "静态检查完成 · 连接尚未验证"
                            : "连接尚未验证",
                  )}
                </strong>
                <p>
                  {connectionTest.status === "testing"
                    ? t("正在检查当前配置，请稍候。")
                    : t(connectionTest.message)}
                </p>
                {connectionTest.status === "unverified" && (
                  <small>{t("请在实际运行智能体后确认连接与授权。")}</small>
                )}
              </div>
            </div>
          )}
          <footer>
            <button
              type="button"
              className="secondary-button"
              disabled={busy || !name.trim()}
              onClick={() => save(false)}
            >
              {" " + t("仅保存配置") + " "}
            </button>
            <button
              className="primary-button"
              disabled={busy || !detail.health.installed || !name.trim()}
            >
              {busy ? (
                <Loader2 className="spin" size={14} />
              ) : (
                <Plus size={14} />
              )}
              {" " + t("保存并接入") + " "}
            </button>
          </footer>
        </form>
      )}
    </div>
  );
}

export function ModelPicker({
  field,
  value,
  required,
  disabled,
  installed: _installed,
  autoLoad,
  load,
  onChange,
}: {
  field: AgentField;
  value: string;
  required: boolean;
  disabled: boolean;
  installed?: boolean;
  autoLoad: boolean;
  load: () => Promise<AgentModel[]>;
  onChange: (id: string) => void;
}) {
  const { t } = useI18n();
  const [models, setModels] = useState<AgentModel[]>([]);
  const [manual, setManual] = useState(false);
  const [state, setState] = useState<
    "idle" | "loading" | "ready" | "empty" | "error"
  >(autoLoad && !field.options ? "loading" : "idle");
  const refresh = async () => {
    setState("loading");
    try {
      const rows = await load();
      setModels(rows);
      setState(rows.length ? "ready" : "empty");
    } catch {
      setState("error");
    }
  };
  // A new credential configuration mounts a new picker. Late responses
  // belong to the old component and cannot overwrite the active catalog.
  useEffect(() => {
    if (!autoLoad || field.options) return;
    const timer = setTimeout(() => void refresh(), 250);
    return () => clearTimeout(timer);
  }, [autoLoad, field.options]);
  const options = agentModelOptions(
    field.options?.map((id) => ({ id })) ?? models,
    manual ? "" : value,
  );
  return (
    <div className="connect-model">
      <label>
        {t("模型")} · {field.name}
        {required && <span className="required"> *</span>}
        <select
          disabled={disabled}
          required={required}
          value={manual ? "custom" : value ? "id:" + value : ""}
          onChange={(e) => {
            const selection = e.target.value;
            setManual(selection === "custom");
            if (selection !== "custom") onChange(selection.slice(3));
          }}
        >
          <option value="">
            {required ? t("请选择模型") : t("使用默认值")}
          </option>
          {options.map(({ id, label }) => (
            <option key={id} value={"id:" + id}>
              {label}
            </option>
          ))}
          {!field.options && (
            <option value="custom">{t("手动输入模型 ID")}</option>
          )}
        </select>
      </label>
      {manual && (
        <label>
          <input
            autoFocus
            required
            disabled={disabled}
            autoComplete="off"
            aria-label={t("模型 ID")}
            placeholder={field.placeholder || t("模型 ID")}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      )}
      {!field.options && (
        <div className="model-catalog">
          <button
            type="button"
            className="subtle-button"
            disabled={disabled || state === "loading"}
            onClick={() => void refresh()}
          >
            <RefreshCw size={13} />
            {state === "loading"
              ? t("正在读取模型…")
              : models.length
                ? t("刷新模型")
                : t("读取可用模型")}
          </button>
          <small role="status">
            {state === "empty"
              ? t("未找到可用模型，可手动输入模型 ID")
              : state === "error"
                ? t("无法读取模型目录，请检查授权、端点和网络连接")
                : state === "ready"
                  ? t("已读取 {0} 个模型", { "0": models.length })
                  : ""}
          </small>
        </div>
      )}
    </div>
  );
}
