import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
} from "react";
import {
  ArrowUp,
  AtSign,
  CornerDownLeft,
  FileText,
  Folder,
  Loader2,
  Paperclip,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { AgentIcon } from "./Brand";
import { native, nativeAvailable, type DeviceStatus, type Project } from "./api";
import {
  base64ToImageFile,
  extractClipboardFiles,
  inspectPastedText,
  isImageAttachment,
  pastedTextToFile,
  shouldAttachPastedText,
  type ClipboardImagePayload,
  type PastedTextStats,
} from "./clipboard";
import { useI18n } from "./i18n";
import { mentionQuery, mentionSpans, type MentionAgent } from "./mentions";
import type { Client, Preview, Run } from "./model";
import type { WorkspaceAgent, WorkspaceFile } from "../lib/types";

export interface ComposerHandle {
  focus: () => void;
  appendQuote: (content: string) => void;
  appendReference: (filename: string) => void;
  clear: () => void;
}

export const Composer = forwardRef<
  ComposerHandle,
  {
    resetKey: string;
    project?: Project;
    device: DeviceStatus | null;
    client: Client | null;
    session: string;
    available: WorkspaceAgent[];
    mentionAgents: MentionAgent[];
    busy: boolean;
    apiOnline: boolean;
    run: Run;
    onSend: (text: string, attachments: WorkspaceFile[]) => Promise<boolean>;
    onOpenAgents: () => void;
    onPreview?: (preview: Preview) => void;
  }
>(function Composer(
  {
    resetKey,
    project,
    device,
    client,
    session,
    available,
    mentionAgents,
    busy,
    apiOnline,
    run,
    onSend,
    onOpenAgents,
    onPreview,
  },
  ref,
) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionHidden, setMentionHidden] = useState(false);
  const [attachments, setAttachments] = useState<WorkspaceFile[]>([]);
  const [pastedTexts, setPastedTexts] = useState<
    Record<string, PastedTextStats>
  >({});
  const pastedSeq = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft("");
    setCaret(0);
    setMentionIndex(0);
    setMentionHidden(false);
    setAttachments([]);
    setPastedTexts({});
  }, [resetKey]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        input.current?.focus();
      },
      appendQuote: (content: string) => {
        setDraft(
          (current) =>
            `${current}${current ? "\n\n" : ""}${content
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n")}\n\n`,
        );
        requestAnimationFrame(() => input.current?.focus());
      },
      appendReference: (name: string) => {
        setDraft((d) =>
          t("{0}{1}请查看文件：{2}", {
            "0": d,
            "1": d ? "\n" : "",
            "2": name,
          }),
        );
        requestAnimationFrame(() => input.current?.focus());
      },
      clear: () => {
        setDraft("");
        setCaret(0);
        setAttachments([]);
        setPastedTexts({});
        setMentionHidden(false);
      },
    }),
    [t],
  );

  const activeMention = useMemo(() => mentionQuery(draft, caret), [draft, caret]);
  const mentionOpen = !!activeMention && !mentionHidden;
  const choices = useMemo(() => {
    if (!mentionOpen || !activeMention) return [];
    const query = activeMention.query.toLowerCase();
    return available.filter(
      (agent) =>
        agent.agentName.toLowerCase().includes(query) ||
        (agent.displayName || "").toLowerCase().includes(query),
    );
  }, [mentionOpen, activeMention, available]);
  const focusedMention = choices.length ? mentionIndex % choices.length : 0;

  const spans = useMemo(
    () => mentionSpans(draft, mentionAgents),
    [draft, mentionAgents],
  );

  const attach = (files: FileList | File[] | null) => {
    if (!client || !files || !files.length) return;
    const list = Array.from(files);
    void run(async () => {
      const result = await Promise.all(
        list.map((f) => client.uploadFile(f, session || undefined)),
      );
      setAttachments((current) => [...current, ...result]);
    });
  };

  const attachPastedText = (rawText: string) => {
    if (!client) return;
    const stats = inspectPastedText(rawText);
    const index = pastedSeq.current++;
    const file = pastedTextToFile(stats.text, index);
    void run(async () => {
      const uploaded = await client.uploadFile(file, session || undefined);
      setAttachments((current) => [...current, uploaded]);
      setPastedTexts((current) => ({ ...current, [uploaded.id]: stats }));
    });
  };

  const removeAttachment = (fileId: string) => {
    setAttachments((current) => current.filter((a) => a.id !== fileId));
    setPastedTexts((current) => {
      if (!(fileId in current)) return current;
      const next = { ...current };
      delete next[fileId];
      return next;
    });
  };

  const convertPastedToInline = (fileId: string) => {
    const meta = pastedTexts[fileId];
    if (!meta) return;
    const el = input.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const next = draft.slice(0, start) + meta.text + draft.slice(end);
    const nextCaret = start + meta.text.length;
    setDraft(next);
    setCaret(nextCaret);
    removeAttachment(fileId);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!client || !project) return;
    const { files, preventDefault } = extractClipboardFiles(
      event.clipboardData,
    );
    if (files.length > 0) {
      if (preventDefault) event.preventDefault();
      attach(files);
      return;
    }
    const plainText = event.clipboardData?.getData("text/plain") || "";
    if (shouldAttachPastedText(plainText)) {
      event.preventDefault();
      attachPastedText(plainText);
      return;
    }
    if (!plainText && nativeAvailable()) {
      void native<ClipboardImagePayload | null>("clipboard_image")
        .then((payload) => {
          if (payload?.dataBase64) attach([base64ToImageFile(payload)]);
        })
        .catch(() => {});
    }
  };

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

  const submit = async () => {
    if ((!draft.trim() && attachments.length === 0) || busy || !apiOnline) return;
    const sent = await onSend(draft.trim(), attachments);
    if (sent) {
      setDraft("");
      setCaret(0);
      setAttachments([]);
      setPastedTexts({});
      setMentionHidden(false);
    }
  };

  return (
    <div className="composer-area">
      <div
        className="composer"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
          }
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
            attach(e.dataTransfer.files);
          }
        }}
      >
        {mentionOpen && (
          <div
            className="mention-menu"
            role="listbox"
            aria-label={t("选择智能体")}
          >
            <div className="eyebrow">{t("选择参与协作的智能体")}</div>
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
                  onOpenAgents();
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
            {attachments.map((f) => {
              const labelName = f.filename.split("/").pop() || f.filename;
              const isImg = client && isImageAttachment(f);
              const pasted = pastedTexts[f.id];
              if (pasted) {
                const statsLabel = t("{0} 行 · {1} 字", {
                  "0": String(pasted.lineCount),
                  "1": String(pasted.charCount),
                });
                return (
                  <div
                    className="chip chip-pasted"
                    key={f.id}
                    title={f.filename}
                  >
                    <button
                      type="button"
                      className="chip-pasted-body"
                      aria-label={t("预览粘贴文本 {0}", { "0": labelName })}
                      onClick={() =>
                        onPreview?.({
                          name: labelName,
                          text: pasted.text,
                          source: t("粘贴文本 · {0}", { "0": statsLabel }),
                          kind: "text",
                          tab: "artifacts",
                          fileId: f.id,
                          revision: Date.now(),
                        })
                      }
                    >
                      <span className="chip-pasted-head">
                        <FileText size={12} />
                        <strong>{t("粘贴文本")}</strong>
                        <span className="chip-pasted-stats">{statsLabel}</span>
                      </span>
                      {pasted.snippet && (
                        <span className="chip-pasted-snippet">
                          {pasted.snippet}
                        </span>
                      )}
                    </button>
                    <div className="chip-pasted-actions">
                      <button
                        type="button"
                        className="chip-action-inline"
                        title={t("改为正文粘贴")}
                        aria-label={t("改为正文粘贴")}
                        onClick={() => convertPastedToInline(f.id)}
                      >
                        <CornerDownLeft size={12} />
                        <span>{t("正文")}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t("移除 {0}", {
                          "0": f.filename,
                        })}
                        onClick={() => removeAttachment(f.id)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <span className="chip" key={f.id} title={f.filename}>
                  {isImg ? (
                    <img
                      className="chip-thumb"
                      src={client.getFileUrl(f.id)}
                      alt={labelName}
                    />
                  ) : (
                    <FileText size={12} />
                  )}
                  <span>{labelName}</span>
                  <button
                    type="button"
                    aria-label={t("移除 {0}", {
                      "0": f.filename,
                    })}
                    onClick={() => removeAttachment(f.id)}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        )}
        <div className="composer-field">
          <div ref={highlight} className="composer-highlight" aria-hidden>
            {spans.map((part, i) =>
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
            onPaste={handlePaste}
            onChange={(e) => {
              const value = e.target.value;
              const pos = e.target.selectionStart ?? 0;
              setDraft(value);
              if (value.includes("@") || activeMention) {
                const next = mentionQuery(value, pos);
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
              } else {
                if (caret !== 0) setCaret(0);
                if (!mentionHidden) setMentionHidden(true);
              }
            }}
            onSelect={(e) => {
              if (draft.includes("@")) {
                setCaret(e.currentTarget.selectionStart ?? 0);
              }
            }}
            onScroll={(e) => {
              if (highlight.current)
                highlight.current.scrollTop = e.currentTarget.scrollTop;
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
                  else if (!available.length) onOpenAgents();
                  return;
                }
              }
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit();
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
                const next = draft.slice(0, pos) + "@" + draft.slice(endPos);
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
            disabled={
              (!draft.trim() && attachments.length === 0) || busy || !apiOnline
            }
            onClick={() => void submit()}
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
            <span title={project.directory}>{project.directory}</span>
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
  );
});
