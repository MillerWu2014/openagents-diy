import { useFileMenu } from "./FileMenu";
import { SkillsHub } from "./SkillsHub";
import { getLanguage } from "./language";
import { useI18n } from "./i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Clock3,
  ArrowLeft,
} from "lucide-react";
import { native, nativeAvailable, type Project } from "./api";
import type {
  RoutineItem,
  WorkspaceCustomSkill,
  WorkspaceFile,
  TrashEntry,
} from "../lib/types";
import type { View, FileEntry, Preview, Client, Run } from "./model";
import { titles, bytes } from "./helpers";
import { IconButton, Toggle, Empty } from "./components";
export function WorkspaceView({
  view,
  project,
  client,
  busy,
  run,
  preview,
  notice,
  onRoutine,
  onReference,
}: {
  view: Exclude<View, "chat">;
  project: Project;
  client: Client;
  busy: boolean;
  run: Run;
  preview: (p: Preview) => void;
  notice: (s: string) => void;
  onRoutine: () => void;
  onReference: (s: string) => void;
}) {
  const { t } = useI18n();
  const fileMenu = useFileMenu();
  const [files, setFiles] = useState<WorkspaceFile[]>([]),
    [entries, setEntries] = useState<FileEntry[]>([]),
    [routines, setRoutines] = useState<RoutineItem[]>([]),
    [skills, setSkills] = useState<WorkspaceCustomSkill[]>([]),
    [trash, setTrash] = useState<TrashEntry[]>([]);
  const [source, setSource] = useState<"local" | "storage" | "trash">(
    project.endpoint ? "storage" : "local",
  );
  const [path, setPath] = useState(""),
    [query, setQuery] = useState(""),
    [loading, setLoading] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      if (view === "files") {
        if (source === "local") {
          if (nativeAvailable())
            setEntries(
              await native<FileEntry[]>("list_files", {
                root: project.directory,
                relative: path,
              }),
            );
          else setEntries([]);
        } else if (source === "storage")
          setFiles((await client.listFiles()).files);
        else setTrash((await client.listTrash()).entries);
      }
      if (view === "routines")
        setRoutines((await client.listRoutines()).routines);
      if (view === "skills") setSkills(await client.getCustomSkills());
    } finally {
      setLoading(false);
    }
  }, [client, view, source, project.directory, path]);
  useEffect(() => {
    void run(refresh);
  }, [refresh]);
  const openFile = (f: FileEntry) => {
    if (f.directory) setPath(f.path);
    else
      void run(async () =>
        preview({
          name: f.name,
          text: await native<string>("read_file", {
            root: project.directory,
            relative: f.path,
          }),
          source: t("本地目录 · {0}", { "0": f.path }),
        }),
      );
  };
  return (
    <section className="workspace-page">
      <div className="page-heading">
        <div>
          <h1>{t(titles[view])}</h1>
          <p>
            {view === "files"
              ? project.directory
              : view === "routines"
                ? t("按周期唤醒智能体，在新会话中汇报结果。")
                : t("浏览技能目录，为智能体安装技能，或挂载项目本地技能。")}
          </p>
        </div>
        <button
          className="primary-button"
          disabled={busy}
          onClick={() =>
            view === "routines" ? onRoutine() : input.current?.click()
          }
        >
          <Plus size={15} />
          {view === "files"
            ? t("添加文件")
            : view === "skills"
              ? t("挂载本地技能")
              : t("新建定时任务")}
        </button>
      </div>
      <input
        ref={input}
        hidden
        type="file"
        accept={view === "skills" ? ".md,.zip" : undefined}
        multiple={view === "files"}
        onChange={(e) => {
          const rows = [...(e.target.files || [])];
          void run(async () => {
            for (const f of rows) {
              if (view === "skills") await client.uploadCustomSkill(f, {});
              else await client.uploadFile(f);
            }
            if (view === "files") setSource("storage");
            await refresh();
            notice(
              view === "skills"
                ? t("技能已挂载")
                : t("文件已添加到项目文件存储"),
            );
          });
          e.target.value = "";
        }}
      />
      {view === "files" && (
        <>
          <div className="file-tools">
            <div className="segmented">
              {(["local", "storage", "trash"] as const).map((s) => (
                <button
                  key={s}
                  className={source === s ? "active" : ""}
                  onClick={() => {
                    setSource(s);
                    setPath("");
                  }}
                >
                  {s === "local"
                    ? t("本地目录")
                    : s === "storage"
                      ? t("附件与产物")
                      : t("回收站")}
                </button>
              ))}
            </div>
            <label className="search">
              <Search size={14} />
              <input
                aria-label={t("搜索文件")}
                placeholder={t("搜索文件")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="file-location">
            <FolderOpen size={14} />
            <span>
              {source === "local"
                ? path || t("项目根目录")
                : source === "storage"
                  ? t("项目文件存储 · 独立于本地目录")
                  : t("项目文件存储的已删除文件")}
            </span>
            {path && (
              <button
                onClick={() => setPath(path.split("/").slice(0, -1).join("/"))}
              >
                <ArrowLeft size={13} />
                {" " + t("上一级") + " "}
              </button>
            )}
            {source === "trash" && trash.length > 0 && (
              <button
                onClick={() =>
                  void run(async () => {
                    await client.purgeTrash({ all: true });
                    await refresh();
                    notice(t("回收站已清空"));
                  })
                }
              >
                <Trash2 size={13} />
                {" " + t("清空回收站") + " "}
              </button>
            )}
          </div>
        </>
      )}
      {loading ? (
        <div className="loading">
          <Loader2 className="spin" size={20} />
          {" " + t("正在读取…") + " "}
        </div>
      ) : view === "files" ? (
        <>
          {source === "local" && !nativeAvailable() ? (
            <Empty
              icon={<Folder />}
              title={t("本地目录浏览")}
              description={t(
                "请在 Tauri 桌面应用中访问本地文件。附件与产物可在浏览器中查看。",
              )}
            />
          ) : (
            <div className="file-table">
              <div className="file-table-head">
                <span>{t("名称")}</span>
                <span>{t("大小")}</span>
                <span>{t("修改时间")}</span>
                <span />
              </div>
              {source === "local"
                ? entries
                    .filter((f) =>
                      f.name.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((f) => (
                      <div className="file-row" key={f.path} onContextMenu={event => fileMenu?.(event, { relative: f.path })}>
                        <button
                          className="file-name"
                          onClick={() => openFile(f)}
                        >
                          {f.directory ? (
                            <Folder size={17} />
                          ) : (
                            <FileText size={17} />
                          )}
                          <span>{f.name}</span>
                        </button>
                        <span>{f.directory ? "—" : bytes(f.size)}</span>
                        <span>
                          {new Date(f.modified * 1000).toLocaleDateString(
                            getLanguage(),
                          )}
                        </span>
                        <IconButton
                          title={t("引用到会话")}
                          onClick={() => onReference(f.path)}
                        >
                          <MessageSquare />
                        </IconButton>
                      </div>
                    ))
                : source === "storage"
                  ? files
                      .filter((f) =>
                        f.filename.toLowerCase().includes(query.toLowerCase()),
                      )
                      .map((f) => (
                        <div className="file-row" key={f.id} onContextMenu={event => fileMenu?.(event, { fileId: f.id, name: f.filename })}>
                          <button
                            className="file-name"
                            onClick={() =>
                              void run(async () => {
                                const response = await client.fetchFile(f.id);
                                if (
                                  !f.contentType.startsWith("text/") &&
                                  !/\.(md|json|tsx?|jsx?|py|css|html|ya?ml|txt|csv|sh)$/i.test(
                                    f.filename,
                                  )
                                ) {
                                  await client.downloadFile(f.id, f.filename);
                                  return;
                                }
                                preview({
                                  name: f.filename,
                                  text: (await response.text()).slice(
                                    0,
                                    200000,
                                  ),
                                  source: t("项目文件存储"),
                                });
                              })
                            }
                          >
                            <FileText size={17} />
                            <span>{f.filename}</span>
                          </button>
                          <span>{bytes(f.size)}</span>
                          <span>
                            {f.createdAt
                              ? new Date(f.createdAt).toLocaleDateString(
                                  getLanguage(),
                                )
                              : "—"}
                          </span>
                          <IconButton
                            title={t("移至回收站")}
                            onClick={() =>
                              void run(async () => {
                                await client.deleteFile(f.id);
                                await refresh();
                              })
                            }
                          >
                            <Trash2 />
                          </IconButton>
                        </div>
                      ))
                  : trash.map((f) => (
                      <div className="file-row" key={f.trashId}>
                        <span className="file-name">
                          <FileText size={16} />
                          {f.name}
                        </span>
                        <span>{bytes(f.size)}</span>
                        <span>
                          {f.deletedAt
                            ? new Date(f.deletedAt).toLocaleDateString(
                                getLanguage(),
                              )
                            : "—"}
                        </span>
                        <span className="file-actions">
                          <button
                            className="subtle-button"
                            onClick={() =>
                              void run(async () => {
                                await client.restoreFromTrash([f.trashId]);
                                await refresh();
                              })
                            }
                          >
                            {" " + t("恢复") + " "}
                          </button>
                          <button
                            className="subtle-button"
                            onClick={() =>
                              void run(async () => {
                                await client.purgeTrash({
                                  trashIds: [f.trashId],
                                });
                                await refresh();
                              })
                            }
                          >
                            {" " + t("彻底删除") + " "}
                          </button>
                        </span>
                      </div>
                    ))}
              {!(source === "local"
                ? entries.length
                : source === "storage"
                  ? files.length
                  : trash.length) && (
                <Empty
                  icon={<Folder />}
                  title={t("暂无文件")}
                  description={
                    source === "local"
                      ? t("当前目录为空。")
                      : source === "storage"
                        ? t("会话附件与产物将在这里保留。")
                        : t("回收站为空。")
                  }
                />
              )}
            </div>
          )}
        </>
      ) : view === "routines" ? (
        <div className="routine-list">
          {routines
            .filter((r) => r.status !== "cancelled")
            .map((r) => (
              <div className="routine-card" key={r.id}>
                <div className="routine-icon">
                  <Clock3 size={21} />
                </div>
                <div className="routine-content">
                  <div className="item-title">
                    <h3>{r.name}</h3>
                    <span
                      className={`state-label ${r.status === "active" ? "success" : ""}`}
                    >
                      {r.status === "active" ? t("已启用") : t("已暂停")}
                    </span>
                  </div>
                  <p>{r.message}</p>
                  <small>
                    {r.scheduleIntervalMinutes
                      ? t("每 {0} 分钟", {
                          "0": r.scheduleIntervalMinutes,
                        })
                      : `${r.scheduleDays?.length ? t("每周") + " " + r.scheduleDays.map((day) => t(["周一", "周二", "周三", "周四", "周五", "周六", "周日"][day] || String(day))).join(getLanguage() === "en" ? ", " : "、") : t("每天")} ${String(r.scheduleHour).padStart(2, "0")}:${String(r.scheduleMinute).padStart(2, "0")}`}{" "}
                    · {r.timezone}
                  </small>
                </div>
                <Toggle
                  label={t("启用 {0}", { "0": r.name })}
                  checked={r.status === "active"}
                  disabled={busy}
                  onChange={(enabled) =>
                    void run(async () => {
                      await client.updateRoutine(r.id, {
                        status: enabled ? "active" : "paused",
                      });
                      await refresh();
                    })
                  }
                />
                <IconButton
                  title={t("立即运行")}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await client.runRoutine(r.id);
                      notice(t("任务已开始，将在新会话中汇报"));
                    })
                  }
                >
                  <ArrowUp />
                </IconButton>
              </div>
            ))}
          {!routines.length && (
            <Empty
              icon={<Clock3 />}
              title={t("让重复工作自动发生")}
              description={t("创建定时任务，定期巡检代码或整理项目进展。")}
            />
          )}
        </div>
      ) : (
        <SkillsHub client={client} skills={skills} preview={preview} />
      )}
    </section>
  );
}
