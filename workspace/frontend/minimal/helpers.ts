import { getLanguage } from "./language";
import type { Project } from "./api";
import type { NetworkChannel } from "../lib/types";
import type { View } from "./model";
export const titles: Record<View, string> = {
  chat: "会话",
  files: "项目文件",
  routines: "定时任务",
  skills: "技能中心",
};
export const labels = {
  "claude-code": "Claude Code",
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  "gemini-cli": "Gemini CLI",
};
export const projectKey = (p: Project) =>
  p.endpoint ? `${p.endpoint}/${p.slug}` : p.slug;
export const channelName = (s: NetworkChannel) =>
  s.address.replace(/^channel\//, "");
export const label = (s: string) => labels[s as keyof typeof labels] || s;
export function readPreference<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* preferences are optional */
  }
}
export function time(value: string | null) {
  return value
    ? new Date(value).toLocaleTimeString(getLanguage(), {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
}
export function bytes(n: number) {
  return n < 1024
    ? `${n} B`
    : n < 1024 ** 2
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;
}
