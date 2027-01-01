"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { NoVoiceNotice, useWordSpeech } from "./language-game-parts";
import { SPEECH_RATE, stopSpeaking } from "./word-voice";
import { ResultList } from "./result-list";
import {
  buildOrderedResults,
  checkBeatSelection,
  SHADOWING_BEAT_ITEMS,
  SHADOWING_BEAT_KEYS,
} from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function ShadowingBeatLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [results, setResults] = useState<PlayResult[] | null>(null);

  const item = SHADOWING_BEAT_ITEMS[index]!;
  const { canSpeak, speak } = useWordSpeech("en-US");

  const toggleWord = (wi: number) => {
    if (solved) return;
    setSelected((prev) => (prev.includes(wi) ? prev.filter((x) => x !== wi) : [...prev, wi]));
    setFeedback(null);
  };

  const check = () => {
    if (checkBeatSelection(selected, item.stressedIndices)) {
      setSolved(true);
      setFeedback({ ok: true, text: `${locale === "vi" ? "Đúng nhịp! " : "On beat! "}${item.tip[locale]}` });
    } else {
      // Lần sai đầu chỉ báo số từ để bạn nghe lại; từ lần thứ hai mới chỉ rõ.
      const hint = (misses[item.key] ?? 0) > 0 ? ` ${item.tip[locale]}` : "";
      setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
      setFeedback({
        ok: false,
        text:
          locale === "vi"
            ? `Chưa đúng. Câu này có ${item.stressedIndices.length} từ được nhấn.${hint}`
            : `Not quite. This line has ${item.stressedIndices.length} stressed words.${hint}`,
      });
    }
  };

  const next = () => {
    stopSpeaking();
    if (index + 1 >= SHADOWING_BEAT_ITEMS.length) {
      const done = buildOrderedResults(SHADOWING_BEAT_KEYS, misses);
      setResults(done);
      onFinish({ results: done, track: null });
      return;
    }
    setIndex(index + 1);
    setSelected([]);
    setSolved(false);
    setFeedback(null);
  };

  if (results) {
    return (
      <div className={styles.card}>
        <h3 className={styles.title}>{locale === "vi" ? "Bạn đã bắt nhịp xong mọi câu!" : "You caught every beat!"}</h3>
        <ShadowingBeatResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {SHADOWING_BEAT_ITEMS.length}</span>
        <span>{locale === "vi" ? "Chạm vào những từ được nhấn mạnh" : "Tap the stressed rhythm beats"}</span>
      </div>

      <div className={styles.card}>
        <p className={styles.prompt}>{item.translation[locale]}</p>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => speak(item.sentence, "en-US", SPEECH_RATE.slow)}
          >
            {locale === "vi" ? "Nghe chậm 0.75x" : "Slow 0.75x"}
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => speak(item.sentence, "en-US", SPEECH_RATE.normal)}
          >
            {locale === "vi" ? "Nghe thường 1.0x" : "Normal 1.0x"}
          </button>
        </div>

        <NoVoiceNotice canSpeak={canSpeak} className={styles.notice} />

        <div className={styles.beatTrack} data-solved={solved || undefined} role="group" aria-label={item.sentence}>
          {item.words.map((word, wi) => (
            <button
              key={`${item.key}-${wi}`}
              type="button"
              className={styles.wordBeatBtn}
              aria-pressed={selected.includes(wi)}
              onClick={() => toggleWord(wi)}
            >
              <span className={styles.beatLamp} aria-hidden="true" />
              {word}
            </button>
          ))}
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={check} disabled={solved}>
            {locale === "vi" ? "Kiểm tra nhịp nhấn" : "Check beats"}
          </button>
          {!solved && (
            <button type="button" className={styles.secondaryBtn} onClick={() => setSelected([])}>
              {locale === "vi" ? "Chọn lại" : "Reset"}
            </button>
          )}
        </div>

        {feedback && (
          <p className={styles.notice} role="status" data-tone={feedback.ok ? "good" : "warn"}>
            {feedback.text}
          </p>
        )}

        {solved && (
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= SHADOWING_BEAT_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Câu tiếp theo" : "Next line"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ShadowingBeatResults({ results }: { results: PlayResult[] }) {
  const rows = SHADOWING_BEAT_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: it.sentence, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
