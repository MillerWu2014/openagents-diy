import { useEffect, useMemo, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { html, parse } from "diff2html";
import "diff2html/bundles/css/diff2html.min.css";
import DOMPurify from "dompurify";
import { native, nativeAvailable, type Project } from "./api";
import { changedPaths } from "./changes";
import { useI18n } from "./i18n";
import type { WorkspaceMessage } from "../lib/types";

export type Baseline = { head: string; patch: string; repo: boolean };
export type ChangeScope = "turn" | "session" | "workspace";
export type ParsedChange = ReturnType<typeof parseChanges>[number];

type Props = {
  project: Project;
  messages: WorkspaceMessage[];
  session: string;
};
const snapshots = new Map<
  string,
  Baseline & { directory: string; slug: string }
>();
const directoryOf = ({ slug, directory }: Project) => ({ slug, directory });

export const changeLabels = {
  added: "新增",
  modified: "修改",
  deleted: "删除",
} as const;

export async function beforeSend(project: Project) {
  if (!project.directory || project.endpoint || !nativeAvailable()) return null;
  const result = await native<Baseline>("connector", {
    action: "changes",
    payload: { project: directoryOf(project), capture: true },
  }).catch(() => null);
  return result?.repo ? { ...result, ...directoryOf(project) } : null;
}
export function rememberChanges(
  id: string,
  baseline: Awaited<ReturnType<typeof beforeSend>>,
) {
  if (!baseline) return;
  snapshots.set(id, baseline);
  if (snapshots.size > 8) snapshots.delete(snapshots.keys().next().value!);
}

export function folderHasChanges(
  folderPath: string,
  changedFilePaths: Iterable<string>,
): boolean {
  const prefix = folderPath.replace(/\/+$/, "") + "/";
  if (prefix === "/") return false;
  for (const p of changedFilePaths) {
    if (p.startsWith(prefix)) return true;
  }
  return false;
}

export function useProjectChanges(
  project: Project | undefined,
  messages: WorkspaceMessage[],
  session: string,
) {
  const local = !!project?.directory && !project?.endpoint && nativeAvailable();
  const history = useMemo(
    () => messages.filter((m) => m.sessionId === session),
    [messages, session],
  );
  const lastHuman = history
    .filter((m) => m.senderType === "human" && m.messageType === "chat")
    .at(-1);
  const saved = lastHuman && snapshots.get(lastHuman.messageId);
  const baseline =
    saved &&
    project &&
    saved.directory === project.directory &&
    saved.slug === project.slug
      ? saved
      : undefined;

  const [scope, setScope] = useState<ChangeScope>(
    baseline ? "turn" : "session",
  );
  useEffect(() => {
    setScope(baseline ? "turn" : "session");
  }, [project?.slug, project?.directory, session, lastHuman?.messageId, !!baseline]);

  const [refreshTick, setRefreshTick] = useState(0);
  const [workspaceStatus, setWorkspaceStatus] = useState<{
    repo: boolean;
    patch: string;
  } | null>(null);
  const [turnStatus, setTurnStatus] = useState<{
    repo: boolean;
    patch: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const lastEvent = history.at(-1)?.messageId;
  useEffect(() => {
    if (!local || !project) {
      setWorkspaceStatus(null);
      setTurnStatus(null);
      setError("");
      setLoading(false);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      setLoading(true);
      const workspaceReq = native<{ repo: boolean; patch: string }>(
        "connector",
        {
          action: "changes",
          payload: { project: directoryOf(project), baseline: null },
        },
      );
      const turnReq = baseline
        ? native<{ repo: boolean; patch: string }>("connector", {
            action: "changes",
            payload: { project: directoryOf(project), baseline },
          }).catch(() => null)
        : Promise.resolve(null);
      void Promise.all([workspaceReq, turnReq])
        .then(([ws, turn]) => {
          if (stale) return;
          setWorkspaceStatus(ws);
          setTurnStatus(turn);
          setError("");
        })
        .catch((e) => {
          if (stale) return;
          setError(String(e));
          setWorkspaceStatus(null);
          setTurnStatus(null);
        })
        .finally(() => {
          if (!stale) setLoading(false);
        });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [local, project?.slug, project?.directory, baseline, refreshTick, lastEvent]);

  const workspaceChanges = useMemo(
    () => parseChanges(workspaceStatus?.patch || ""),
    [workspaceStatus?.patch],
  );
  const turnChanges = useMemo(
    () => parseChanges(turnStatus?.patch || ""),
    [turnStatus?.patch],
  );
  const sessionChanges = useMemo(() => {
    if (!project || !workspaceChanges.length) return [];
    const paths = new Set(changedPaths(history, session, project.directory));
    const log = history
      .map((m) => m.content + "\n" + JSON.stringify(m.metadata))
      .join("\n");
    return workspaceChanges.filter(
      (f) => paths.has(f.path) || log.includes(f.path),
    );
  }, [workspaceChanges, history, session, project]);

  const scopedChanges = useMemo(() => {
    if (scope === "turn" && baseline) return turnChanges;
    if (scope === "session") return sessionChanges;
    return workspaceChanges;
  }, [scope, baseline, turnChanges, sessionChanges, workspaceChanges]);

  const workspaceMap = useMemo(
    () => new Map(workspaceChanges.map((c) => [c.path, c])),
    [workspaceChanges],
  );
  const scopedMap = useMemo(
    () => new Map(scopedChanges.map((c) => [c.path, c])),
    [scopedChanges],
  );

  return {
    local,
    repo: !!workspaceStatus?.repo,
    loading,
    error,
    scope: scope === "turn" && !baseline ? "session" : scope,
    setScope,
    hasBaseline: !!baseline,
    workspaceChanges,
    scopedChanges,
    workspaceMap,
    scopedMap,
    refresh: () => setRefreshTick((v) => v + 1),
  };
}

export function ChangePanel({ project, messages, session }: Props) {
  const state = useProjectChanges(project, messages, session);
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const files = state.scopedChanges;
  const open = expanded ?? new Set(files.slice(0, 1).map((f) => f.path));
  const allOpen = files.every((f) => open.has(f.path));
  const totals = files.reduce(
    (sum, f) => ({
      added: sum.added + f.diff.addedLines,
      removed: sum.removed + f.diff.deletedLines,
    }),
    { added: 0, removed: 0 },
  );
  return (
    <section className="changes-panel">
      <div className="changes-tools">
        <select
          aria-label={t("比较范围")}
          value={state.scope}
          onChange={(e) => {
            state.setScope(e.target.value as ChangeScope);
            setExpanded(null);
          }}
        >
          {state.hasBaseline && <option value="turn">{t("本轮发送后")}</option>}
          <option value="session">{t("会话相关文件")}</option>
          <option value="workspace">{t("工作区")}</option>
        </select>
        <ChangeStats {...totals} />
        <button
          type="button"
          title={t("刷新状态")}
          aria-label={t("刷新状态")}
          disabled={state.loading}
          onClick={state.refresh}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <p className="change-summary">
        {state.scope === "turn"
          ? t("发送前与当前目录对比，包含同期其他修改")
          : state.scope === "session"
            ? t("会话中提及的文件 · 与上次提交对比")
            : t("全部未提交的修改")}
      </p>
      {files.length > 0 && (
        <div className="change-counts">
          {(["added", "modified", "deleted"] as const).map((kind) => (
            <span key={kind} className={kind}>
              {t(changeLabels[kind])} {files.filter((f) => f.kind === kind).length}
            </span>
          ))}
          <button
            onClick={() =>
              setExpanded(new Set(allOpen ? [] : files.map((f) => f.path)))
            }
          >
            {allOpen ? t("全部折叠") : t("全部展开")}
          </button>
        </div>
      )}
      {state.error ? (
        <p className="inspector-empty">{t(state.error)}</p>
      ) : !state.repo ? (
        <p className="inspector-empty">
          {state.loading
            ? t("正在读取变更…")
            : t("此目录不是 Git 仓库，无法比较差异。")}
        </p>
      ) : !files.length ? (
        <p className="inspector-empty">{t("当前范围没有文件变更")}</p>
      ) : (
        files.map(({ path, kind, diff }) => {
          const index = path.lastIndexOf("/") + 1;
          return (
            <article className="change-file" key={path}>
              <button
                className="change-title"
                aria-expanded={open.has(path)}
                title={path}
                onClick={() => {
                  const next = new Set(open);
                  if (next.has(path)) next.delete(path);
                  else next.add(path);
                  setExpanded(next);
                }}
              >
                <ChevronRight size={14} />
                <span className={kind}>{t(changeLabels[kind])}</span>
                <span className="change-path">
                  <span>{path.slice(0, index)}</span>
                  <strong>{path.slice(index)}</strong>
                </span>
                {!diff.isBinary && (
                  <ChangeStats
                    added={diff.addedLines}
                    removed={diff.deletedLines}
                  />
                )}
              </button>
              {open.has(path) && <FilePatch file={diff} />}
            </article>
          );
        })
      )}
    </section>
  );
}

export function ChangeStats({
  added,
  removed,
}: {
  added: number;
  removed: number;
}) {
  return (
    <span className="change-stat">
      <em className="add">+{added}</em>
      <em className="del">−{removed}</em>
    </span>
  );
}
export function parseChanges(text: string) {
  return parse(text, { diffMaxChanges: 5000, diffMaxLineLength: 20000 }).map(
    (diff) => ({
      path: diff.isDeleted ? diff.oldName : diff.newName,
      kind: diff.isDeleted
        ? ("deleted" as const)
        : diff.isNew
          ? ("added" as const)
          : ("modified" as const),
      diff,
    }),
  );
}
export function FilePatch({ file }: { file: ReturnType<typeof parse>[number] }) {
  const { t } = useI18n();
  const markup = useMemo(
    () =>
      file.isBinary || file.isTooBig || !file.blocks.length
        ? ""
        : DOMPurify.sanitize(
            html([file], {
              drawFileList: false,
              outputFormat: "line-by-line",
              matching: "lines",
              maxLineLengthHighlight: 512,
            }),
            {
              ALLOWED_TAGS: [
                "div",
                "table",
                "tbody",
                "tr",
                "td",
                "span",
                "ins",
                "del",
                "br",
              ],
              ALLOWED_ATTR: ["class", "colspan"],
            },
          ),
    [file],
  );
  return markup ? (
    <div className="patch" dangerouslySetInnerHTML={{ __html: markup }} />
  ) : (
    <p className="inspector-empty">
      {file.isBinary || file.isTooBig
        ? t("二进制或大文件，无法逐行预览")
        : t("无文本行变更")}
    </p>
  );
}
export function DiffText({ text, empty }: { text: string; empty: string }) {
  const files = useMemo(() => parseChanges(text), [text]);
  return files.length ? (
    <>
      {files.map(({ diff, path }) => (
        <FilePatch key={path} file={diff} />
      ))}
    </>
  ) : (
    <p className="inspector-empty">{empty}</p>
  );
}
