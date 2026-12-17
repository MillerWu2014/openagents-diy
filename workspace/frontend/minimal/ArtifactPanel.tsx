import { FileText, Folder, FolderOpen, X } from "lucide-react";
import { Markdown } from "./Markdown";
import { FileContextTarget } from "./FileMenu";
import { IconButton } from "./components";
import { useI18n } from "./i18n";
import { changedPaths } from "./changes";
import { native, nativeAvailable, type Project } from "./api";
import { useEffect, useMemo, useState } from "react";
import type { Artifact } from "./artifacts";
import type { FileEntry, Preview } from "./model";
import type { WorkspaceMessage } from "../lib/types";

type GitFile = {
  path: string;
  added: number;
  removed: number;
  untracked: boolean;
};
type GitState = { repo: boolean; files: GitFile[] };

export function ArtifactPanel({
  artifacts,
  preview,
  project,
  messages = [],
  session = "",
  onOpen,
  onPreview,
  onClose,
}: {
  artifacts: Artifact[];
  preview: Preview | null;
  project?: Project;
  messages?: WorkspaceMessage[];
  session?: string;
  onOpen: (file: Artifact) => void;
  onPreview?: (preview: Preview) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const directory = project?.directory || "";
  const local = !!directory && !project?.endpoint && nativeAvailable();
  const mentioned = useMemo(
    () => changedPaths(messages, session, directory),
    [messages, session, directory],
  );
  const [tab, setTab] = useState<"artifacts" | "files" | "changes">("artifacts");
  const [folder, setFolder] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [git, setGit] = useState<GitState | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    setFolder("");
  }, [directory]);
  useEffect(() => {
    if (!local) return;
    let stop = false;
    void native<FileEntry[]>("list_files", { root: directory, relative: folder })
      .then((rows) => {
        if (!stop) setEntries(rows);
      })
      .catch((error) => {
        if (!stop) setNote(error instanceof Error ? error.message : String(error));
      });
    return () => {
      stop = true;
    };
  }, [local, directory, folder]);
  useEffect(() => {
    if (!local) return;
    let stop = false;
    void native<GitState>("git_status", { root: directory })
      .then((rows) => {
        if (!stop) setGit(rows);
      })
      .catch((error) => {
        if (!stop) setNote(error instanceof Error ? error.message : String(error));
      });
    return () => {
      stop = true;
    };
  }, [local, directory, mentioned.join("\n")]);
  const changes = useMemo(() => {
    const blob = messages
      .filter((message) => message.sessionId === session)
      .map(
        (message) =>
          `${message.content}\n${JSON.stringify(message.metadata || {})}`,
      )
      .join("\n");
    const paths = [...mentioned];
    for (const file of git?.files || []) {
      if (file.path && blob.includes(file.path) && !paths.includes(file.path))
        paths.push(file.path);
    }
    const byPath = new Map((git?.files || []).map((file) => [file.path, file]));
    return paths.map(
      (path) =>
        byPath.get(path) || { path, added: 0, removed: 0, untracked: false },
    );
  }, [mentioned, git, messages, session]);
  const changed = new Set(changes.map((file) => file.path));
  const openPath = async (path: string) => {
    if (!onPreview || !local) return;
    const name = path.split("/").pop() || path;
    if (changed.has(path) && git?.repo !== false) {
      const text = await native<string>("git_file_diff", {
        root: directory,
        relative: path,
      });
      onPreview({
        name,
        text,
        source: t("与上次提交的差异"),
        kind: "diff",
      });
      return;
    }
    const text = await native<string>("read_file", {
      root: directory,
      relative: path,
    });
    onPreview({
      name,
      text,
      source: t("本地目录 · {0}", { "0": path }),
    });
  };
  const desktopHint = t(
    "请在 Tauri 桌面应用中访问本地文件。附件与产物可在浏览器中查看。",
  );
  return (
    <aside className="inspector" aria-label={t("产物")}>
      <header>
        <div className="inspector-tabs" role="tablist">
          <button
            type="button"
            aria-pressed={tab === "artifacts"}
            onClick={() => setTab("artifacts")}
          >
            {t("产物")} ({artifacts.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === "files"}
            onClick={() => setTab("files")}
          >
            {t("文件")}
          </button>
          <button
            type="button"
            aria-pressed={tab === "changes"}
            onClick={() => setTab("changes")}
          >
            {t("变更")}
            {changes.length ? ` (${changes.length})` : ""}
          </button>
        </div>
        <IconButton title={t("关闭预览")} onClick={onClose}>
          <X />
        </IconButton>
      </header>
      {tab === "artifacts" &&
        (artifacts.length ? (
          <div className="artifact-list" aria-label={t("当前会话文件")}>
            {artifacts.map((file) => (
              <FileContextTarget
                key={file.fileId || file.filename}
                target={{
                  fileId: file.fileId,
                  href: file.fileId ? undefined : file.filename,
                  name: file.filename,
                }}
              >
                <button
                  className="artifact-item"
                  title={file.filename}
                  onClick={() => onOpen(file)}
                >
                  <FileText size={16} />
                  <span>{file.filename.split("/").pop()}</span>
                </button>
              </FileContextTarget>
            ))}
          </div>
        ) : (
          <p className="muted inspector-empty">
            {t("当前会话暂无产物，生成的文件会自动显示在这里。")}
          </p>
        ))}
      {tab === "files" &&
        (local ? (
          <>
            <div className="inspector-source">
              <FolderOpen size={14} /> {folder || t("项目根目录")}
              {folder && (
                <button
                  type="button"
                  onClick={() =>
                    setFolder(folder.split("/").slice(0, -1).join("/"))
                  }
                >
                  {t("上一级")}
                </button>
              )}
            </div>
            <div className="artifact-list" aria-label={t("文件")}>
              {entries.map((entry) => (
                <button
                  key={entry.path}
                  className="artifact-item"
                  title={entry.path}
                  onClick={() =>
                    entry.directory
                      ? setFolder(entry.path)
                      : void openPath(entry.path).catch((error) =>
                          setNote(String(error)),
                        )
                  }
                >
                  {entry.directory ? <Folder size={16} /> : <FileText size={16} />}
                  <span>{entry.name}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="muted inspector-empty">{desktopHint}</p>
        ))}
      {tab === "changes" &&
        (local ? (
          changes.length ? (
            <div className="artifact-list" aria-label={t("变更")}>
              {git?.repo === false && (
                <p className="muted inspector-empty">
                  {t("此目录不是 Git 仓库，无法比较差异。")}
                </p>
              )}
              {changes.map((file) => (
                <button
                  key={file.path}
                  className="artifact-item"
                  title={file.path}
                  onClick={() =>
                    void openPath(file.path).catch((error) =>
                      setNote(String(error)),
                    )
                  }
                >
                  <FileText size={16} />
                  <span>{file.path}</span>
                  <small className="change-stat">
                    {file.added > 0 && <em className="add">+{file.added}</em>}
                    {file.removed > 0 && <em className="del">−{file.removed}</em>}
                  </small>
                </button>
              ))}
            </div>
          ) : (
            <p className="muted inspector-empty">
              {t("对话中还没有改动文件。")}
            </p>
          )
        ) : (
          <p className="muted inspector-empty">{desktopHint}</p>
        ))}
      {note && <p className="muted inspector-empty">{note}</p>}
      {preview ? (
        <>
          <div className="inspector-source">
            <strong>{preview.name}</strong>
            <br />
            {preview.source}
          </div>
          {preview.kind === "diff" ? (
            <DiffText text={preview.text} empty={t("没有未提交的差异")} />
          ) : /\.(md|markdown)$/i.test(preview.name) ? (
            <Markdown content={preview.text || t("此文件为空")} />
          ) : (
            <pre
              className={
                /\.(txt|text)$/i.test(preview.name) ? "preview-text" : undefined
              }
            >
              {preview.text || t("此文件为空")}
            </pre>
          )}
        </>
      ) : tab === "changes" && changes.length > 0 ? (
        <p className="muted inspector-empty">{t("选择一项变更以查看差异")}</p>
      ) : (
        tab === "artifacts" &&
        artifacts.length > 0 && (
          <p className="muted inspector-empty">{t("选择文件以查看内容")}</p>
        )
      )}
    </aside>
  );
}

function DiffText({ text, empty }: { text: string; empty: string }) {
  if (!text.trim()) return <p className="muted inspector-empty">{empty}</p>;
  return (
    <pre className="diff-view">
      {text.split("\n").map((line, index) => {
        const kind =
          line.startsWith("diff ") ||
          line.startsWith("index ") ||
          line.startsWith("@@") ||
          line.startsWith("+++") ||
          line.startsWith("---")
            ? "meta"
            : line.startsWith("+")
              ? "add"
              : line.startsWith("-")
                ? "del"
                : "ctx";
        return (
          <span key={index} className={`diff-${kind}`}>
            {line || " "}
          </span>
        );
      })}
    </pre>
  );
}
