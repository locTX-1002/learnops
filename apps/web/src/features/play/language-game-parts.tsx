"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { hasVoice, SPEECH_RATE, speakUtterance, stopSpeaking, watchVoices, type SpeechRate } from "./word-voice";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { writingText } from "@/features/writing/writing-texts";
import styles from "./language-games.module.css";

const WAVE_BARS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

export function useWordSpeech(lang: string, pulseMs = 950) {
  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(lang),
    () => true,
  );
  const [isSpeaking, setSpeaking] = useState(false);
  const [speechFailed, setSpeechFailed] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearPulse = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPulse();
      stopSpeaking();
    };
  }, [clearPulse]);

  const speak = useCallback(
    (text: string, overrideLang?: string, rate: SpeechRate = SPEECH_RATE.slow) => {
      const targetLang = overrideLang ?? lang;
      clearPulse();
      const started = speakUtterance(text, targetLang, {
        rate,
        onFail: () => {
          clearPulse();
          setSpeaking(false);
          setSpeechFailed(true);
        },
      });
      if (!started) {
        setSpeaking(false);
        setSpeechFailed(true);
        return false;
      }
      setSpeechFailed(false);
      setSpeaking(true);
      timerRef.current = window.setTimeout(() => {
        setSpeaking(false);
        timerRef.current = null;
      }, pulseMs);
      return true;
    },
    [clearPulse, lang, pulseMs],
  );

  const resetFailure = useCallback(() => setSpeechFailed(false), []);
  // Danh sách giọng nạp xong sau khi đã báo hỏng thì cho nghe lại.
  useEffect(() => watchVoices(resetFailure), [resetFailure]);

  return { canSpeak: canSpeak && !speechFailed, speechFailed, isSpeaking, speak, resetFailure };
}

/** Báo khi máy không đọc được, để nút nghe không im lặng. */
export function NoVoiceNotice({ canSpeak, className }: { canSpeak: boolean; className?: string }) {
  const { locale } = usePreferences();
  if (canSpeak) return null;
  return (
    <p className={className} role="status">
      {writingText(locale, "listenUnavailable")}
    </p>
  );
}

export function GameHud({
  step,
  total,
  combo,
  comboPop,
  stepText,
  comboText,
}: {
  step: number;
  total: number;
  combo: number;
  comboPop: boolean;
  stepText: string;
  comboText: string;
}) {
  return (
    <div className={styles.hud} data-total={total}>
      <div className={styles.progressWrap}>
        <span className={styles.stepLabel}>{stepText}</span>
        <div className={styles.rail} aria-hidden="true">
          <span className={styles.railFill} data-step={Math.min(step, total)} />
        </div>
      </div>
      <span
        className={styles.comboBadge}
        data-active={combo >= 2 || undefined}
        data-pop={comboPop || undefined}
        aria-live="polite"
      >
        {comboText}
      </span>
    </div>
  );
}

export function Waveform({ isPlaying }: { isPlaying: boolean }) {
  return (
    <span className={styles.waveform} data-playing={isPlaying || undefined} aria-hidden="true">
      {WAVE_BARS.map((index) => (
        <span key={index} className={styles.waveBar} data-i={index} />
      ))}
    </span>
  );
}

export function SpeakerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}
