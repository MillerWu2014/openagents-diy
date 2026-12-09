import { useEffect, useRef } from "react";
export function PanelResizeHandle({
  side,
  label,
  value,
  min,
  max,
  onChange,
  onReset,
}: {
  side: "left" | "right";
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const stop = () => {
    drag.current = null;
    document.documentElement.classList.remove("resizing-panels");
  };
  useEffect(() => stop, []);
  const update = (width: number) =>
    onChange(Math.max(min, Math.min(max, Math.round(width))));
  return (
    <div
      className={`panel-resizer panel-resizer-${side}`}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.key === "Home") {
          event.preventDefault();
          onReset();
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        update(
          value +
            (event.key === "ArrowRight" ? 1 : -1) *
              (side === "right" ? 1 : -1) *
              (event.shiftKey ? 40 : 10),
        );
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width: value };
        document.documentElement.classList.add("resizing-panels");
      }}
      onPointerMove={(event) => {
        if (drag.current)
          update(
            drag.current.width +
              (event.clientX - drag.current.x) * (side === "right" ? 1 : -1),
          );
      }}
      onPointerUp={(event) => {
        stop();
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    />
  );
}
