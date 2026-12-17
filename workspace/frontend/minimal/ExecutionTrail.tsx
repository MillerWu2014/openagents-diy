import { Brain, ListChecks, Terminal, Circle } from "lucide-react";
import type { WorkspaceMessage } from "../lib/types";
import type { MentionAgent } from "./mentions";
import { Markdown } from "./Markdown";
import { useI18n } from "./i18n";
import { executionEntries } from "./execution";
import { ThinkingLoader } from "./vendor/affectui/thinking-loader";
import { ToolCallCard, ToolCallGroup } from "./vendor/affectui/tool-call-card";
export function ExecutionTrail({
  traces,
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
  if (!traces.length) return null;
  const entries = executionEntries(traces);
  const latest = entries.at(-1)!;
  const terminal =
    latest.status === "error" ||
    latest.status === "success" ||
    /^(stopped|cancelled|canceled|idle)$/.test(
      String(traces.at(-1)?.metadata?.status_kind),
    );
  const queued = traces.at(-1)?.metadata?.queue_status === "queued";
  const phase = queued
    ? t("已排队，等待智能体空闲")
    : latest.kind === "thinking"
      ? t("正在思考…")
      : latest.kind === "tool"
        ? t("正在调用工具：{0}", { 0: latest.name })
        : t("已收到执行状态");
  return (
    <section className="execution-trail" aria-label={t("执行过程")}>
      {live && !terminal && (
        <ThinkingLoader
          phases={[`${liveName || ""} · ${phase}`]}
          phase={0}
          size="sm"
          variant="plain"
        />
      )}
      <ToolCallGroup
        label={t("执行记录（{0}）", { 0: entries.length })}
        runningLabel={t("执行中…")}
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
              entry.status === "running" && !live ? "recorded" : entry.status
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
    </section>
  );
}
