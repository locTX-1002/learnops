"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./tunnel.module.css";

/** Đủ lâu để màn tối kịp phủ kín trước khi trang mới lộ ra. */
const COVER_MS = 480;
/** Mạng chậm tới đâu cũng không giữ màn tối quá mức này. */
const LONGEST_MS = 2_200;
const OPEN_MS = 520;

const isStill = () =>
  document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bấm vào một bài học thì tàu chui qua hầm rồi mới tới toa học, thay cho khung trống lúc trang đang tải.
 * Trang vẫn chuyển ngay khi bấm; hầm chỉ che đoạn chờ và không chặn chuột, bàn phím hay trình đọc màn hình.
 */
export function Tunnel() {
  const [phase, setPhase] = useState<"idle" | "cover" | "open">("idle");
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const pending = timers.current;
    const clear = () => pending.splice(0).forEach((timer) => clearTimeout(timer));

    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="/items/"]');
      const from = location.pathname;
      if (!link || link.target === "_blank" || from.startsWith("/items/") || isStill()) return;
      clear();
      const startedAt = performance.now();
      setPhase("cover");
      const look = () => {
        const waited = performance.now() - startedAt;
        const isReady = location.pathname !== from && !document.querySelector("#main .roadmap-loading, #main [data-lesson-loading]");
        if (waited < LONGEST_MS && (waited < COVER_MS || !isReady)) {
          pending.push(window.setTimeout(look, 60));
          return;
        }
        setPhase("open");
        pending.push(window.setTimeout(() => setPhase("idle"), OPEN_MS));
      };
      pending.push(window.setTimeout(look, COVER_MS));
    }

    document.addEventListener("click", onClick, { capture: true });
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      clear();
    };
  }, []);

  if (phase === "idle") return null;
  return (
    <div className={styles.tunnel} data-phase={phase} aria-hidden="true">
      <i />
      <i />
    </div>
  );
}
