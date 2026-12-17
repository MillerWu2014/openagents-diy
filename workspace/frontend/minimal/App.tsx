import { ExecutionTrail } from "./ExecutionTrail";
import { ChatMessageActions } from "./ChatMessageActions";
import { waitingRequests, originalRequest } from "./execution";
import { ThinkingLoader } from "./vendor/affectui/thinking-loader";
import { PanelResizeHandle } from "./PanelResizeHandle";
import { DEFAULT_PANELS, panelLayout, readPanelWidths } from "./panel-layout";
import type { CSSProperties } from "react";
import { ArtifactPanel } from "./ArtifactPanel";
import { sessionArtifacts, type Artifact } from "./artifacts";
import { FileMenuProvider, FileContextTarget, type FileTarget } from "./FileMenu";
import { MessageAssignment } from "./MessageAssignment";
import { BrandMark, AgentIcon } from "./Brand";
import { useI18n } from "./i18n";
import { eventToMessage, type ONMEvent } from "../lib/types";
import {
  groupTranscript,
  isOwnMessage,
  mergeTranscript,
  sessionMarkdown,
  turnMarkers,
} from "./conversation";
import { writeClipboard } from "./clipboard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  PanelRight,
  Paperclip,
  Plus,
  Settings,
  Settings2,
  Share2,
  ShieldCheck,
  SquarePen,
  Trash2,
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
import { documentLink, matchingFile } from "./document-links";
import { Markdown, MarkdownLinkContext } from "./Markdown";
import {
  agentsForProject,
  canonicalizeMentions,
  mentionQuery,
  mentionSpans,
} from "./mentions";
import { runtimeGaps, type RuntimeStatus } from "./runtime";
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

// History pages omit traces so the chat window stays a window of replies.
// Pull the traces that sit between those replies (and anything still running
// after the newest one). ponytail: one 500-event page; a busier gap keeps the
// newest traces and drops the older ones in that same page.
async function fillTraces(
  client: {
    pollEvents: (opts: {
      channel?: string;
      type?: string;
      after?: string;
      before?: string;
      sort?: "asc" | "desc";
      limit?: number;
    }) => Promise<{ events: ONMEvent[] }>;
  },
  channel: string,
  events: ONMEvent[],
  includeTrailing = true,
) {
  const chats = events.map(eventToMessage);
  if (!chats.length) return chats;
  const ordered = [...chats].sort(
    (a, b) =>
      (a.createdAt || "").localeCompare(b.createdAt || "") ||
      a.messageId.localeCompare(b.messageId),
  );
  const oldest = ordered[0];
  const newest = ordered[ordered.length - 1];
  const between =
    oldest.messageId === newest.messageId
      ? { events: [] as ONMEvent[] }
      : await client.pollEvents({
          channel,
          type: "workspace.message",
          after: oldest.messageId,
          before: newest.messageId,
          sort: "desc",
          limit: 500,
        });
  const trailing = includeTrailing
    ? await client.pollEvents({
        channel,
        type: "workspace.message",
        after: newest.messageId,
        sort: "asc",
        limit: 200,
      })
    : { events: [] as ONMEvent[] };
  return mergeTranscript(chats, [
    ...between.events.map(eventToMessage),
    ...trailing.events.map(eventToMessage),
  ]);
}

