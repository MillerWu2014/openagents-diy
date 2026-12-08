import { AGENT_ICONS } from "./agent-icons";
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <img
        className="brand-light"
        src="./logo-color.png"
        alt="AgentTeams"
        width={size}
        height={size}
        draggable={false}
      />
      <img
        className="brand-dark"
        src="./logo-color-dark.png"
        alt="AgentTeams"
        width={size}
        height={size}
        draggable={false}
      />
    </span>
  );
}
const aliases: Record<string, string> = {
  "claude-code": "claude",
  "gemini-cli": "gemini",
  qwen: "qwen-code",
  "github-copilot": "copilot",
  "kimi-cli": "kimi",
  openai: "codex",
};
export function AgentIcon({
  type,
  size = 20,
}: {
  type?: string | null;
  size?: number;
}) {
  const key = type ? aliases[type] || type : "default";
  // SVGs are trusted static assets from the previous application, never server content.
  return (
    <span
      className="agent-brand-icon"
      role="img"
      aria-label={type || "Agent"}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{
        __html: AGENT_ICONS[key] || AGENT_ICONS.default,
      }}
    />
  );
}
