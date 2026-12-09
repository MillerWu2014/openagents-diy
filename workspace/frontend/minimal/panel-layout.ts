export type PanelWidths = { sidebar: number; artifacts: number };
export const DEFAULT_PANELS: PanelWidths = { sidebar: 240, artifacts: 360 };
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
export function panelLayout(
  preferred: PanelWidths,
  viewport: number,
  open: boolean,
) {
  const overlay = viewport <= 800;
  const sidebarMin = viewport < 600 ? 160 : 180;
  const sidebarMax = Math.max(
    sidebarMin,
    Math.min(480, viewport - 360 - (open && !overlay ? 260 : 0)),
  );
  const sidebar = clamp(preferred.sidebar, sidebarMin, sidebarMax);
  const artifactsMax = Math.max(
    260,
    Math.min(900, overlay ? viewport - 32 : viewport - sidebar - 360),
  );
  return {
    sidebar,
    artifacts: clamp(preferred.artifacts, 260, artifactsMax),
    sidebarMin,
    sidebarMax,
    artifactsMin: 260,
    artifactsMax,
  };
}
export function readPanelWidths(value: unknown): PanelWidths {
  const candidate = value as Partial<PanelWidths> | null;
  return {
    sidebar:
      typeof candidate?.sidebar === "number" &&
      Number.isFinite(candidate.sidebar)
        ? Math.max(160, Math.min(480, candidate.sidebar))
        : DEFAULT_PANELS.sidebar,
    artifacts:
      typeof candidate?.artifacts === "number" &&
      Number.isFinite(candidate.artifacts)
        ? Math.max(260, Math.min(900, candidate.artifacts))
        : DEFAULT_PANELS.artifacts,
  };
}
