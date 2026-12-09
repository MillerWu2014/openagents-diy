import { expect, it } from "vitest";
import { DEFAULT_PANELS, panelLayout, readPanelWidths } from "./panel-layout";
it("keeps chosen widths on a spacious window", () => {
  const layout = panelLayout({ sidebar: 320, artifacts: 650 }, 1800, true);
  expect(layout.sidebar).toBe(320);
  expect(layout.artifacts).toBe(650);
});
it("reserves a usable chat area when both panels are open", () => {
  for (const width of [801, 900, 1100, 1400]) {
    const p = panelLayout({ sidebar: 480, artifacts: 900 }, width, true);
    expect(width - p.sidebar - p.artifacts).toBeGreaterThanOrEqual(360);
  }
});
it("keeps the right panel on screen in the narrow overlay layout", () => {
  const p = panelLayout({ sidebar: 480, artifacts: 900 }, 600, true);
  expect(p.artifacts).toBeLessThanOrEqual(568);
  expect(p.sidebar).toBeLessThanOrEqual(240);
});
it("ignores invalid saved preferences and bounds unreasonable values", () => {
  expect(readPanelWidths(null)).toEqual(DEFAULT_PANELS);
  expect(readPanelWidths({ sidebar: NaN, artifacts: "wide" })).toEqual(
    DEFAULT_PANELS,
  );
  expect(readPanelWidths({ sidebar: 99999, artifacts: -1 })).toEqual({
    sidebar: 480,
    artifacts: 260,
  });
});
