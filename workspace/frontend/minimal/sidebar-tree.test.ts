import { describe, expect, it } from "vitest";
import type { NetworkChannel } from "../lib/types";
import type { Project } from "./api";
import {
  formatRelativeAge,
  groupProjectsForSidebar,
  isMacPlatform,
  isNewSessionShortcut,
  newSessionShortcutLabel,
  sortProjectsForSidebar,
  sortSessionsByActivity,
} from "./sidebar-tree";

function makeChannel(
  id: string,
  overrides: Partial<NetworkChannel> = {},
): NetworkChannel {
  return {
    address: `channel/${id}`,
    title: id,
    master: null,
    participants: [],
    created_at: null,
    last_event_at: null,
    status: "active",
    starred: false,
    ...overrides,
  };
}

describe("sidebar-tree helpers", () => {
  it("detects platform and formats OS-native new session shortcut", () => {
    expect(isMacPlatform("MacIntel", "")).toBe(true);
    expect(isMacPlatform("Win32", "Mozilla/5.0 (Windows NT 10.0)")).toBe(false);
    expect(isMacPlatform("Linux x86_64", "Mozilla/5.0 (X11; Linux)")).toBe(false);
    expect(newSessionShortcutLabel(true)).toBe("⌘N");
    expect(newSessionShortcutLabel(false)).toBe("Ctrl+N");
  });

  it("matches Cmd+N on macOS and Ctrl+N on Windows/Linux without collisions", () => {
    expect(
      isNewSessionShortcut(
        { key: "n", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        true,
      ),
    ).toBe(true);
    expect(
      isNewSessionShortcut(
        { key: "n", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        true,
      ),
    ).toBe(false);
    expect(
      isNewSessionShortcut(
        { key: "N", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        false,
      ),
    ).toBe(true);
    expect(
      isNewSessionShortcut(
        { key: "n", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        false,
      ),
    ).toBe(false);
    expect(
      isNewSessionShortcut(
        { key: "n", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        true,
      ),
    ).toBe(false);
  });

  it("formats compact relative ages for NetworkChannel timestamps (ms and sec)", () => {
    const now = Date.UTC(2026, 11, 25, 12, 0, 0);
    expect(formatRelativeAge(makeChannel("s0", { last_event_at: now - 20_000 }), now)).toBe("<1m");
    expect(formatRelativeAge(makeChannel("s1", { last_event_at: now - 15 * 60_000 }), now)).toBe("15m");
    expect(formatRelativeAge(makeChannel("s2", { last_event_at: now - 12 * 3600_000 }), now)).toBe("12h");
    expect(formatRelativeAge(makeChannel("s3", { last_event_at: now - 2 * 86400_000 }), now)).toBe("2d");
    expect(
      formatRelativeAge(
        makeChannel("s4", { created_at: Math.floor((now - 6 * 3600_000) / 1000) }),
        now,
      ),
    ).toBe("6h");
    expect(formatRelativeAge(makeChannel("s5"), now)).toBe("");
  });

  it("groups bound projects separately from free conversations and sorts by activity", () => {
    const projects: Project[] = [
      { slug: "project", name: "Project", token: "t0", directory: "" },
      { slug: "alpha", name: "alpha_repo", token: "t1", directory: "/tmp/alpha" },
      { slug: "beta", name: "beta_repo", token: "t2", directory: "/tmp/beta" },
    ];
    const grouped = groupProjectsForSidebar(projects);
    expect(grouped.boundProjects.map((p) => p.slug)).toEqual(["alpha", "beta"]);
    expect(grouped.conversationProjects.map((p) => p.slug)).toEqual(["project"]);

    const now = Date.UTC(2026, 11, 25, 12, 0, 0);
    const sessionsByKey: Record<string, NetworkChannel[]> = {
      alpha: [makeChannel("a1", { last_event_at: now - 3600_000 })],
      beta: [makeChannel("b1", { last_event_at: now - 60_000 })],
    };
    expect(
      sortProjectsForSidebar(grouped.boundProjects, (p) => p.slug, sessionsByKey, "recent").map(
        (p) => p.slug,
      ),
    ).toEqual(["beta", "alpha"]);
    expect(
      sortProjectsForSidebar(grouped.boundProjects, (p) => p.slug, sessionsByKey, "name").map(
        (p) => p.slug,
      ),
    ).toEqual(["alpha", "beta"]);

    const sorted = sortSessionsByActivity([
      makeChannel("old", { last_event_at: now - 5000 }),
      makeChannel("new", { last_event_at: now - 1000 }),
    ]);
    expect(sorted.map((s) => s.address)).toEqual(["channel/new", "channel/old"]);
  });
});
