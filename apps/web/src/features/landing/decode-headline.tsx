"use client";

import { useEffect, useRef } from "react";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+<>/?";

function isMotionStill() {
  if (typeof document === "undefined") return true;
  return (
    document.documentElement.dataset.motion === "off" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Splits headline into lead phrase + final accented word so SSR and screen readers
 * always receive the exact clean string, while fine motion plays a brief ~0.6s decode sweep
 * directly on the DOM node with zero React re-renders.
 */
export function DecodeHeadline({ text }: { text: string }) {
  const lastSpace = text.trimEnd().lastIndexOf(" ");
  const lead = lastSpace > 0 ? text.slice(0, lastSpace + 1) : "";
  const tail = lastSpace > 0 ? text.slice(lastSpace + 1) : text;
  const tailRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = tailRef.current;
    if (!el) return;
    el.textContent = tail;

    if (isMotionStill()) {
      el.dataset.swept = "true";
      return;
    }

    el.dataset.swept = "false";
    const durationMs = 620;
    const startDelayMs = 140;
    let raf = 0;
    const timeout = window.setTimeout(() => {
      const start = performance.now();
      const tick = (now: number) => {
        if (isMotionStill()) {
          el.textContent = tail;
          el.dataset.swept = "true";
          return;
        }
        const progress = Math.min(1, (now - start) / durationMs);
        const resolved = Math.floor(progress * tail.length);
        let next = "";
        for (let i = 0; i < tail.length; i++) {
          const ch = tail[i]!;
          if (i < resolved || ch === " " || ch === "." || ch === ",") {
            next += ch;
          } else {
            const idx = Math.floor((now * 0.045 + i * 7.3) % GLYPHS.length);
            next += GLYPHS[idx]!;
          }
        }
        el.textContent = next;
        if (progress < 1) {
          raf = requestAnimationFrame(tick);
        } else {
          el.textContent = tail;
          el.dataset.swept = "true";
        }
      };
      raf = requestAnimationFrame(tick);
    }, startDelayMs);

    return () => {
      window.clearTimeout(timeout);
      cancelAnimationFrame(raf);
      el.textContent = tail;
    };
  }, [tail]);

  return (
    <h1 className="hero-headline" aria-label={text}>
      <span className="hero-headline-mask" aria-hidden="true">
        <span className="hero-headline-lead">{lead}</span>
        <span ref={tailRef} className="hero-headline-tail" data-swept="true">
          {tail}
        </span>
      </span>
    </h1>
  );
}
