export interface ScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

export interface TurnPosition {
  id: string;
  top: number;
}

/** True when the viewport is already at (or within `threshold` px of) the bottom. */
export function isNearBottom(
  metrics: ScrollMetrics,
  threshold = 48,
): boolean {
  const distance =
    metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distance <= threshold;
}

/**
 * Pick the active turn for the left dotted index based on scroll position.
 * Works reliably even for very tall agent turns that exceed viewport height.
 */
export function activeTurnForViewport(
  rootTop: number,
  turns: TurnPosition[],
  anchorOffset = 80,
): string {
  if (!turns.length) return "";
  const anchor = rootTop + anchorOffset;
  let active = turns[0].id;
  for (const turn of turns) {
    if (turn.top <= anchor) active = turn.id;
    else break;
  }
  return active;
}

/** Compute the target scrollTop inside `.message-scroll` for a turn marker jump. */
export function scrollTargetTop(
  rootTop: number,
  rootScrollTop: number,
  targetTop: number,
  marginTop = 12,
): number {
  return Math.max(0, Math.round(targetTop - rootTop + rootScrollTop - marginTop));
}
