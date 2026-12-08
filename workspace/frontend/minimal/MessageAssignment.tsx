import { useState } from "react";
import { AtSign, Loader2, Check } from "lucide-react";
import { canAssignMessage } from "./conversation";
import { useI18n } from "./i18n";
import type { Client } from "./model";
import type { WorkspaceAgent, WorkspaceMessage } from "../lib/types";
export function MessageAssignment({
  message,
  agents,
  client,
  senderEmail,
  participants,
}: {
  message: WorkspaceMessage;
  agents: WorkspaceAgent[];
  client: Client;
  senderEmail: string;
  participants: string[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false),
    [agent, setAgent] = useState("");
  const [pending, setPending] = useState(false),
    [assigned, setAssigned] = useState("");
  const [error, setError] = useState("");
  const recorded = message.metadata.routing_choice as
    { status?: string; agent?: string } | undefined;
  const recordedAgent = recorded?.status === "assigned" ? recorded.agent : "";
  const assignedLabel =
    assigned ||
    (recordedAgent
      ? agents.find((row) => row.agentName === recordedAgent)?.displayName ||
        recordedAgent
      : "");
  if (assignedLabel)
    return (
      <div className="message-assignment-done" role="status">
        <Check size={13} />
        {t("已交给 {0}", { 0: assignedLabel })}
      </div>
    );
  if (!canAssignMessage(message, senderEmail)) return null;
  const available = agents.filter((row) => row.status === "online");
  const submit = async () => {
    if (pending || !available.some((row) => row.agentName === agent)) return;
    setPending(true);
    setError("");
    try {
      if (!participants.includes(agent))
        await client.addChannelParticipant(message.sessionId, agent);
      const result = await client.resolveRoutingChoice(
        message.messageId,
        agent,
        true,
      );
      if (result.status !== "assigned")
        throw new Error(t("此消息的处理状态已改变，请刷新会话。"));
      setAssigned(
        available.find((row) => row.agentName === (result.agent || agent))
          ?.displayName ||
          result.agent ||
          agent,
      );
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="message-assignment">
      <button
        className="subtle-button"
        disabled={pending}
        onClick={() => {
          setOpen(!open);
          setError("");
        }}
        aria-expanded={open}
      >
        <AtSign size={14} />
        {t("交给智能体")}
      </button>
      {open && (
        <div className="message-assignment-picker">
          <p>{t("选择一个智能体，处理上面这条消息。")}</p>
          {available.length ? (
            <div className="message-assignment-controls">
              <select
                aria-label={t("选择处理此消息的智能体")}
                value={agent}
                disabled={pending}
                onChange={(e) => setAgent(e.target.value)}
              >
                <option value="">{t("请选择智能体")}</option>
                {available.map((row) => (
                  <option key={row.agentName} value={row.agentName}>
                    {row.displayName || row.agentName}
                  </option>
                ))}
              </select>
              <button
                className="secondary-button"
                disabled={
                  pending || !available.some((row) => row.agentName === agent)
                }
                onClick={() => void submit()}
              >
                {pending ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <AtSign size={14} />
                )}{" "}
                {t(pending ? "正在交给智能体…" : "触发处理")}
              </button>
            </div>
          ) : (
            <p className="muted">
              {t("暂无在线智能体，请先连接智能体并启动 Connector。")}
            </p>
          )}
          {error && (
            <p className="message-assignment-error" role="alert">
              {t(error)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