export default function App() {
  const { t } = useI18n();
  const [joinUrl, setJoinUrl] = useState("");
  const [sending, setSending] = useState(false);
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
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [preparingRuntime, setPreparingRuntime] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const close = useCallback(() => setOverlay(null), []);
  const [switcher, setSwitcher] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sessionMenu, setSessionMenu] = useState<{
    x: number;
    y: number;
    channel: string;
    title: string;
    participants: string[];
    renaming: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentionHidden, setMentionHidden] = useState(false);
  const [mentionIndex, setMentionIndex] = useState(0);
  const highlight = useRef<HTMLDivElement>(null);
  const activeMention = mentionQuery(draft, caret);
  const [attachments, setAttachments] = useState<WorkspaceFile[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [artifactsOpen, setArtifactsOpen] = useState(false);
  const [sessionFiles, setSessionFiles] = useState<WorkspaceFile[]>([]);
  const [theme, setTheme] = useState(() =>
    readPreference("oa:minimal:theme", "system"),
  );
  const [displayName, setDisplayName] = useState(() =>
    readPreference("oa:minimal:display-name", ""),
  );
  const selfName = displayName.trim() || t("我");
  const selfEmail = project?.memberEmail || "local@localhost";
  const end = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [activeTurn, setActiveTurn] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const sessionRef = useRef(session);
  sessionRef.current = session;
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
  useEffect(() => {
    if (!sessionMenu) return;
    const closeMenu = () => setSessionMenu(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("keydown", escape);
    };
  }, [sessionMenu]);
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
  const refreshRuntime = useCallback(async () => {
    if (!nativeAvailable()) return;
    setRuntime(await native<RuntimeStatus>("runtime_status"));
  }, []);
  useEffect(() => {
    void refreshRuntime().catch(() => setRuntime(null));
  }, [refreshRuntime]);
  const recheckRuntime = () =>
    void run(async () => {
      if (!nativeAvailable()) return;
      const status = await native<RuntimeStatus>("runtime_status");
      setRuntime(status);
      if (status.pythonReady) {
        await native("start_api");
        await refreshProjects();
      }
      if (status.node) {
        try {
          await native("connector", { action: "start", payload: {} });
        } catch {
          // The connector row stays until a later check sees Node.
        }
      }
    });
  const installRuntime = () =>
    void run(async () => {
      setPreparingRuntime(true);
      try {
        await native("prepare_python");
        setNotice(t("后端依赖已安装"));
        await refreshRuntime();
        await native("start_api");
        await refreshProjects();
      } finally {
        setPreparingRuntime(false);
      }
    });
  const openRuntime = (target: "python" | "node") =>
    void run(async () => {
      await native("open_runtime_install", { target });
    });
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
  }, [project?.slug]);
  useEffect(() => {
    if (!client || !project) return;
    remember("oa:minimal:project", projectKey(project));
    setSession(readPreference(`oa:minimal:session:${projectKey(project)}`, ""));
    setSessions([]);
    setMessages([]);
    setAgents([]);
    setDraft("");
    setCaret(0);
    setMentionHidden(false);
    setAttachments([]);
    setPreview(null);
    let stopped = false;
    const refresh = async () => {
      try {
        const [discovery, members] = await Promise.all([
          client.discover(),
          client.listAgents(),
        ]);
        if (!stopped) {
          const rows = discovery.channels.filter(
            (c) => c.status !== "archived" && c.status !== "deleted",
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
    setMessages(current => current.filter(message => message.sessionId === session));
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
          const rows = await fillTraces(client, session, result.events);
          if (!stopped) {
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
    const conversation = end.current?.closest<HTMLElement>(".message-scroll");
    conversation?.scrollTo({ top: conversation.scrollHeight, behavior: "smooth" });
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
        participants: [],
        creatorId: project?.memberEmail || "local@localhost",
      });
      setSession(created.sessionId);
      const discovery = await client.discover();
      setSessions(
        discovery.channels.filter(
          (c) => c.status !== "archived" && c.status !== "deleted",
        ),
      );
      setView("chat");
      input.current?.focus();
    });
  };
  const reloadSession = async (channel: string, participants: string[]) => {
    if (!client) return;
    setSessionMenu(null);
    await run(async () => {
      const known = agents.map((agent) => agent.agentName).filter(Boolean);
      const named = participants.filter((name) => known.includes(name));
      const targets = named.length ? named : known;
      if (!targets.length) throw new Error(t("没有可重新加载的智能体"));
      await Promise.all(
        targets.map((name) =>
          client.sendAgentControl(name, "restart", { channel }),
        ),
      );
      setNotice(t("会话已重新加载"));
    });
  };
  const renameSession = async (channel: string, title: string) => {
    if (!client) return;
    const name = title.trim();
    if (!name) return;
    setSessionMenu(null);
    await run(async () => {
      await client.updateChannel(channel, { title: name });
      setSessions((current) =>
        current.map((row) =>
          channelName(row) === channel ? { ...row, title: name } : row,
        ),
      );
      setNotice(t("名称已更新"));
    });
  };
  const copySession = async (channel: string, title: string) => {
    if (!client) return;
    setSessionMenu(null);
    await run(async () => {
      const events: ONMEvent[] = [];
      let before: string | undefined;
      for (let page = 0; page < 50; page++) {
        const result = await client.loadMessageHistory(channel, {
          before,
          limit: 100,
        });
        events.push(...result.events);
        const oldest = result.oldest_id || result.events.at(-1)?.id;
        if (!result.has_more || !result.events.length || !oldest || oldest === before)
          break;
        before = oldest;
      }
      events.reverse();
      await writeClipboard(
        sessionMarkdown(title, events.map((event) => eventToMessage(event))),
      );
      setNotice(t("已复制为 Markdown"));
    });
  };
  const removeSession = async (name: string) => {
    if (!client) return;
    if (!window.confirm(t("永久删除此会话？消息和附件会一并删除。"))) return;
    setSessionMenu(null);
    await run(async () => {
      await client.updateChannel(name, { status: "deleted" });
      const discovery = await client.discover();
      const rows = discovery.channels.filter(
        (c) => c.status !== "archived" && c.status !== "deleted",
      );
      setSessions(rows);
      setSession((current) => {
        if (current !== name) return current;
        return rows[0] ? channelName(rows[0]) : "";
      });
      setNotice(t("会话已删除"));
    });
  };
  const removeProject = async (target: Project) => {
    await run(async () => {
      if (target.endpoint) {
        remember(
          "oa:minimal:remote-projects",
          readPreference<Project[]>("oa:minimal:remote-projects", []).filter(
            (row) => projectKey(row) !== projectKey(target),
          ),
        );
      } else await local(`/projects/${target.slug}`, "DELETE");
      await refreshProjects();
      setNotice(t("项目已移除"));
    });
  };
  const send = async () => {
    if (!client || !project || !draft.trim() || busy) return;
    const text = draft.trim(),
      targetProject = projectKey(project);
    const addressed = canonicalizeMentions(
      text,
      agents
        .filter((agent) => agent.status !== "removed")
        .map((agent) => ({
          agentName: agent.agentName,
          displayName: agent.displayName,
        })),
    );
    setSending(true);
    try { await run(async () => {
      let channel = session;
      if (!channel) {
        const created = await client.createChannel({
          title: addressed.text.slice(0, 32),
          participants: addressed.names,
          creatorId: project?.memberEmail || "local@localhost",
        });
        channel = created.sessionId;
      } else {
        const current = sessions.find((s) => channelName(s) === channel);
        for (const agent of addressed.names)
          if (!current?.participants.includes(agent))
            await client.addChannelParticipant(channel, agent);
      }
      if (addressed.names.length && nativeAvailable())
        await native("connector", { action: "start", payload: {} });
      const sent = await client.sendMessage(
        channel,
        addressed.text,
        selfName,
        addressed.names,
        attachments.map((f) => ({
          fileId: f.id,
          filename: f.filename,
          contentType: f.contentType,
          url: client.getFileUrl(f.id),
        })),
        project.memberEmail || "local@localhost",
      );
      setSending(false);
      if (
        projectRef.current &&
        projectKey(projectRef.current) !== targetProject
      )
        return;
      setMessages(current => mergeTranscript(current, [eventToMessage(sent)]));
      setDraft("");
      setCaret(0);
      setAttachments([]);
      setSession(channel);
      setMentionHidden(false);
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
        setSessions(
          discovery.channels.filter(
            (c) => c.status !== "archived" && c.status !== "deleted",
          ),
        );
      }
    }); } finally { setSending(false); }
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
  const available = agentsForProject(agents, {
    remote: !!project?.endpoint,
    slug: project?.slug,
    boundNames:
      !project?.endpoint &&
      device?.projectSlug === project?.slug &&
      Array.isArray(device?.projectAgents)
        ? device.projectAgents
        : null,
  });
  const mentionAgents = available.map((agent) => ({
    agentName: agent.agentName,
    displayName: agent.displayName,
  }));
  const mentionOpen = !!activeMention && !mentionHidden;
  const choices = mentionOpen
    ? available.filter((agent) => {
        const query = activeMention.query.toLowerCase();
        return (
          agent.agentName.toLowerCase().includes(query) ||
          (agent.displayName || "").toLowerCase().includes(query)
        );
      })
    : [];
  const focusedMention = choices.length ? mentionIndex % choices.length : 0;
  const placeMention = (agentName: string) => {
    const el = input.current;
    const pos = el?.selectionStart ?? caret;
    const active = mentionQuery(draft, pos);
    const token = `@${agentName}`;
    const start = active?.start ?? pos;
    const next = draft.slice(0, start) + token + draft.slice(pos);
    const nextCaret = start + token.length;
    setDraft(next);
    setCaret(nextCaret);
    setMentionHidden(true);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCaret, nextCaret);
    });
  };
  const selectedLabel = (name: string) =>
    label(agents.find((a) => a.agentName === name)?.displayName || name);
  const cancelWait = async (agent: string, messageId: string) => {
    if (!client || !session) return;
    await run(async () => {
      const event = await client.sendEvent({
        type: "workspace.message.posted",
        source: `human:${selfEmail}`,
        target: `channel/${session}`,
        payload: {
          content: "",
          message_type: "status",
          sender_name: selfName,
          sender_type: "human",
        },
        metadata: {
          cancelled_message_id: messageId,
          cancelled_agent: agent,
          target_agents: ["__no_response__"],
        },
        visibility: "channel",
      });
      setMessages((current) => mergeTranscript(current, [eventToMessage(event)]));
      try {
        await client.sendAgentControl(agent, "stop", { channel: session });
      } catch {
        // The wait is already dismissed. A stopped connector cannot acknowledge it.
      }
      setNotice(t("已取消等待"));
    });
  };
  const documentRequest = useRef(0);
  const openDocument = (href: string) => {
    if (href.startsWith("#")) return;
    const owner = project;
    const request = ++documentRequest.current;
    void run(async () => {
      const link = documentLink(href, owner?.endpoint || API_BASE);
      if (!link || !client || !owner) throw new Error(t("无法打开此文档"));
      setPreview({
        name: link.path.split("/").pop() || link.path,
        text: t("正在加载文档…"),
        source: t("项目文件存储"),
      });
      try {
        const file = link.fileId
          ? undefined
          : matchingFile((await client.listFiles()).files, link.path);
        let text: string;
        if (link.fileId || file) {
          const response = await client.fetchFile(
            link.fileId || file!.id,
            AbortSignal.timeout(15000),
          );
          const blob = await response.blob();
          if (blob.size > 2 * 1024 * 1024)
            throw new Error(t("文件过大，无法预览"));
          text = await blob.text();
        } else {
          const root = owner.directory || device?.defaultDirectory;
          if (!nativeAvailable() || owner.endpoint || !root)
            throw new Error(t("当前项目中未找到此文档"));
          text = await native<string>("read_file", {
            root,
            relative: link.path,
          });
        }
        if (
          request === documentRequest.current &&
          projectRef.current &&
          projectKey(projectRef.current) === projectKey(owner)
        )
          setPreview({
            name: file?.filename || link.path,
            text: text || t("此文件为空"),
            source: file || link.fileId ? t("项目文件存储") : t("本地项目目录"),
          });
      } catch (error) {
        if (
          request === documentRequest.current &&
          projectRef.current &&
          projectKey(projectRef.current) === projectKey(owner)
        )
          setPreview({
            name: link.path,
            text: error instanceof Error ? error.message : String(error),
            source: t("无法打开此文档"),
          });
        throw error;
      }
    });
  };
  const resolveMenuFile = async (target: FileTarget): Promise<string> => {
    if (!project || !client) throw new Error(t("当前项目中未找到此文档"));
    if (target.relative !== undefined) return native<string>("file_path", { root: project.directory || device?.defaultDirectory, relative: target.relative });
    const link = target.href ? documentLink(target.href, project.endpoint || API_BASE) : null;
    const fileId = target.fileId || link?.fileId;
    const available = (await client.listFiles()).files;
    const file = fileId ? available.find(file => file.id === fileId) : matchingFile(available, link?.path || "");
    const id = fileId || file?.id;
    if (id) {
      if (!project.endpoint) return native<string>("file_path", { fileId: id });
      const response = await client.fetchFile(id, AbortSignal.timeout(30000));
      const blob = await response.blob();
      if (blob.size > 64 * 1024 * 1024) throw new Error(t("文件过大，无法预览"));
      const name = (target.name || file?.filename || id).split("/").pop() || id;
      const path = await native<string>("cache_remote_file", { fileId: id, name, data: Array.from(new Uint8Array(await blob.arrayBuffer())) });
      setNotice(t("已保存远程文件的本地副本"));
      return path;
    }
    if (!link || project.endpoint) throw new Error(t("当前项目中未找到此文档"));
    return native<string>("file_path", { root: project.directory || device?.defaultDirectory, relative: link.path });
  };
  const artifacts = useMemo(() => sessionArtifacts(session, messages, sessionFiles), [session, messages, sessionFiles]);
  const attachmentStamp = artifacts.map(file => file.fileId || file.filename).join("\n");
  useEffect(() => {
    setPreview(null);
    ++documentRequest.current;
    setSessionFiles([]);
  }, [session, client]);
  useEffect(() => {
    if (!client || !session) return;
    let stopped = false;
    const refresh = async () => {
      try {
        const result = await client.listFiles();
        if (!stopped) setSessionFiles(result.files.filter(file => file.channelName === session));
      } catch { /* Message attachments remain usable when storage is unavailable. */ }
    };
    void refresh();
    const timer = setInterval(refresh, 10000);
    return () => { stopped = true; clearInterval(timer); };
  }, [client, session, attachmentStamp]);
  const openArtifact = (file: Artifact) => {
    if (!file.fileId) { openDocument(file.filename); return; }
    const request = ++documentRequest.current;
    const owner = project;
    setPreview({ name: file.filename, text: t("正在加载文档…"), source: t("项目文件存储") });
    void run(async () => {
      try {
        const response = await client!.fetchFile(file.fileId!, AbortSignal.timeout(15000));
        const blob = await response.blob();
        if (blob.size > 2 * 1024 * 1024) throw new Error(t("文件过大，无法预览"));
        const text = await blob.text();
        if (request === documentRequest.current && owner && projectRef.current && projectKey(projectRef.current) === projectKey(owner))
          setPreview({ name: file.filename, text, source: t("项目文件存储") });
      } catch (error) {
        if (request === documentRequest.current)
          setPreview({ name: file.filename, text: error instanceof Error ? error.message : String(error), source: t("无法打开此文档") });
        throw error;
      }
    });
  };
  const [preferredPanels, setPreferredPanels] = useState(() => readPanelWidths(readPreference("agentteams:panel-widths", DEFAULT_PANELS)));
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => remember("agentteams:panel-widths", preferredPanels), 150);
    return () => clearTimeout(timer);
  }, [preferredPanels]);
  const panels = panelLayout(preferredPanels, viewportWidth, artifactsOpen || !!preview);
  const waiting = useMemo(
    () => waitingRequests(messages, available),
    [messages, available],
  );
  const runtimeNeed = runtimeGaps(runtime, apiOnline);
  const needsRuntime =
    runtimeNeed.node || runtimeNeed.python || runtimeNeed.packages;
  useEffect(() => {
    if (!needsRuntime) return;
    const timer = setInterval(() => {
      void refreshRuntime().catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [needsRuntime, refreshRuntime]);
  const requestAgain = async (response: WorkspaceMessage) => {
    const original = originalRequest(messages, response, selfEmail);
    if (!original || !client || !project) throw new Error(t("找不到可重新请求的原始消息"));
    const owner = projectKey(project);
    if (nativeAvailable() && !project.endpoint) await native("connector", { action: "start", payload: {} });
    const files = Array.isArray(original.metadata?.attachments) ? original.metadata.attachments : [];
    const attachments = files.flatMap((value: unknown) => {
      if (!value || typeof value !== "object") return [];
      const file = value as Record<string, unknown>;
      const id = file.fileId || file.file_id;
      return typeof id === "string" && typeof file.filename === "string" ? [{fileId: id, filename: file.filename, contentType: typeof file.contentType === "string" ? file.contentType : "application/octet-stream", url: client.getFileUrl(id)}] : [];
    });
    const event = await client.sendMessage(original.sessionId, `@${response.senderName}\n${original.content}`, selfName, [response.senderName], attachments, selfEmail);
    if (projectRef.current && projectKey(projectRef.current) === owner && sessionRef.current === original.sessionId) setMessages(current => mergeTranscript(current, [eventToMessage(event)]));
  };
  const turns = useMemo(() => groupTranscript(messages), [messages]);
  const markers = useMemo(() => turnMarkers(turns), [turns]);
  const markerIds = useMemo(() => new Set(markers.map((turn) => turn.id)), [markers]);
  useEffect(() => {
    const root = scroll.current;
    if (!root || markers.length < 2) return;
    const nodes = [...root.querySelectorAll<HTMLElement>("[data-turn]")];
    const seen = new Map(nodes.map((node, index) => [node, index]));
    const observer = new IntersectionObserver((entries) => {
      const hit = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => entry.target as HTMLElement)
        .sort((a, b) => (seen.get(a) ?? 0) - (seen.get(b) ?? 0))[0];
      if (hit?.dataset.turn) setActiveTurn(hit.dataset.turn);
    }, { root, threshold: 0.2 });
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [markers, session]);
  const agentCount = agents.filter((a) => a.status === "online").length;
  return (
    <FileMenuProvider key={activeSlug} resolve={resolveMenuFile}>
    <MarkdownLinkContext.Provider value={openDocument}>
    <div className="app-shell" style={{ "--sidebar-width": `${panels.sidebar}px`, "--artifacts-width": `${panels.artifacts}px` } as CSSProperties}>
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
              <div className="project-row" key={projectKey(p)}>
                <button onClick={() => selectProject(projectKey(p))}>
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
                {projectKey(p) === activeSlug && (
                  <IconButton
                    title={
                      p.directory || p.endpoint ? t("项目配置") : t("转为项目")
                    }
                    onClick={() => {
                      setSwitcher(false);
                      setOverlay(
                        p.directory || p.endpoint ? "agents" : "convert",
                      );
                    }}
                  >
                    <Settings2 />
                  </IconButton>
                )}
                <IconButton
                  title={t("删除项目")}
                  onClick={() => void removeProject(p)}
                >
                  <Trash2 />
                </IconButton>
              </div>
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
            <div
              className="session-row"
              key={channelName(s)}
              onContextMenu={(event) => {
                event.preventDefault();
                setSessionMenu({
                  x: Math.min(event.clientX, window.innerWidth - 288),
                  y: Math.min(event.clientY, window.innerHeight - 196),
                  channel: channelName(s),
                  title: s.title || t("未命名会话"),
                  participants: s.participants || [],
                  renaming: false,
                });
              }}
            >
              <button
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
              <IconButton
                title={t("删除会话")}
                onClick={() => void removeSession(channelName(s))}
              >
                <Trash2 />
              </IconButton>
            </div>
          ))}
          {!sessions.length && (
            <p className="sidebar-hint">
              {loading ? t("正在读取会话…") : t("从一个新会话开始")}
            </p>
          )}
        </nav>
        {sessionMenu && (
          <div
            className="file-context-menu"
            role="menu"
            style={{ left: sessionMenu.x, top: sessionMenu.y }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {sessionMenu.renaming ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void renameSession(sessionMenu.channel, sessionMenu.title);
                }}
              >
                <input
                  autoFocus
                  aria-label={t("会话名称")}
                  value={sessionMenu.title}
                  onChange={(event) =>
                    setSessionMenu({ ...sessionMenu, title: event.target.value })
                  }
                />
              </form>
            ) : (
              <>
                <button
                  role="menuitem"
                  onClick={() =>
                    void reloadSession(
                      sessionMenu.channel,
                      sessionMenu.participants,
                    )
                  }
                >
                  {t("重新加载")}
                </button>
                <button
                  role="menuitem"
                  onClick={() =>
                    setSessionMenu({ ...sessionMenu, renaming: true })
                  }
                >
                  {t("重命名")}
                </button>
                <button
                  role="menuitem"
                  onClick={() =>
                    void copySession(sessionMenu.channel, sessionMenu.title)
                  }
                >
                  {t("复制为 Markdown")}
                </button>
                <button
                  role="menuitem"
                  className="session-menu-danger"
                  onClick={() => void removeSession(sessionMenu.channel)}
                >
                  {t("永久删除")}
                </button>
              </>
            )}
          </div>
        )}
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
            title={t("应用设置")}
            onClick={() => setOverlay("settings")}
          >
            <Settings />
          </IconButton>
        </div>
        <PanelResizeHandle side="right" label={t("调整会话栏宽度")} value={panels.sidebar} min={panels.sidebarMin} max={panels.sidebarMax} onChange={sidebar => setPreferredPanels(current => ({ ...current, sidebar }))} onReset={() => setPreferredPanels(current => ({ ...current, sidebar: DEFAULT_PANELS.sidebar }))} />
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
            {!project?.directory && !project?.endpoint ? (
              <button
                className="subtle-button"
                disabled={!project}
                onClick={() => setOverlay("convert")}
              >
                <FolderOpen size={15} />
                {" " + t("转为项目") + " "}
              </button>
            ) : (
              <>
                <button
                  className="subtle-button"
                  onClick={() => setOverlay("agents")}
                >
                  <Settings2 size={15} />
                  {" " + t("项目配置") + " "}
                </button>
                {!!project?.directory && !project?.endpoint && (
                  <button
                    className="subtle-button"
                    onClick={() => setOverlay("settings")}
                  >
                    <Share2 size={15} />
                    {" " + t("局域网邀请") + " "}
                  </button>
                )}
              </>
            )}
            <IconButton
              title={t("产物预览")}
              onClick={() => {
                const open = artifactsOpen || !!preview;
                setArtifactsOpen(!open);
                if (open) setPreview(null);
              }}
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
        {needsRuntime && (
          <section className="runtime-setup">
            <div>
              <h2>{t("还需要本机运行环境")}</h2>
              <p>
                {t(
                  "会话和项目保存在本机，需要 Python 3.12 或更新版本。连接本机智能体需要 Node.js 18 或更新版本。安装完成后点重新检测。",
                )}
              </p>
            </div>
            {runtimeNeed.python && (
              <div className="runtime-row">
                <span>{t("未找到 Python 3.12 或更新版本")}</span>
                <button
                  className="primary-button"
                  onClick={() => openRuntime("python")}
                >
                  {t("下载 Python")}
                </button>
              </div>
            )}
            {runtimeNeed.packages && (
              <div className="runtime-row">
                <span>
                  {t(
                    "Python 已安装，还没有本应用需要的库。安装需要网络，可能要几分钟。",
                  )}
                </span>
                <button
                  className="primary-button"
                  disabled={preparingRuntime || busy}
                  onClick={installRuntime}
                >
                  {preparingRuntime ? t("正在安装后端依赖…") : t("安装后端依赖")}
                </button>
              </div>
            )}
            {runtimeNeed.node && (
              <div className="runtime-row">
                <span>{t("未找到 Node.js 18 或更新版本")}</span>
                <button
                  className="primary-button"
                  onClick={() => openRuntime("node")}
                >
                  {t("下载 Node.js")}
                </button>
              </div>
            )}
            <button className="subtle-button" onClick={recheckRuntime}>
              {t("重新检测")}
            </button>
          </section>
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
                <div
                  className={`message-scroll${markers.length > 1 ? " has-turns" : ""}`}
                  ref={scroll}
                >
                  {markers.length > 1 && (
                    <nav className="turn-rail" aria-label={t("对话定位")}>
                      <div
                        className="turn-rail-track"
                        style={{ "--turns": markers.length } as CSSProperties}
                      >
                      {markers.map((turn) => (
                        <button
                          key={turn.id}
                          type="button"
                          className={activeTurn === turn.id ? "is-active" : undefined}
                          title={t("跳到此轮")}
                          aria-current={activeTurn === turn.id ? "true" : undefined}
                          onClick={() => {
                            setActiveTurn(turn.id);
                            scroll.current
                              ?.querySelector<HTMLElement>(`[data-turn="${CSS.escape(turn.id)}"]`)
                              ?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                        >
                          <span className="turn-card">
                            <strong>
                              {turn.senderType === "human"
                                ? turn.senderName || t("我")
                                : selectedLabel(turn.senderName)}
                            </strong>
                            <span>{turn.text}</span>
                          </span>
                        </button>
                      ))}
                      </div>
                    </nav>
                  )}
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
                            const rows = await fillTraces(
                              client!,
                              session,
                              result.events,
                              false,
                            );
                            setMessages((current) =>
                              mergeTranscript(current, rows),
                            );
                            setHasEarlier(result.has_more);
                          })
                        }
                      >
                        {" " + t("加载更早的消息") + " "}
                      </button>
                    )}
                    {turns.map((item) =>
                      item.kind === "working" ? (
                        <div key={item.id} className="thought-pending">
                          <div className="message-avatar">
                            <AgentIcon
                              type={
                                agents.find(
                                  (a) => a.agentName === item.senderName,
                                )?.agentType
                              }
                              size={20}
                            />
                          </div>
                          <ExecutionTrail
                            live
                            liveName={selectedLabel(item.senderName)}
                            traces={item.traces}
                            agents={mentionAgents}
                          />
                        </div>
                      ) : item.message.metadata?.routing_assignment ? (
                        <div key={item.message.messageId} className="assignment-event">
                          <AtSign size={13} />
                          {t("已交给 {0}", {
                            0: selectedLabel(
                              String(
                                (
                                  item.message.metadata.routing_assignment as {
                                    agent?: string;
                                  }
                                ).agent || "Agent",
                              ),
                            ),
                          })}
                          <span>{time(item.message.createdAt)}</span>
                        </div>
                      ) : (
                        <article
                          key={item.message.messageId}
                          data-ui-message
                          data-turn={markerIds.has(item.message.messageId) ? item.message.messageId : undefined}
                          className={`message ${item.message.senderType === "human" ? "human" : "agent"}`}
                        >
                          <div className="message-avatar">
                            {item.message.senderType === "human" ? (
                              Array.from(
                                (isOwnMessage(item.message, selfEmail)
                                  ? selfName
                                  : item.message.senderName || t("我")
                                ).trim(),
                              )[0]
                            ) : (
                              <AgentIcon
                                type={
                                  agents.find(
                                    (a) => a.agentName === item.message.senderName,
                                  )?.agentType
                                }
                                size={20}
                              />
                            )}
                          </div>
                          <div className="message-body">
                            <div className="message-meta">
                              <strong>
                                {item.message.senderType === "human"
                                  ? isOwnMessage(item.message, selfEmail)
                                    ? selfName
                                    : item.message.senderName || t("我")
                                  : selectedLabel(item.message.senderName)}
                              </strong>
                              <span>
                                {item.message.senderType !== "human" &&
                                  (agents.find(
                                    (a) => a.agentName === item.message.senderName,
                                  )?.nodeId
                                    ? t("设备 ·") + " "
                                    : t("智能体 ·") + " ")}
                                {time(item.message.createdAt)}
                              </span>
                            </div>
                            <ExecutionTrail
                              traces={item.traces}
                              until={item.message.createdAt}
                              agents={mentionAgents}
                            />
                            <Markdown
                              content={item.message.content}
                              agents={mentionAgents}
                            />
                            {(item.message.messageType || "chat") === "chat" && !item.message.metadata?.recalled && <ChatMessageActions
                              message={item.message}
                              onQuote={() => { setDraft(current => `${current}${current ? "\n\n" : ""}${item.message.content.split("\n").map(line => `> ${line}`).join("\n")}\n\n`); requestAnimationFrame(() => input.current?.focus()); }}
                              onRegenerate={item.message.senderType !== "human" && originalRequest(messages, item.message, selfEmail) ? () => requestAgain(item.message) : undefined}
                            />}
                            <MessageAssignment
                              key={`${projectKey(project!)}/${item.message.messageId}`}
                              message={item.message}
                              agents={agents}
                              client={client!}
                              senderEmail={
                                project?.memberEmail || "local@localhost"
                              }
                              participants={activeSession?.participants || []}
                            />
                            {Array.isArray(item.message.metadata?.attachments) &&
                              (
                                item.message.metadata.attachments as {
                                  fileId?: string;
                                  file_id?: string;
                                  filename: string;
                                }[]
                              ).map((f, i) => (
                                <FileContextTarget key={i} target={{ fileId: f.fileId || f.file_id, name: f.filename }}>
                                <button
                                  className="attachment"
                                  key={i}
                                  onClick={() => openArtifact({ fileId: f.fileId || f.file_id, filename: f.filename })}
                                >
                                  <FileText size={15} />
                                  {f.filename}
                                </button>
                                </FileContextTarget>
                              ))}
                          </div>
                        </article>
                      ),
                    )}
                    {waiting.map(({agent, message}) => <div key={`${message.messageId}/${agent}`} className="agent-waiting">
                      <ThinkingLoader phases={[t("已发送，等待{0}的执行状态", {0: selectedLabel(agent)})]} phase={0} size="sm" />
                      <button
                        type="button"
                        className="wait-cancel"
                        disabled={busy}
                        aria-label={t("取消等待 {0}", {0: selectedLabel(agent)})}
                        onClick={() => void cancelWait(agent, message.messageId)}
                      >
                        {t("取消")}
                      </button>
                    </div>)}
                    {sending && <div className="agent-waiting"><ThinkingLoader phases={[t("正在发送消息…")]} phase={0} size="sm" /></div>}
                    <div ref={end} />
                  </div>
                </div>
                <div className="composer-area">
                  <div className="composer">
                    {mentionOpen && (
                      <div
                        className="mention-menu"
                        role="listbox"
                        aria-label={t("选择智能体")}
                      >
                        <div className="eyebrow">
                          {t("选择参与协作的智能体")}
                        </div>
                        {available.length && choices.length ? (
                          choices.map((a, i) => (
                            <button
                              key={a.agentName}
                              role="option"
                              aria-selected={i === focusedMention}
                              className={i === focusedMention ? "focused" : ""}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => placeMention(a.agentName)}
                            >
                              <AgentIcon type={a.agentType} size={18} />
                              <span>@{a.agentName}</span>
                              <small>
                                {a.displayName && a.displayName !== a.agentName
                                  ? a.displayName
                                  : a.nodeId
                                    ? t("设备智能体")
                                    : a.agentType || t("云端 API")}
                              </small>
                            </button>
                          ))
                        ) : available.length ? (
                          <p className="muted">{t("没有匹配的智能体")}</p>
                        ) : (
                          <button
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setMentionHidden(true);
                              setOverlay("agents");
                            }}
                          >
                            <Plus size={15} />
                            {" " + t("连接智能体") + " "}
                          </button>
                        )}
                      </div>
                    )}
                    {attachments.length > 0 && (
                      <div className="composer-chips">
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
                    <div className="composer-field">
                      <div
                        ref={highlight}
                        className="composer-highlight"
                        aria-hidden
                      >
                        {mentionSpans(draft, mentionAgents).map((part, i) =>
                          part.agentName ? (
                            <span className="agent-mention" key={i}>
                              {part.text}
                            </span>
                          ) : (
                            <span key={i}>{part.text}</span>
                          ),
                        )}
                        {"\n"}
                      </div>
                      <textarea
                        ref={input}
                        aria-label={t("消息")}
                        placeholder={t("发送消息，输入 @ 点名智能体…")}
                        value={draft}
                        disabled={!project}
                        onChange={(e) => {
                          const value = e.target.value;
                          const pos = e.target.selectionStart ?? 0;
                          const next = mentionQuery(value, pos);
                          setDraft(value);
                          setCaret(pos);
                          if (
                            !next ||
                            !activeMention ||
                            next.start !== activeMention.start ||
                            next.query !== activeMention.query
                          )
                            setMentionIndex(0);
                          setMentionHidden((hidden) => {
                            if (!next) return true;
                            if (
                              !activeMention ||
                              next.start !== activeMention.start ||
                              next.query !== activeMention.query
                            )
                              return false;
                            return hidden;
                          });
                        }}
                        onSelect={(e) =>
                          setCaret(e.currentTarget.selectionStart ?? 0)
                        }
                        onScroll={(e) => {
                          if (highlight.current)
                            highlight.current.scrollTop =
                              e.currentTarget.scrollTop;
                        }}
                        onKeyDown={(e) => {
                          if (mentionOpen && !e.nativeEvent.isComposing) {
                            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                              e.preventDefault();
                              setMentionIndex((i) =>
                                choices.length
                                  ? (i +
                                      (e.key === "ArrowDown" ? 1 : -1) +
                                      choices.length) %
                                    choices.length
                                  : 0,
                              );
                              return;
                            }
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              const agent = choices[focusedMention];
                              if (agent) placeMention(agent.agentName);
                              else if (!available.length) setOverlay("agents");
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
                          if (e.key === "Escape") setMentionHidden(true);
                        }}
                      />
                    </div>
                    <div className="composer-toolbar">
                      <div>
                        <button
                          onClick={() => {
                            const el = input.current;
                            const pos = el?.selectionStart ?? caret;
                            const endPos = el?.selectionEnd ?? pos;
                            const next =
                              draft.slice(0, pos) + "@" + draft.slice(endPos);
                            const nextCaret = pos + 1;
                            setDraft(next);
                            setCaret(nextCaret);
                            setMentionHidden(false);
                            requestAnimationFrame(() => {
                              el?.focus();
                              el?.setSelectionRange(nextCaret, nextCaret);
                            });
                          }}
                        >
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
          {(artifactsOpen || preview) && (
            <div className="artifact-pane">
              <PanelResizeHandle side="left" label={t("调整产物栏宽度")} value={panels.artifacts} min={panels.artifactsMin} max={panels.artifactsMax} onChange={artifacts => setPreferredPanels(current => ({ ...current, artifacts }))} onReset={() => setPreferredPanels(current => ({ ...current, artifacts: DEFAULT_PANELS.artifacts }))} />
            <ArtifactPanel artifacts={artifacts} preview={preview} project={project} messages={messages} session={session} onOpen={openArtifact} onPreview={setPreview} onClose={() => { setArtifactsOpen(false); setPreview(null); ++documentRequest.current; }} />
            </div>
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
          client={client}
          busy={busy}
          run={run}
          onClose={close}
          onPair={() => setOverlay("pair")}
          onSaved={async (saved) => {
            const directoryChanged = saved.directory !== project?.directory;
            await refreshProjects();
            if (nativeAvailable() && !saved.endpoint && directoryChanged)
              await native("connector", {
                action: "rebind",
                payload: { project: saved },
              });
            setNotice(t("项目配置已保存"));
          }}
          onConvert={() => setOverlay("convert")}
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
          displayName={displayName}
          setDisplayName={(value) => {
            const next = value.slice(0, 32);
            setDisplayName(next);
            remember("oa:minimal:display-name", next.trim());
          }}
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
    </MarkdownLinkContext.Provider>
    </FileMenuProvider>
  );
}
