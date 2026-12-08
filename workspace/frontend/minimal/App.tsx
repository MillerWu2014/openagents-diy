import { MessageAssignment } from "./MessageAssignment";
import { BrandMark, AgentIcon } from "./Brand";
import { useI18n } from "./i18n";
import { eventToMessage } from "../lib/types";
import { mergeTranscript } from "./conversation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  Code2,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  PanelRight,
  Paperclip,
  Plus,
  Settings,
  Share2,
  ShieldCheck,
  SquarePen,
  X,
  Clock3,
  Puzzle,
} from "lucide-react";
import {
  API_BASE,
  local,
  native,
  nativeAvailable,
  projectApi,
  type Project,
  type DeviceStatus,
} from "./api";
import { Markdown } from "./Markdown";
import type {
  NetworkChannel,
  WorkspaceAgent,
  WorkspaceFile,
  WorkspaceMessage,
} from "../lib/types";
import type { View, Overlay, Preview } from "./model";
import {
  titles,
  label,
  readPreference,
  remember,
  projectKey,
  channelName,
  time,
} from "./helpers";
import { IconButton, Empty } from "./components";
import { WorkspaceView } from "./Views";
import {
  ProjectModal,
  AgentsDrawer,
  SettingsModal,
  PairModal,
  RoutineModal,
  JoinModal,
} from "./Modals";
export default function App() {
  const { t } = useI18n();
  const [joinUrl, setJoinUrl] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeSlug, setActiveSlug] = useState<string>(() =>
    readPreference("oa:minimal:project", ""),
  );
  const project = projects.find((p) => projectKey(p) === activeSlug);
  const client = useMemo(
    () => (project ? projectApi(project) : null),
    [project?.slug, project?.token, project?.endpoint, project?.bearer],
  );
  const [view, setView] = useState<View>("chat");
  const [sessions, setSessions] = useState<NetworkChannel[]>([]);
  const [session, setSession] = useState("");
  const [messages, setMessages] = useState<WorkspaceMessage[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [resourceRevision, setResourceRevision] = useState(0);
  const [agents, setAgents] = useState<WorkspaceAgent[]>([]);
  const [device, setDevice] = useState<DeviceStatus | null>(null);
  const [apiOnline, setApiOnline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const close = useCallback(() => setOverlay(null), []);
  const [switcher, setSwitcher] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [mention, setMention] = useState(false);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [attachments, setAttachments] = useState<WorkspaceFile[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [theme, setTheme] = useState(() =>
    readPreference("oa:minimal:theme", "system"),
  );
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const fail = useCallback(
    (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    [],
  );
  const run = async (work: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && media.matches),
      );
    apply();
    media.addEventListener("change", apply);
    remember("oa:minimal:theme", theme);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    if (!nativeAvailable()) return;
    let dispose: (() => void) | undefined,
      cancelled = false;
    const receive = (urls: string[]) => {
      const value = urls.find((url) =>
        /^(agentteams|openagents):\/\/join(?:\?|$)/i.test(url),
      );
      if (value && !cancelled) {
        setJoinUrl(value);
        setOverlay("join");
      }
    };
    void import("@tauri-apps/plugin-deep-link")
      .then(async (api) => {
        receive((await api.getCurrent()) || []);
        const unlisten = await api.onOpenUrl(receive);
        if (cancelled) unlisten();
        else dispose = unlisten;
      })
      .catch(fail);
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [fail]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  const refreshProjects = useCallback(async () => {
    const localRows = await local<Project[]>("/projects");
    const rows = [
      ...localRows,
      ...readPreference<Project[]>("oa:minimal:remote-projects", []),
    ];
    setProjects(rows);
    setActiveSlug((current) =>
      rows.some((p) => projectKey(p) === current)
        ? current
        : rows[0]
          ? projectKey(rows[0])
          : "",
    );
    setApiOnline(true);
    setError("");
  }, []);
  useEffect(() => {
    void refreshProjects()
      .catch(fail)
      .finally(() => setLoading(false));
  }, [refreshProjects, fail]);
  useEffect(() => {
    let stopped = false;
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        try {
          const res = await fetch(`${API_BASE}/health`, {
            signal: AbortSignal.timeout(3000),
          });
          if (!stopped) {
            setApiOnline(res.ok);
            if (res.ok && !projectRef.current) await refreshProjects();
          }
        } catch {
          if (!stopped) setApiOnline(false);
        }
        if (nativeAvailable())
          try {
            const state = await native<DeviceStatus>("connector", {
              action: "status",
              payload: { slug: projectRef.current?.slug },
            });
            if (!stopped) setDevice(state);
          } catch {
            if (!stopped) setDevice(null);
          }
      } finally {
        checking = false;
      }
    };
    void check();
    const t = setInterval(check, 10000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    if (!client || !project) return;
    remember("oa:minimal:project", projectKey(project));
    setSession(readPreference(`oa:minimal:session:${projectKey(project)}`, ""));
    setSessions([]);
    setMessages([]);
    setAgents([]);
    setDraft("");
    setAttachments([]);
    setPreview(null);
    setSelected([]);
    let stopped = false;
    const refresh = async () => {
      try {
        const [discovery, members] = await Promise.all([
          client.discover(),
          client.listAgents(),
        ]);
        if (!stopped) {
          const rows = discovery.channels.filter(
            (c) => c.status !== "archived",
          );
          setSessions(rows);
          setAgents(members);
          setSession((current) =>
            rows.some((c) => channelName(c) === current)
              ? current
              : rows[0]
                ? channelName(rows[0])
                : "",
          );
        }
      } catch (e) {
        if (!stopped) fail(e);
      }
    };
    void refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [client, project?.slug, project?.endpoint, fail]);
  useEffect(() => {
    setMessages([]);
    setHasEarlier(false);
    if (!client || !session || !project) return;
    remember(`oa:minimal:session:${projectKey(project)}`, session);
    let stopped = false,
      inFlight = false,
      initialized = false,
      latest = "";
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        if (!initialized) {
          const result = await client.loadMessageHistory(session, {
            limit: 100,
          });
          if (!stopped) {
            const rows = mergeTranscript([], result.events.map(eventToMessage));
            setMessages(rows);
            setHasEarlier(result.has_more);
            latest = rows.at(-1)?.messageId || "";
            initialized = true;
          }
        } else {
          const result = await client.pollMessages(
            session,
            latest || undefined,
          );
          if (!stopped) {
            const rows = mergeTranscript([], result.messages);
            if (rows.length) latest = rows.at(-1)!.messageId;
            setMessages((current) => mergeTranscript(current, rows));
          }
        }
      } catch (e) {
        if (!stopped) fail(e);
      } finally {
        inFlight = false;
      }
    };
    void refresh();
    const stream = new EventSource(client.getSSEUrl(session));
    let frame = 0;
    const onEvent = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void refresh());
    };
    stream.onmessage = onEvent;
    stream.addEventListener("event", onEvent);
    stream.addEventListener("workspace.message.posted", onEvent);
    const timer = setInterval(refresh, 3500);
    return () => {
      stopped = true;
      stream.close();
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [client, session, project?.slug, fail]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.at(-1)?.messageId, messages.at(-1)?.content]);
  const selectProject = (slug: string) => {
    setActiveSlug(slug);
    setView("chat");
    setSwitcher(false);
  };
  const newSession = async () => {
    if (!client) return;
    await run(async () => {
      const created = await client.createChannel({
        title: t("新会话"),
        participants: selected,
        creatorId: project?.memberEmail || "local@localhost",
      });
      setSession(created.sessionId);
      const discovery = await client.discover();
      setSessions(discovery.channels);
      setView("chat");
      input.current?.focus();
    });
  };
  const send = async () => {
    if (!client || !project || !draft.trim() || busy) return;
    const text = draft.trim(),
      targetProject = projectKey(project);
    await run(async () => {
      let channel = session;
      if (!channel) {
        const created = await client.createChannel({
          title: text.slice(0, 32),
          participants: selected,
          creatorId: project?.memberEmail || "local@localhost",
        });
        channel = created.sessionId;
      } else {
        const current = sessions.find((s) => channelName(s) === channel);
        for (const agent of selected)
          if (!current?.participants.includes(agent))
            await client.addChannelParticipant(channel, agent);
      }
      await client.sendMessage(
        channel,
        text,
        t("我"),
        selected,
        attachments.map((f) => ({
          fileId: f.id,
          filename: f.filename,
          contentType: f.contentType,
          url: client.getFileUrl(f.id),
        })),
        project.memberEmail || "local@localhost",
      );
      if (
        projectRef.current &&
        projectKey(projectRef.current) !== targetProject
      )
        return;
      setDraft("");
      setAttachments([]);
      setSession(channel);
      setMention(false);
      const [result, discovery] = await Promise.all([
        client.loadMessageHistory(channel, { limit: 100 }),
        client.discover(),
      ]);
      if (
        projectRef.current &&
        projectKey(projectRef.current) === targetProject
      ) {
        setMessages((current) =>
          mergeTranscript(current, result.events.map(eventToMessage)),
        );
        setSessions(discovery.channels);
      }
    });
  };
  const attach = (files: FileList | null) => {
    if (!client || !files) return;
    void run(async () => {
      const result = await Promise.all(
        [...files].map((f) => client.uploadFile(f, session || undefined)),
      );
      setAttachments((current) => [...current, ...result]);
    });
  };
  const activeSession = sessions.find((s) => channelName(s) === session);
  const available = agents.filter((a) => a.status !== "removed");
  const selectedLabel = (name: string) =>
    label(agents.find((a) => a.agentName === name)?.displayName || name);
  const agentCount = agents.filter((a) => a.status === "online").length;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="window-drag" data-tauri-drag-region />
        <div className="project-area">
          <button
            className="project-switch"
            aria-expanded={switcher}
            onClick={() => setSwitcher(!switcher)}
          >
            <span className="project-symbol">
              <BrandMark size={30} />
            </span>
            <span className="project-copy">
              <strong>
                {project?.directory ? project.name : t("自由对话")}
              </strong>
              <small title={project?.directory || device?.defaultDirectory}>
                {project?.directory || device?.defaultDirectory || ".teams"}
              </small>
            </span>
            <ChevronDown size={15} />
          </button>
          <IconButton
            title={t("新建项目")}
            onClick={() => setOverlay("project")}
          >
            <Plus />
          </IconButton>
        </div>
        {switcher && (
          <div className="project-menu">
            <div className="eyebrow">{t("工作上下文")}</div>
            {projects.map((p) => (
              <button
                key={projectKey(p)}
                onClick={() => selectProject(projectKey(p))}
              >
                {p.directory ? (
                  <Folder size={15} />
                ) : (
                  <MessageSquare size={15} />
                )}
                <span>
                  {p.directory
                    ? p.name
                    : p.name === "Project"
                      ? t("自由对话")
                      : p.name}
                </span>
                {projectKey(p) === activeSlug && <Check size={14} />}
              </button>
            ))}
            <button
              onClick={() => {
                setSwitcher(false);
                void run(async () => {
                  const p = await local<Project>("/projects", "POST", {
                    name: t("自由对话"),
                  });
                  await refreshProjects();
                  selectProject(projectKey(p));
                });
              }}
            >
              <Plus size={15} />
              {" " + t("新建自由对话") + " "}
            </button>
            <button
              onClick={() => {
                setSwitcher(false);
                setOverlay("join");
              }}
            >
              <Share2 size={15} />
              {" " + t("加入局域网会话") + " "}
            </button>
          </div>
        )}
        <div className="section-label">
          <span>{project?.directory ? t("会话") : t("最近对话")}</span>
          <IconButton
            title={t("新建会话")}
            onClick={() => void newSession()}
            disabled={!client || busy}
          >
            <SquarePen />
          </IconButton>
        </div>
        <nav className="sessions" aria-label={t("会话列表")}>
          {sessions.map((s) => (
            <button
              key={channelName(s)}
              className={
                channelName(s) === session && view === "chat" ? "active" : ""
              }
              onClick={() => {
                setSession(channelName(s));
                setView("chat");
              }}
              title={s.title || channelName(s)}
            >
              <MessageSquare size={14} />
              <span>{s.title || t("未命名会话")}</span>
            </button>
          ))}
          {!sessions.length && (
            <p className="sidebar-hint">
              {loading ? t("正在读取会话…") : t("从一个新会话开始")}
            </p>
          )}
        </nav>
        {project?.directory && (
          <>
            <div className="section-label workspace-label">{t("工作区")}</div>
            <nav className="workspace-nav" aria-label={t("工作区")}>
              {(
                [
                  { id: "files", icon: Folder, text: t("文件") },
                  {
                    id: "routines",
                    icon: Clock3,
                    text: t("定时任务"),
                  },
                  { id: "skills", icon: Puzzle, text: t("技能") },
                ] as const
              ).map(({ id, icon: Icon, text }) => (
                <button
                  key={id}
                  className={view === id ? "active" : ""}
                  onClick={() => setView(id)}
                >
                  <Icon size={16} />
                  {text}
                </button>
              ))}
            </nav>
          </>
        )}
        <div className="sidebar-bottom">
          <button
            className="connection-pill"
            onClick={() => setOverlay("agents")}
          >
            <span className={`status-dot ${device?.running ? "online" : ""}`} />
            <span>
              {device?.running
                ? t("本机已连接 · {0} 智能体", { "0": agentCount })
                : nativeAvailable()
                  ? t("本机连接器未运行")
                  : t("浏览器预览 · 无原生连接")}
            </span>
          </button>
          <IconButton
            title={t("设置与局域网协作")}
            onClick={() => setOverlay("settings")}
          >
            <Settings />
          </IconButton>
        </div>
      </aside>
      <main className="main-stage">
        <header className="stage-header">
          <div className="stage-title">
            <span>
              {view === "chat"
                ? activeSession?.title || t("新会话")
                : t(titles[view])}
            </span>
            {view === "chat" && !project?.directory && (
              <span className="context-badge">{t("自由对话 · .teams")}</span>
            )}
          </div>
          <div className="header-actions">
            {view === "chat" && project?.directory && (
              <span className="participant-label">
                {activeSession?.participants
                  .map(selectedLabel)
                  .map((n) => `@${n}`)
                  .join("  ")}
              </span>
            )}
            {!project?.directory ? (
              <button
                className="subtle-button"
                disabled={!project}
                onClick={() => setOverlay("convert")}
              >
                <FolderOpen size={15} />
                {" " + t("转为项目") + " "}
              </button>
            ) : (
              <button
                className="subtle-button"
                onClick={() => setOverlay("settings")}
              >
                <Share2 size={15} />
                {" " + t("局域网邀请") + " "}
              </button>
            )}
            <IconButton
              title={t("产物预览")}
              onClick={() =>
                setPreview(
                  preview
                    ? null
                    : {
                        name: t("产物"),
                        text: "",
                        source: t("点击消息中的附件，或在文件页选择文件预览。"),
                      },
                )
              }
            >
              <PanelRight />
            </IconButton>
          </div>
        </header>
        {!apiOnline && (
          <div className="connection-banner">
            <span className="status-dot" />
            {" " + t("本地 API 未连接 · 127.0.0.1:18765")}{" "}
            <button
              onClick={() =>
                void run(async () => {
                  if (nativeAvailable()) await native("start_api");
                  await refreshProjects();
                })
              }
            >
              {" " + t("重新连接") + " "}
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="error-banner">
            <span>{t(error)}</span>
            <IconButton title={t("关闭错误")} onClick={() => setError("")}>
              <X />
            </IconButton>
          </div>
        )}
        <div className="stage-body">
          <div className="primary-pane">
            {view === "chat" ? (
              <>
                <div className="message-scroll">
                  <div className="message-stream">
                    {!messages.length && (
                      <Empty
                        icon={<BrandMark size={36} />}
                        title={
                          loading
                            ? t("正在打开工作台")
                            : project?.directory
                              ? t("从这里，开始协作。")
                              : t("想一起解决什么？")
                        }
                        description={
                          project?.directory
                            ? t("点名一个智能体，围绕当前项目展开工作。")
                            : t("直接开始对话，或绑定目录将它转为项目。")
                        }
                      >
                        <button
                          className="subtle-button"
                          onClick={() => setOverlay("agents")}
                        >
                          <AtSign size={15} />
                          {" " + t("连接智能体") + " "}
                        </button>
                      </Empty>
                    )}
                    {hasEarlier && (
                      <button
                        className="history-button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const result = await client!.loadMessageHistory(
                              session,
                              { before: messages[0]?.messageId, limit: 100 },
                            );
                            setMessages((current) =>
                              mergeTranscript(
                                current,
                                result.events.map(eventToMessage),
                              ),
                            );
                            setHasEarlier(result.has_more);
                          })
                        }
                      >
                        {" " + t("加载更早的消息") + " "}
                      </button>
                    )}
                    {messages.map((m) =>
                      m.metadata?.routing_assignment ? (
                        <div key={m.messageId} className="assignment-event">
                          <AtSign size={13} />
                          {t("已交给 {0}", {
                            0: selectedLabel(
                              String(
                                (
                                  m.metadata.routing_assignment as {
                                    agent?: string;
                                  }
                                ).agent || "Agent",
                              ),
                            ),
                          })}
                          <span>{time(m.createdAt)}</span>
                        </div>
                      ) : ["status", "thinking", "loading", "todos"].includes(
                          m.messageType,
                        ) ? (
                        <details key={m.messageId} className="execution-trace">
                          <summary>
                            <Code2 size={13} />
                            {selectedLabel(m.senderName)} ·{" "}
                            {m.messageType === "thinking"
                              ? t("思考记录")
                              : t("执行状态")}
                            <span>{time(m.createdAt)}</span>
                          </summary>
                          <Markdown content={m.content} />
                        </details>
                      ) : (
                        <article
                          key={m.messageId}
                          className={`message ${m.senderType === "human" ? "human" : "agent"}`}
                        >
                          <div className="message-avatar">
                            {m.senderType === "human" ? (
                              t("我")
                            ) : (
                              <AgentIcon
                                type={
                                  agents.find(
                                    (a) => a.agentName === m.senderName,
                                  )?.agentType
                                }
                                size={20}
                              />
                            )}
                          </div>
                          <div className="message-body">
                            <div className="message-meta">
                              <strong>
                                {m.senderType === "human"
                                  ? t("我")
                                  : selectedLabel(m.senderName)}
                              </strong>
                              <span>
                                {m.senderType !== "human" &&
                                  (agents.find(
                                    (a) => a.agentName === m.senderName,
                                  )?.nodeId
                                    ? t("设备 ·") + " "
                                    : t("智能体 ·") + " ")}
                                {time(m.createdAt)}
                              </span>
                            </div>
                            <Markdown content={m.content} />
                            <MessageAssignment
                              key={`${projectKey(project!)}/${m.messageId}`}
                              message={m}
                              agents={agents}
                              client={client!}
                              senderEmail={
                                project?.memberEmail || "local@localhost"
                              }
                              participants={activeSession?.participants || []}
                            />
                            {Array.isArray(m.metadata?.attachments) &&
                              (
                                m.metadata.attachments as {
                                  fileId?: string;
                                  file_id?: string;
                                  filename: string;
                                }[]
                              ).map((f, i) => (
                                <button
                                  className="attachment"
                                  key={i}
                                  onClick={() =>
                                    void run(async () => {
                                      const response = await client!.fetchFile(
                                        f.fileId || f.file_id || "",
                                      );
                                      setPreview({
                                        name: f.filename,
                                        text: await response.text(),
                                        source: t("项目文件存储"),
                                      });
                                    })
                                  }
                                >
                                  <FileText size={15} />
                                  {f.filename}
                                </button>
                              ))}
                          </div>
                        </article>
                      ),
                    )}
                    <div ref={end} />
                  </div>
                </div>
                <div className="composer-area">
                  <div className="composer">
                    {mention && (
                      <div
                        className="mention-menu"
                        role="listbox"
                        aria-label={t("选择智能体")}
                      >
                        <div className="eyebrow">
                          {t("选择参与协作的智能体")}
                        </div>
                        {available.length ? (
                          available.map((a, i) => (
                            <button
                              key={a.agentName}
                              role="option"
                              aria-selected={i === mentionIndex}
                              className={i === mentionIndex ? "focused" : ""}
                              onClick={() => {
                                setSelected((s) =>
                                  s.includes(a.agentName)
                                    ? s
                                    : [...s, a.agentName],
                                );
                                setDraft((d) => d.replace(/@$/, ""));
                                setMention(false);
                                input.current?.focus();
                              }}
                            >
                              <AgentIcon type={a.agentType} size={18} />
                              <span>
                                @{a.displayName || label(a.agentName)}
                              </span>
                              <small>
                                {a.nodeId
                                  ? t("设备智能体")
                                  : a.agentType || t("云端 API")}
                              </small>
                            </button>
                          ))
                        ) : (
                          <button
                            onClick={() => {
                              setMention(false);
                              setOverlay("agents");
                            }}
                          >
                            <Plus size={15} />
                            {" " + t("连接智能体") + " "}
                          </button>
                        )}
                      </div>
                    )}
                    {(selected.length > 0 || attachments.length > 0) && (
                      <div className="composer-chips">
                        {selected.map((a) => (
                          <span className="chip" key={a}>
                            @{selectedLabel(a)}
                            <button
                              aria-label={t("移除 {0}", { "0": a })}
                              onClick={() =>
                                setSelected((s) => s.filter((n) => n !== a))
                              }
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                        {attachments.map((f) => (
                          <span className="chip" key={f.id}>
                            <FileText size={12} />
                            {f.filename}
                            <button
                              aria-label={t("移除 {0}", {
                                "0": f.filename,
                              })}
                              onClick={() =>
                                setAttachments((s) =>
                                  s.filter((a) => a.id !== f.id),
                                )
                              }
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <textarea
                      ref={input}
                      aria-label={t("消息")}
                      placeholder={t("发送消息，输入 @ 点名智能体…")}
                      value={draft}
                      disabled={!project}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setMention(e.target.value.endsWith("@"));
                        setMentionIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (mention && !e.nativeEvent.isComposing) {
                          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                            e.preventDefault();
                            setMentionIndex((i) =>
                              available.length
                                ? (i +
                                    (e.key === "ArrowDown" ? 1 : -1) +
                                    available.length) %
                                  available.length
                                : 0,
                            );
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const agent = available[mentionIndex];
                            if (agent) {
                              setSelected((current) =>
                                current.includes(agent.agentName)
                                  ? current
                                  : [...current, agent.agentName],
                              );
                              setDraft((d) => d.replace(/@$/, ""));
                            } else setOverlay("agents");
                            setMention(false);
                            return;
                          }
                        }
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          void send();
                        }
                        if (e.key === "Escape") setMention(false);
                      }}
                    />
                    <div className="composer-toolbar">
                      <div>
                        <button onClick={() => setMention(!mention)}>
                          <AtSign size={16} />
                          <span>{t("点名智能体")}</span>
                        </button>
                        <button
                          onClick={() => upload.current?.click()}
                          disabled={!client || busy}
                        >
                          <Paperclip size={16} />
                          <span>{t("附件")}</span>
                        </button>
                      </div>
                      <button
                        className="send-button"
                        aria-label={t("发送消息")}
                        disabled={!draft.trim() || busy || !apiOnline}
                        onClick={() => void send()}
                      >
                        {busy ? (
                          <Loader2 size={16} className="spin" />
                        ) : (
                          <ArrowUp size={17} />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="composer-note">
                    {project?.directory ? (
                      <>
                        <Folder size={11} />
                        <span title={project.directory}>
                          {project.directory}
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={11} />
                        <span>
                          {" " + t("默认工作目录：")}
                          {device?.defaultDirectory || ".teams"}
                        </span>
                      </>
                    )}
                    <span>{t("Enter 发送 · Shift Enter 换行")}</span>
                  </div>
                  <input
                    ref={upload}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      attach(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
              </>
            ) : (
              client &&
              project && (
                <WorkspaceView
                  key={`${projectKey(project)}:${view}:${resourceRevision}`}
                  view={view}
                  project={project}
                  client={client}
                  busy={busy}
                  run={run}
                  preview={setPreview}
                  notice={setNotice}
                  onRoutine={() => setOverlay("routine")}
                  onReference={(name) => {
                    setDraft((d) =>
                      t("{0}{1}请查看文件：{2}", {
                        "0": d,
                        "1": d ? "\n" : "",
                        "2": name,
                      }),
                    );
                    setView("chat");
                  }}
                />
              )
            )}
          </div>
          {preview && (
            <aside className="inspector">
              <header>
                <FileText size={16} />
                <strong>{preview.name}</strong>
                <IconButton
                  title={t("关闭预览")}
                  onClick={() => setPreview(null)}
                >
                  <X />
                </IconButton>
              </header>
              <div className="inspector-source">{preview.source}</div>
              {preview.text ? (
                <pre>{preview.text}</pre>
              ) : (
                <p className="muted inspector-empty">
                  {t("选择文件以查看内容")}
                </p>
              )}
            </aside>
          )}
        </div>
      </main>
      {(overlay === "project" || overlay === "convert") && (
        <ProjectModal
          convert={overlay === "convert"}
          project={project}
          device={device}
          busy={busy}
          run={run}
          onClose={close}
          onSaved={async (p, enabled) => {
            await refreshProjects();
            selectProject(projectKey(p));
            setOverlay(null);
            if (nativeAvailable() && !p.endpoint) {
              await native("connector", {
                action: "rebind",
                payload: { project: p },
              });
              if (enabled.length)
                await native("connector", {
                  action: "enable",
                  payload: { project: p, types: enabled },
                });
            }
            setOverlay(null);
            setNotice(t("项目已就绪，会话与消息已保留"));
          }}
        />
      )}
      {overlay === "agents" && (
        <AgentsDrawer
          project={project}
          device={device}
          client={client}
          busy={busy}
          run={run}
          onClose={close}
          onPair={() => setOverlay("pair")}
          onRefresh={async () => {
            setDevice(
              await native<DeviceStatus>("connector", {
                action: "status",
                payload: { slug: project?.slug },
              }),
            );
            if (client) setAgents(await client.listAgents());
          }}
        />
      )}
      {overlay === "settings" && (
        <SettingsModal
          project={project}
          client={client}
          apiOnline={apiOnline}
          device={device}
          theme={theme}
          setTheme={setTheme}
          busy={busy}
          run={run}
          onClose={close}
          notice={setNotice}
          onConnector={async (enabled) => {
            await native("connector", {
              action: enabled ? "start" : "stop",
              payload: {},
            });
            setDevice(
              await native<DeviceStatus>("connector", {
                action: "status",
                payload: {},
              }),
            );
          }}
        />
      )}
      {overlay === "pair" && (
        <PairModal client={client} busy={busy} run={run} onClose={close} />
      )}
      {overlay === "routine" && client && (
        <RoutineModal
          client={client}
          agents={agents}
          session={session}
          busy={busy}
          run={run}
          onClose={close}
          onSaved={() => {
            close();
            setView("routines");
            setResourceRevision((n) => n + 1);
            setNotice(t("定时任务已创建"));
          }}
        />
      )}
      {overlay === "join" && (
        <JoinModal
          initialUrl={joinUrl}
          busy={busy}
          run={run}
          onClose={close}
          onJoined={async (p) => {
            const saved = readPreference<Project[]>(
              "oa:minimal:remote-projects",
              [],
            ).filter(
              (row) => row.slug !== p.slug || row.endpoint !== p.endpoint,
            );
            remember("oa:minimal:remote-projects", [...saved, p]);
            await refreshProjects();
            selectProject(projectKey(p));
            close();
            setNotice(t("已加入项目会话；未授权设备执行"));
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {t(notice)}
        </div>
      )}
    </div>
  );
}
