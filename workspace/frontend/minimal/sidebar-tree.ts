import type { NetworkChannel } from "../lib/types";
import type { Project } from "./api";

export type ProjectSortMode = "recent" | "name";

export interface ChannelTimeLike {
  last_event_at?: number | null;
  created_at?: number | string | null;
  lastEventAt?: number | null;
  createdAt?: number | string | null;
}

export function isMacPlatform(
  platform?: string,
  userAgent?: string,
): boolean {
  const nav =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { userAgentData?: { platform?: string } })
      : undefined;
  const source =
    platform ??
    nav?.userAgentData?.platform ??
    nav?.platform ??
    "";
  const ua = userAgent ?? nav?.userAgent ?? "";
  return /mac|iphone|ipad|ipod/i.test(source) || /mac os x|macintosh/i.test(ua);
}

export function newSessionShortcutLabel(mac: boolean): string {
  return mac ? "⌘N" : "Ctrl+N";
}

export function isNewSessionShortcut(
  event: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  },
  mac: boolean,
): boolean {
  if (event.altKey || event.shiftKey) return false;
  if (event.key.toLowerCase() !== "n") return false;
  return mac
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}

function normalizeTimestamp(value: number | string | null | undefined): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim()) {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && asNumber > 0) {
      return asNumber < 1_000_000_000_000 ? asNumber * 1000 : asNumber;
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function sessionTimestampMs(session: ChannelTimeLike): number {
  const last =
    normalizeTimestamp(session.last_event_at) ||
    normalizeTimestamp(session.lastEventAt);
  if (last) return last;
  return (
    normalizeTimestamp(session.created_at) ||
    normalizeTimestamp(session.createdAt)
  );
}

export function formatRelativeAge(
  session: ChannelTimeLike,
  now = Date.now(),
): string {
  const ts = sessionTimestampMs(session);
  if (!ts) return "";
  const diffMs = Math.max(0, now - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(days / 365)}y`;
}

export function sortSessionsByActivity<T extends ChannelTimeLike>(
  sessions: T[],
): T[] {
  return [...sessions].sort(
    (a, b) => sessionTimestampMs(b) - sessionTimestampMs(a),
  );
}

export function groupProjectsForSidebar(projects: Project[]): {
  boundProjects: Project[];
  conversationProjects: Project[];
} {
  const boundProjects: Project[] = [];
  const conversationProjects: Project[] = [];
  for (const project of projects) {
    if (project.directory || project.endpoint) boundProjects.push(project);
    else conversationProjects.push(project);
  }
  return { boundProjects, conversationProjects };
}

export function sortProjectsForSidebar(
  projects: Project[],
  keyOf: (project: Project) => string,
  sessionsByKey: Record<string, NetworkChannel[]>,
  mode: ProjectSortMode,
): Project[] {
  const copy = [...projects];
  if (mode === "name") {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }
  const latestOf = (project: Project) => {
    const rows = sessionsByKey[keyOf(project)] || [];
    return rows.reduce((max, row) => Math.max(max, sessionTimestampMs(row)), 0);
  };
  return copy.sort(
    (a, b) => latestOf(b) - latestOf(a) || a.name.localeCompare(b.name),
  );
}
