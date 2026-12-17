import { useState } from "react";
import { Quote } from "lucide-react";
import type { WorkspaceMessage } from "../lib/types";
import { useI18n } from "./i18n";
import { MessageActions } from "./vendor/affectui/message-actions";
export function ChatMessageActions({
  message,
  onQuote,
  onRegenerate,
}: {
  message: WorkspaceMessage;
  onQuote: () => void;
  onRegenerate?: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="chat-message-actions">
      <MessageActions
        text={message.content}
        onCopy={() => setError("")}
        onCopyError={() => setError(t("复制失败，请重试"))}
        actions={onRegenerate && !pending ? ["copy", "regenerate"] : ["copy"]}
        quiet={false}
        label={t("消息操作")}
        regenerating={pending}
        onRegenerate={() => {
          if (pending || !onRegenerate) return;
          setPending(true);
          setError("");
          void onRegenerate()
            .catch((e) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setPending(false));
        }}
      />
      <button
        className="subtle-button message-quote"
        title={t("引用到输入框")}
        onClick={onQuote}
      >
        <Quote size={14} />
        {t("引用")}
      </button>
      {pending && <span role="status">{t("正在重新请求…")}</span>}
      {error && (
        <span role="alert" className="message-action-error">
          {error}
        </span>
      )}
    </div>
  );
}
