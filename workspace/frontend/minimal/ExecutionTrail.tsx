import { memo, useId, useState } from "react";
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileText,
  GitBranch,
  Hammer,
  ListChecks,
  Pencil,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import type { WorkspaceMessage } from "../lib/types";
import type { MentionAgent } from "./mentions";
import { Markdown } from "./Markdown";
import { useI18n } from "./i18n";
import { thoughtSeconds } from "./conversation";
import {
  executionEntries,
  thinkingSteps,
  type ThinkingStep,
} from "./execution";
import { ToolCallCard, ToolCallGroup } from "./vendor/affectui/tool-call-card";

type Translate = (
  text: string,
  params?: Record<string, string | number>,
) => string;

function formatTargets(targets: string[], count: number, t: Translate): string {
  if (!targets.length) return "";
  if (targets.length === 1 && count <= 1) return targets[0];
  if (targets.length <= 2 && count <= 2) return targets.join("、");
  const total = Math.max(targets.length, count);
  return t("{0} 等 {1} 项", { 0: targets.slice(0, 2).join("、"), 1: total });
}

function formatActionLabel(
  step: Extract<ThinkingStep, { kind: "action" }>,
  t: Translate,
): string {
  const { category, targets, count, toolName } = step;
  const targetList = formatTargets(targets, count, t);
  switch (category) {
    case "read":
      if (targets.length === 1 && count === 1)
        return t("查看了 {0}", { 0: targets[0] });
      if (targets.length)
        return t("查看了 {0}", { 0: targetList });
      return count > 1
        ? t("查看了 {0} 个文件", { 0: count })
        : t("查看文件");
    case "search":
      if (targets.length === 1 && count === 1)
        return t("检索了 {0}", { 0: targets[0] });
      return count > 1
        ? t("检索代码（{0} 次）", { 0: count })
        : t("检索代码");
    case "edit":
      if (targets.length === 1 && count === 1)
        return t("修改了 {0}", { 0: targets[0] });
      if (targets.length)
        return t("修改了 {0}", { 0: targetList });
      return count > 1
        ? t("修改了 {0} 个文件", { 0: count })
        : t("修改文件");
    case "test":
      return count > 1 ? t("运行测试（{0} 次）", { 0: count }) : t("运行测试");
    case "typecheck":
      return count > 1
        ? t("执行类型检查（{0} 次）", { 0: count })
        : t("执行类型检查");
    case "build":
      return count > 1 ? t("执行构建（{0} 次）", { 0: count }) : t("执行构建");
    case "git":
      return t("查看 Git 变更");
    case "plan":
      return t("更新任务进度");
    case "command":
      if (targets.length === 1 && count === 1)
        return t("执行了 {0}", { 0: targets[0] });
      return count > 1
        ? t("执行了 {0} 条命令", { 0: count })
        : t("执行命令");
    case "tool":
    default:
      if (targets.length === 1 && count === 1)
        return t("调用了 {0} · {1}", { 0: toolName, 1: targets[0] });
      return count > 1
        ? t("调用了 {0}（{1} 次）", { 0: toolName, 1: count })
        : t("调用了 {0}", { 0: toolName });
  }
}

function actionIcon(category: Extract<ThinkingStep, { kind: "action" }>["category"]) {
  switch (category) {
    case "read":
      return <FileText size={13} />;
    case "search":
      return <Search size={13} />;
    case "edit":
      return <Pencil size={13} />;
    case "test":
    case "typecheck":
      return <CheckCircle2 size={13} />;
    case "build":
      return <Hammer size={13} />;
    case "git":
      return <GitBranch size={13} />;
    case "plan":
      return <ListChecks size={13} />;
    case "command":
      return <Terminal size={13} />;
    default:
      return <Wrench size={13} />;
  }
}

function stepText(step: ThinkingStep, t: Translate): string {
  if (step.kind === "thought") return step.summary;
  if (step.kind === "action") return formatActionLabel(step, t);
  if (step.kind === "error") {
    return step.toolName
      ? t("{0} 失败：{1}", { 0: step.toolName, 1: step.summary })
      : step.summary;
  }
  return step.summary;
}

