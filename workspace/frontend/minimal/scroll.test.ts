import { describe, expect, it } from "vitest";
import {
  activeTurnForViewport,
  isNearBottom,
  scrollTargetTop,
} from "./scroll";

describe("chat scroll behavior and turn index tracking", () => {
  it("treats the viewport as pinned only when at or within the bottom threshold", () => {
    expect(
      isNearBottom({ scrollTop: 1500, clientHeight: 500, scrollHeight: 2000 }),
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 1460, clientHeight: 500, scrollHeight: 2000 }),
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 1400, clientHeight: 500, scrollHeight: 2000 }),
    ).toBe(false);
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 500, scrollHeight: 3000 }),
    ).toBe(false);
  });

  it("tracks the active turn accurately even across very tall agent messages", () => {
    const turns = [
      { id: "turn-1", top: -1800 },
      { id: "turn-2", top: -900 },
      { id: "turn-3", top: 450 },
    ];
    // Reading the bottom of a tall turn-2 while turn-3 is still below the top anchor.
    expect(activeTurnForViewport(100, turns)).toBe("turn-2");
    // Scrolled past turn-3's top.
    expect(
      activeTurnForViewport(100, [
        { id: "turn-1", top: -2200 },
        { id: "turn-2", top: -1300 },
        { id: "turn-3", top: 150 },
      ]),
    ).toBe("turn-3");
    // Scrolled above all turns.
    expect(
      activeTurnForViewport(100, [
        { id: "turn-1", top: 240 },
        { id: "turn-2", top: 600 },
      ]),
    ).toBe("turn-1");
    expect(activeTurnForViewport(100, [])).toBe("");
  });

  it("computes the exact scrollTop inside the message scroll container", () => {
    expect(scrollTargetTop(100, 400, 750, 12)).toBe(1038);
    expect(scrollTargetTop(100, 20, 80, 12)).toBe(0);
  });
});
