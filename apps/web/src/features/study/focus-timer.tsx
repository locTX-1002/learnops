"use client";

import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { playFocusChime } from "./focus-sound";
import {
  formatClock,
  initialFocusMeta,
  initialTimerState,
  isFocusWorkMode,
  pauseTimer,
  readStoredFocusMeta,
  readStoredTimer,
  recordFocusCompletion,
  remainingSeconds,
  resetTimer,
  startTimer,
  switchMode,
  todayVietnamDate,
  toggleFocusSound,
  writeStoredFocusMeta,
  writeStoredTimer,
  type FocusMetaState,
  type FocusMode,
  type FocusTimerState,
} from "./focus-timer-state";
import styles from "./focus-timer.module.css";
import { studyText } from "./study-texts";

const FOCUS_MODES: readonly { mode: FocusMode; labelKey: "modeFocus15" | "modeFocus" | "modeFocus45" }[] = [
  { mode: "focus15", labelKey: "modeFocus15" },
  { mode: "focus", labelKey: "modeFocus" },
  { mode: "focus45", labelKey: "modeFocus45" },
];

const BREAK_MODES: readonly { mode: FocusMode; labelKey: "modeShort" | "modeLong" }[] = [
  { mode: "short", labelKey: "modeShort" },
  { mode: "long", labelKey: "modeLong" },
];

export function FocusTimer() {
  const { locale } = usePreferences();
  const [state, setState] = useState<FocusTimerState>(() => initialTimerState("focus"));
  const [meta, setMeta] = useState<FocusMetaState>(() => initialFocusMeta(""));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [hydrated, setHydrated] = useState(false);
  const completedEndsAtRef = useRef<number | null>(null);

  useEffect(() => {
    const now = Date.now();
    const stored = readStoredTimer();
    const storedMeta = readStoredFocusMeta(now);
    const expiredOnLoad = stored.running && stored.endsAtMs !== null && now >= stored.endsAtMs;
    const nextState: FocusTimerState = expiredOnLoad
      ? { ...stored, remainingSec: 0, running: false, endsAtMs: null }
      : stored;
    let nextMeta = storedMeta;
    if (expiredOnLoad && stored.endsAtMs !== null && completedEndsAtRef.current !== stored.endsAtMs) {
      completedEndsAtRef.current = stored.endsAtMs;
      nextMeta = recordFocusCompletion(storedMeta, stored.mode, todayVietnamDate(now));
      writeStoredTimer(nextState);
      writeStoredFocusMeta(nextMeta);
    }
    const timer = setTimeout(() => {
      setState(nextState);
      setMeta(nextMeta);
      setNowMs(now);
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeStoredTimer(state);
  }, [hydrated, state]);

  useEffect(() => {
    if (!hydrated) return;
    writeStoredFocusMeta(meta);
  }, [hydrated, meta]);

  useEffect(() => {
    if (!state.running) return;
    const endsAt = state.endsAtMs;
    const activeMode = state.mode;
    const soundEnabled = meta.soundEnabled;
    const interval = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (endsAt !== null && current >= endsAt && completedEndsAtRef.current !== endsAt) {
        completedEndsAtRef.current = endsAt;
        setState((prev) => ({ ...prev, remainingSec: 0, running: false, endsAtMs: null }));
        setMeta((prev) => recordFocusCompletion(prev, activeMode, todayVietnamDate(current)));
        if (soundEnabled) playFocusChime();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [state.running, state.endsAtMs, state.mode, meta.soundEnabled]);

  const remaining = remainingSeconds(state, nowMs);
  const finished = hydrated && !state.running && remaining === 0;
  const completedCount = hydrated ? meta.completedCount : 0;

  return (
    <section className={styles.bar} aria-label={studyText(locale, "timerTitle")}>
      {/* Thu thành một dòng để bài học vẫn ở đầu màn hình điện thoại. */}
      <details>
        <summary className={styles.summary}>
          <span className={styles.title}>{studyText(locale, "timerTitle")}</span>
          <span className={styles.clock}>{formatClock(remaining)}</span>
          {completedCount > 0 && (
            <span className={styles.badge}>
              {completedCount} {studyText(locale, "sessionsUnit")}
            </span>
          )}
        </summary>
        <div className={styles.panel}>
          <div className={styles.modes} role="group" aria-label={studyText(locale, "focusGroupLabel")}>
            {FOCUS_MODES.map(({ mode, labelKey }) => (
              <button
                key={mode}
                type="button"
                className={styles.modeBtn}
                aria-pressed={state.mode === mode}
                onClick={() => {
                  completedEndsAtRef.current = null;
                  setNowMs(Date.now());
                  setState(switchMode(mode));
                }}
              >
                {studyText(locale, labelKey)}
              </button>
            ))}
          </div>
          <div className={styles.modes} role="group" aria-label={studyText(locale, "breakGroupLabel")}>
            {BREAK_MODES.map(({ mode, labelKey }) => (
              <button
                key={mode}
                type="button"
                className={styles.modeBtn}
                aria-pressed={state.mode === mode}
                onClick={() => {
                  completedEndsAtRef.current = null;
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
                completedEndsAtRef.current = null;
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
                completedEndsAtRef.current = null;
                setNowMs(Date.now());
                setState((prev) => resetTimer(prev));
              }}
            >
              {studyText(locale, "reset")}
            </button>
            <button
              type="button"
              className={styles.actionBtn}
              aria-pressed={meta.soundEnabled}
              onClick={() => setMeta((prev) => toggleFocusSound(prev))}
            >
              {studyText(locale, meta.soundEnabled ? "soundOn" : "soundOff")}
            </button>
            <span className={styles.count}>
              {studyText(locale, "sessionsToday")}: {completedCount} {studyText(locale, "sessionsUnit")}
            </span>
          </div>
        </div>
      </details>
      {finished && (
        <p className={styles.done} role="status">
          {studyText(locale, isFocusWorkMode(state.mode) ? "done" : "doneBreak")}
        </p>
      )}
    </section>
  );
}