export const ExecutionTrail = memo(function ExecutionTrail({
  traces,
  until,
  live,
  liveName,
  agents,
}: {
  traces: WorkspaceMessage[];
  until?: string | null;
  live?: boolean;
  liveName?: string;
  agents?: MentionAgent[];
}) {
  const { t } = useI18n();
  const bodyId = useId();
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<
    Record<string, boolean>
  >({});

  if (!traces.length) return null;

  const entries = executionEntries(traces);
  const steps = thinkingSteps(entries);
  const latest = entries.at(-1)!;
  const terminal =
    latest.status === "error" ||
    latest.status === "success" ||
    /^(stopped|cancelled|canceled|idle)$/.test(
      String(traces.at(-1)?.metadata?.status_kind),
    );
  const queued = traces.at(-1)?.metadata?.queue_status === "queued";
  const isLive = Boolean(live && !terminal);
  const open = manualOpen ?? isLive;
  const seconds = !isLive ? thoughtSeconds(traces, until) : null;
  const failedCount = entries.filter((entry) => entry.status === "error").length;

  const latestStep = steps.at(-1);
  const latestThought = [...steps]
    .reverse()
    .find((step) => step.kind === "thought");

  const livePhase = queued
    ? t("已排队，等待智能体空闲")
    : latest.kind === "thinking"
      ? t("正在思考…")
      : latestStep?.kind === "action"
        ? formatActionLabel(latestStep, t)
        : latest.kind === "tool"
          ? t("正在调用工具：{0}", { 0: latest.name })
          : t("正在思考…");

  const previewSource = latestThought || latestStep;
  const inlinePreview = previewSource ? stepText(previewSource, t) : "";

  const metaParts: string[] = [];
  if (seconds !== null) {
    metaParts.push(t("思考了 {0} 秒", { 0: seconds }));
  }
  if (steps.length > 0) {
    metaParts.push(t("{0} 个步骤", { 0: steps.length }));
  }

  const toggleThought = (id: string) => {
    setExpandedThoughts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      className="execution-trail thinking-trail"
      aria-label={t("思考过程")}
      data-live={isLive || undefined}
      data-open={open || undefined}
    >
      <button
        type="button"
        className="thinking-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setManualOpen(!open)}
      >
        <span className="thinking-icon" aria-hidden="true">
          {isLive ? <span className="thinking-pulse" /> : <Brain size={14} />}
        </span>
        <span className="thinking-title">
          {isLive
            ? liveName
              ? `${liveName} · ${livePhase}`
              : livePhase
            : t("思考过程")}
        </span>
        {!isLive && metaParts.length > 0 && (
          <span className="thinking-meta">{metaParts.join(" · ")}</span>
        )}
        {failedCount > 0 && (
          <span className="thinking-error-badge">
            {t("{0} 项失败", { 0: failedCount })}
          </span>
        )}
        {!open && inlinePreview && (
          <span className="thinking-preview">{inlinePreview}</span>
        )}
        <ChevronRight
          size={14}
          className="thinking-chevron"
          aria-hidden="true"
        />
      </button>

      <div
        id={bodyId}
        className="thinking-collapse"
        data-open={open || undefined}
        aria-hidden={!open}
      >
        <div className="thinking-body">
          {steps.length > 0 ? (
            <ol className="thinking-timeline">
              {steps.map((step) => {
                const isExpanded = Boolean(expandedThoughts[step.id]);
                const hasMore =
                  step.kind === "thought" &&
                  step.full.length > step.summary.length + 24;
                return (
                  <li
                    key={step.id}
                    className={`thinking-step thinking-step-${step.kind}`}
                  >
                    <span className="thinking-step-icon" aria-hidden="true">
                      {step.kind === "thought" ? (
                        <span className="thinking-step-dot" />
                      ) : step.kind === "action" ? (
                        actionIcon(step.category)
                      ) : step.kind === "error" ? (
                        <AlertCircle size={13} />
                      ) : (
                        <Circle size={11} />
                      )}
                    </span>
                    <div className="thinking-step-content">
                      {step.kind === "thought" && isExpanded ? (
                        <div className="thinking-thought-full">
                          <Markdown content={step.full} agents={agents} />
                        </div>
                      ) : (
                        <span className="thinking-step-text">
                          {stepText(step, t)}
                        </span>
                      )}
                      {hasMore && (
                        <button
                          type="button"
                          className="thinking-step-more"
                          onClick={() => toggleThought(step.id)}
                        >
                          {isExpanded ? t("收起") : t("展开")}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="thinking-empty">
              {isLive
                ? t("正在整理思路…")
                : t("暂无可展示的思考摘要，可在下方查看执行详情。")}
            </p>
          )}

          <div className="thinking-details">
            <ToolCallGroup
              label={t("查看执行详情（{0}）", { 0: entries.length })}
              runningLabel={t("查看执行详情（{0}）", { 0: entries.length })}
            >
              {entries.map((entry) => (
                <ToolCallCard
                  key={entry.id}
                  name={
                    entry.kind === "tool"
                      ? entry.name
                      : entry.kind === "thinking"
                        ? t("思考记录")
                        : entry.name === "todos"
                          ? t("待办")
                          : t("执行状态")
                  }
                  icon={
                    entry.kind === "tool" ? (
                      <Terminal size={16} />
                    ) : entry.kind === "thinking" ? (
                      <Brain size={16} />
                    ) : entry.name === "todos" ? (
                      <ListChecks size={16} />
                    ) : (
                      <Circle size={16} />
                    )
                  }
                  summary={entry.content.replace(/\s+/g, " ").slice(0, 160)}
                  defaultOpen={entry.status === "error"}
                  status={
                    entry.status === "running" && !live
                      ? "recorded"
                      : entry.status
                  }
                  args={entry.args}
                  result={
                    entry.result !== undefined ? (
                      entry.result
                    ) : entry.content ? (
                      <Markdown content={entry.content} agents={agents} />
                    ) : undefined
                  }
                  resultLabel={
                    entry.result !== undefined ? t("输出结果") : t("记录内容")
                  }
                  error={entry.error}
                  startedAt={entry.startedAt}
                  duration={entry.duration}
                />
              ))}
            </ToolCallGroup>
          </div>
        </div>
      </div>
    </section>
  );
});
