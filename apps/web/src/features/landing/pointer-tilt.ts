import type { PointerEvent } from "react";

const MAX_TILT_DEG = 3;

function canAnimatePointer() {
  if (typeof window === "undefined") return false;
  return (
    document.documentElement.dataset.motion !== "off" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  );
}

/**
 * Updates CSS custom properties (--mx, --my, --rx, --ry) directly on the target element
 * so spotlight and ±3° tilt stay GPU-composited with zero React re-renders.
 */
export function handleSpotlightMove<T extends HTMLElement>(event: PointerEvent<T>) {
  if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
  if (!canAnimatePointer()) return;
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const px = (event.clientX - rect.left) / rect.width;
  const py = (event.clientY - rect.top) / rect.height;
  const maxTilt = el.classList.contains("preview-card") ? 1.8 : MAX_TILT_DEG;
  const rx = (0.5 - py) * 2 * maxTilt;
  const ry = (px - 0.5) * 2 * maxTilt;

  el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
  el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
  el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
  el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
  el.dataset.tiltActive = "true";
}

export function handleSpotlightLeave<T extends HTMLElement>(event: PointerEvent<T>) {
  const el = event.currentTarget;
  el.style.setProperty("--rx", "0deg");
  el.style.setProperty("--ry", "0deg");
  delete el.dataset.tiltActive;
}
