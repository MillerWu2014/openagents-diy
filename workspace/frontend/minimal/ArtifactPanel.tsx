import { FileText, Folder, FolderOpen, RefreshCw, X } from "lucide-react";
import { Markdown } from "./Markdown";
import { FileContextTarget } from "./FileMenu";
import { IconButton } from "./components";
import { useI18n } from "./i18n";
import {
  changeLabels,
  ChangeStats,
  DiffText,
  FilePatch,
  folderHasChanges,
  useProjectChanges,
  type ChangeScope,
  type ParsedChange,
} from "./ChangePanel";
import { native, nativeAvailable, type Project } from "./api";
import { memo, useEffect, useRef, useState } from "react";
import type { Artifact } from "./artifacts";
import type { FileEntry, Preview } from "./model";
import type { WorkspaceMessage } from "../lib/types";

export const ArtifactPanel = memo(function ArtifactPanel({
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
  const [tab, setTab] = useState<"artifacts" | "files">(
    preview?.tab || "artifacts",
  );
  const [fileMode, setFileMode] = useState<"all" | "changes">("all");
  const [viewMode, setViewMode] = useState<"diff" | "full">("diff");
  const [folder, setFolder] = useState(() =>
    preview?.tab === "files" && preview.relativePath
      ? preview.kind === "folder"
        ? preview.relativePath
        : preview.relativePath.split("/").slice(0, -1).join("/")
      : "",
  );
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const [note, setNote] = useState("");

  const changes = useProjectChanges(project, messages, session);
  const activeChange: ParsedChange | undefined =
    tab === "files" && preview?.relativePath && preview.kind !== "folder"
      ? changes.scopedMap.get(preview.relativePath) ||
        changes.workspaceMap.get(preview.relativePath)
      : undefined;

  useEffect(() => {
    setFolder("");
  }, [directory]);

  useEffect(() => {
    if (!preview) return;
    setNote("");
    if (preview.tab === "files") {
      setTab("files");
      if (preview.relativePath !== undefined) {
        const parent =
          preview.kind === "folder"
            ? preview.relativePath
            : preview.relativePath.split("/").slice(0, -1).join("/");
        setFolder(parent);
        if (
          preview.kind === "folder" ||
          (fileMode === "changes" &&
            !changes.scopedMap.has(preview.relativePath))
        ) {
          setFileMode("all");
        }
      }
    } else if (preview.tab === "artifacts") {
      setTab("artifacts");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.revision, preview?.tab, preview?.relativePath, preview?.kind]);

  useEffect(() => {
    if (
      activeItemRef.current &&
      typeof activeItemRef.current.scrollIntoView === "function"
    ) {
      activeItemRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [entries, changes.scopedChanges, preview?.relativePath, preview?.fileId, tab, fileMode]);

  useEffect(() => {
    if (!local) return;
    let stop = false;
    setNote("");
    void native<FileEntry[]>("list_files", {
      root: directory,
      relative: folder,
    })
      .then((rows) => {
        if (!stop) setEntries(rows);
      })
      .catch((error) => {
        if (!stop)
          setNote(error instanceof Error ? error.message : String(error));
      });
    return () => {
      stop = true;
    };
  }, [local, directory, folder]);

  const openPath = async (path: string, change?: ParsedChange) => {
    if (!onPreview || !local) return;
    setNote("");
    const name = path.split("/").pop() || path;
    if (change?.kind === "deleted") {
      setViewMode("diff");
      onPreview({
        name,
        text: "",
        source: t("本地目录 · {0}", { "0": path }),
        tab: "files",
        relativePath: path,
        revision: Date.now(),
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
      tab: "files",
      relativePath: path,
      revision: Date.now(),
    });
  };

  const changeTotals = changes.scopedChanges.reduce(
    (sum, f) => ({
      added: sum.added + f.diff.addedLines,
      removed: sum.removed + f.diff.deletedLines,
    }),
    { added: 0, removed: 0 },
  );

  const showDiff =
    !!activeChange && (activeChange.kind === "deleted" || viewMode === "diff");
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
            {changes.workspaceChanges.length > 0 && (
              <span className="inspector-badge">
                {changes.workspaceChanges.length}
              </span>
            )}
          </button>
        </div>
        <IconButton title={t("关闭预览")} onClick={onClose}>
          <X />
        </IconButton>
      </header>

      {tab === "artifacts" &&
        (artifacts.length ? (
          <div className="artifact-list" aria-label={t("当前会话文件")}>
            {artifacts.map((file) => {
              const active =
                (!!file.fileId && preview?.fileId === file.fileId) ||
                (!file.fileId && preview?.name === file.filename);
              return (
                <FileContextTarget
                  key={file.fileId || file.filename}
                  target={{
                    fileId: file.fileId,
                    href: file.fileId ? undefined : file.filename,
                    name: file.filename,
                  }}
                >
                  <button
                    ref={active ? activeItemRef : undefined}
                    className={
                      active ? "artifact-item active" : "artifact-item"
                    }
                    aria-current={active ? "true" : undefined}
                    title={file.filename}
                    onClick={() => onOpen(file)}
                  >
                    <FileText size={16} />
                    <span>{file.filename.split("/").pop()}</span>
                  </button>
                </FileContextTarget>
              );
            })}
          </div>
        ) : (
          <p className="muted inspector-empty">
            {t("当前会话暂无产物，生成的文件会自动显示在这里。")}
          </p>
        ))}

      {tab === "files" &&
        (local ? (
          <>
            <div className="files-toolbar">
              <div className="files-mode" role="group" aria-label={t("文件")}>
                <button
                  type="button"
                  aria-pressed={fileMode === "all"}
                  onClick={() => setFileMode("all")}
                >
                  {t("全部文件")}
                </button>
                <button
                  type="button"
                  aria-pressed={fileMode === "changes"}
                  onClick={() => setFileMode("changes")}
                >
                  {t("仅变更")}
                  {changes.scopedChanges.length > 0 && (
                    <span className="inspector-badge">
                      {changes.scopedChanges.length}
                    </span>
                  )}
                </button>
              </div>
              <button
                type="button"
                className="files-refresh"
                title={t("刷新状态")}
                aria-label={t("刷新状态")}
                disabled={changes.loading}
                onClick={changes.refresh}
              >
                <RefreshCw size={13} />
              </button>
            </div>

            {fileMode === "all" ? (
              <>
                <div className="inspector-source inspector-folder">
                  <FolderOpen size={14} />
                  <span title={folder || undefined}>
                    {folder || t("项目根目录")}
                  </span>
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
                  {entries.map((entry) => {
                    const active =
                      !entry.directory &&
                      preview?.relativePath === entry.path &&
                      preview?.kind !== "folder";
                    const change = !entry.directory
                      ? changes.workspaceMap.get(entry.path)
                      : undefined;
                    const dirtyDir =
                      entry.directory &&
                      folderHasChanges(entry.path, changes.workspaceMap.keys());
                    return (
                      <button
                        key={entry.path}
                        ref={active ? activeItemRef : undefined}
                        className={
                          active ? "artifact-item active" : "artifact-item"
                        }
                        aria-current={active ? "true" : undefined}
                        title={entry.path}
                        onClick={() =>
                          entry.directory
                            ? setFolder(entry.path)
                            : void openPath(entry.path, change).catch((error) =>
                                setNote(String(error)),
                              )
                        }
                      >
                        {entry.directory ? (
                          <Folder size={16} />
                        ) : (
                          <FileText size={16} />
                        )}
                        <span className="artifact-item-name">{entry.name}</span>
                        {dirtyDir && (
                          <span
                            className="change-dot"
                            aria-hidden="true"
                          />
                        )}
                        {change && (
                          <span className="artifact-item-git">
                            <span className={`git-tag ${change.kind}`}>
                              {t(changeLabels[change.kind])}
                            </span>
                            {!change.diff.isBinary && (
                              <ChangeStats
                                added={change.diff.addedLines}
                                removed={change.diff.deletedLines}
                              />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <section className="changes-panel">
                <div className="changes-tools">
                  <select
                    aria-label={t("比较范围")}
                    value={changes.scope}
                    onChange={(e) =>
                      changes.setScope(e.target.value as ChangeScope)
                    }
                  >
                    {changes.hasBaseline && (
                      <option value="turn">{t("本轮发送后")}</option>
                    )}
                    <option value="session">{t("会话相关文件")}</option>
                    <option value="workspace">{t("工作区")}</option>
                  </select>
                  <ChangeStats {...changeTotals} />
                </div>
                <p className="change-summary">
                  {changes.scope === "turn"
                    ? t("发送前与当前目录对比，包含同期其他修改")
                    : changes.scope === "session"
                      ? t("会话中提及的文件 · 与上次提交对比")
                      : t("全部未提交的修改")}
                </p>
                {changes.scopedChanges.length > 0 && (
                  <div className="change-counts">
                    {(["added", "modified", "deleted"] as const).map((kind) => (
                      <span key={kind} className={kind}>
                        {t(changeLabels[kind])}{" "}
                        {
                          changes.scopedChanges.filter((f) => f.kind === kind)
                            .length
                        }
                      </span>
                    ))}
                  </div>
                )}
                {changes.error ? (
                  <p className="inspector-empty">{t(changes.error)}</p>
                ) : !changes.repo ? (
                  <p className="inspector-empty">
                    {changes.loading
                      ? t("正在读取变更…")
                      : t("此目录不是 Git 仓库，无法比较差异。")}
                  </p>
                ) : !changes.scopedChanges.length ? (
                  <p className="inspector-empty">
                    {t("当前范围没有文件变更")}
                  </p>
                ) : (
                  <div className="artifact-list" aria-label={t("变更")}>
                    {changes.scopedChanges.map((change) => {
                      const active =
                        preview?.relativePath === change.path &&
                        preview?.kind !== "folder";
                      const index = change.path.lastIndexOf("/") + 1;
                      return (
                        <button
                          key={change.path}
                          ref={active ? activeItemRef : undefined}
                          className={
                            active ? "artifact-item active" : "artifact-item"
                          }
                          aria-current={active ? "true" : undefined}
                          title={change.path}
                          onClick={() => {
                            setViewMode("diff");
                            void openPath(change.path, change).catch((error) =>
                              setNote(String(error)),
                            );
                          }}
                        >
                          <span className={`git-tag ${change.kind}`}>
                            {t(changeLabels[change.kind])}
                          </span>
                          <span className="change-path">
                            <span>{change.path.slice(0, index)}</span>
                            <strong>{change.path.slice(index)}</strong>
                          </span>
                          {!change.diff.isBinary && (
                            <ChangeStats
                              added={change.diff.addedLines}
                              removed={change.diff.deletedLines}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        ) : (
          <p className="muted inspector-empty">{desktopHint}</p>
        ))}

      {note && <p className="muted inspector-empty">{note}</p>}
      {preview && preview.kind !== "folder" ? (
        <>
          <div className="inspector-source">
            <div className="preview-header-row">
              <strong>{preview.name}</strong>
              {tab === "files" && activeChange && (
                <div className="preview-view-switch" role="group">
                  <button
                    type="button"
                    aria-pressed={showDiff}
                    onClick={() => setViewMode("diff")}
                  >
                    {t("差异")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!showDiff}
                    disabled={activeChange.kind === "deleted"}
                    onClick={() => setViewMode("full")}
                  >
                    {t("全文")}
                  </button>
                </div>
              )}
            </div>
            <div className="preview-meta-row">
              <span>{preview.source}</span>
              {tab === "files" && activeChange ? (
                <span className="preview-git-status">
                  <span className={`git-tag ${activeChange.kind}`}>
                    {t(changeLabels[activeChange.kind])}
                  </span>
                  {!activeChange.diff.isBinary && (
                    <ChangeStats
                      added={activeChange.diff.addedLines}
                      removed={activeChange.diff.deletedLines}
                    />
                  )}
                </span>
              ) : (
                tab === "files" &&
                changes.repo &&
                preview.relativePath && (
                  <span className="git-tag clean">{t("无未提交变更")}</span>
                )
              )}
            </div>
          </div>
          {showDiff && activeChange ? (
            <FilePatch file={activeChange.diff} />
          ) : preview.imageUrl ? (
            <div className="preview-image-wrap">
              <img
                className="preview-image"
                src={preview.imageUrl}
                alt={preview.name}
              />
            </div>
          ) : preview.kind === "diff" ? (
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
      ) : (
        ((tab === "artifacts" && artifacts.length > 0) ||
          (tab === "files" &&
            fileMode === "changes" &&
            changes.scopedChanges.length > 0)) && (
          <p className="muted inspector-empty">{t("选择文件以查看内容")}</p>
        )
      )}
    </aside>
  );
});
