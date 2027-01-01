"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./reading-progress.module.css";

/** Thin scroll-progress rail at the top of long lesson pages. Hidden when the whole lesson fits on one screen. */
export function ReadingProgress() {
  const { t } = usePreferences();
  const [ratio, setRatio] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const total = document.documentElement.scrollHeight - window.innerHeight;
      if (total <= 160) {
        setVisible(false);
        setRatio(0);
        return;
      }
      setVisible(true);
      setRatio(Math.min(1, Math.max(0, window.scrollY / total)));
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      className={styles.rail}
      role="progressbar"
      aria-label={t("item.readingProgress")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
    >
      <div className={styles.fill} style={{ transform: `scaleX(${ratio})` }} />
    </div>
  );
}
