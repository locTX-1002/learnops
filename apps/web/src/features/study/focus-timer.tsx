"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  formatClock,
  initialTimerState,
  pauseTimer,
  readStoredTimer,
  remainingSeconds,
  resetTimer,
  startTimer,
  switchMode,
  writeStoredTimer,
  type FocusMode,
  type FocusTimerState,
} from "./focus-timer-state";
import styles from "./focus-timer.module.css";
import { studyText } from "./study-texts";

const MODES: readonly { mode: FocusMode; labelKey: "modeFocus" | "modeShort" | "modeLong" }[] = [
  { mode: "focus", labelKey: "modeFocus" },
  { mode: "short", labelKey: "modeShort" },
  { mode: "long", labelKey: "modeLong" },
];

export function FocusTimer() {
  const { locale } = usePreferences();
  const [state, setState] = useState<FocusTimerState>(() => initialTimerState("focus"));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStoredTimer();
    const timer = setTimeout(() => {
      setState(stored);
      setNowMs(Date.now());
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeStoredTimer(state);
  }, [hydrated, state]);

  useEffect(() => {
    if (!state.running) return;
    const interval = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (state.endsAtMs !== null && current >= state.endsAtMs) {
        setState((prev) => ({ ...prev, remainingSec: 0, running: false, endsAtMs: null }));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [state.running, state.endsAtMs]);

  const remaining = remainingSeconds(state, nowMs);
  const finished = hydrated && !state.running && remaining === 0;

  return (
    <section className={styles.bar} aria-label={studyText(locale, "timerTitle")}>
      {/* Thu thành một dòng để bài học vẫn ở đầu màn hình điện thoại. */}
      <details>
        <summary className={styles.summary}>
          <span className={styles.title}>{studyText(locale, "timerTitle")}</span>
          <span className={styles.clock}>{formatClock(remaining)}</span>
        </summary>
        <div className={styles.panel}>
          <div className={styles.modes} role="group" aria-label={studyText(locale, "timerTitle")}>
            {MODES.map(({ mode, labelKey }) => (
              <button
                key={mode}
                type="button"
                className={styles.modeBtn}
                aria-pressed={state.mode === mode}
                onClick={() => {
                  setNowMs(Date.now());
                  setState(switchMode(mode));
                }}
              >
                {studyText(locale, labelKey)}
              </button>
            ))}
          </div>
          <div className={styles.controls}>
            <button
              type="button"
              className={`${styles.actionBtn} ${styles.primary}`}
              onClick={() => {
                const current = Date.now();
                setNowMs(current);
                setState((prev) => (prev.running ? pauseTimer(prev, current) : startTimer(prev, current)));
              }}
            >
              {studyText(locale, state.running ? "pause" : "start")}
            </button>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={() => {
                setNowMs(Date.now());
                setState((prev) => resetTimer(prev));
              }}
            >
              {studyText(locale, "reset")}
            </button>
          </div>
        </div>
      </details>
      {finished && (
        <p className={styles.done} role="status">
          {studyText(locale, "done")}
        </p>
      )}
    </section>
  );
}
