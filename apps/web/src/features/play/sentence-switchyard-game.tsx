"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import {
  buildOrderedResults,
  isSwitchyardOrderCorrect,
  SWITCHYARD_ITEMS,
  SWITCHYARD_KEYS,
} from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function SentenceSwitchyardLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [coupled, setCoupled] = useState<string[]>([]);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [results, setResults] = useState<PlayResult[] | null>(null);

  const item = SWITCHYARD_ITEMS[index]!;

  const couple = (id: string) => {
    if (solved || coupled.includes(id)) return;
    setCoupled((prev) => [...prev, id]);
    setFeedback(null);
  };

  const uncouple = (id: string) => {
    if (solved) return;
    setCoupled((prev) => prev.filter((x) => x !== id));
    setFeedback(null);
  };

  const dispatch = () => {
    if (isSwitchyardOrderCorrect(coupled, item)) {
      setSolved(true);
      setFeedback({ ok: true, text: `${locale === "vi" ? "Tàu lăn bánh! " : "Train dispatched! "}${item.explanation[locale]}` });
    } else {
      setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
      setFeedback({
        ok: false,
        text: locale === "vi" ? "Thứ tự toa từ chưa đúng. Thử sắp lại rồi cho tàu chạy." : "Car order is not right yet. Rearrange and dispatch again.",
      });
    }
  };

  const next = () => {
    if (index + 1 >= SWITCHYARD_ITEMS.length) {
      const done = buildOrderedResults(SWITCHYARD_KEYS, misses);
      setResults(done);
      onFinish({ results: done, track: null });
      return;
    }
    setIndex(index + 1);
    setCoupled([]);
    setSolved(false);
    setFeedback(null);
  };

  if (results) {
    return (
      <div className={styles.card}>
        <h3 className={styles.title}>{locale === "vi" ? "Bạn đã ghép xong mọi câu!" : "Every sentence is coupled!"}</h3>
        <SentenceSwitchyardResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {SWITCHYARD_ITEMS.length}</span>
        <span>{locale === "vi" ? "Ghép các toa từ lên đường ray theo đúng thứ tự" : "Couple word cars onto the track in order"}</span>
      </div>

      <div className={styles.card}>
        <h3 className={styles.title}>{item.meaning[locale]}</h3>

        <div className={styles.railTrack} aria-label={locale === "vi" ? "Đường ray đang ghép" : "Active coupled track"}>
          {coupled.length === 0 ? (
            <span className={styles.prompt}>{locale === "vi" ? "Bấm các toa bên dưới để nối vào đoàn tàu..." : "Click word cars below to couple..."}</span>
          ) : (
            coupled.map((id) => {
              const tok = item.tokens.find((t) => t.id === id)!;
              return (
                <button key={id} type="button" className={styles.carChip} onClick={() => uncouple(id)}>
                  <span lang={item.lang}>{tok.text}</span>
                  <span className={styles.carRole}>{tok.role[locale]}</span>
                </button>
              );
            })
          )}
        </div>

        <div className={styles.wordRow}>
          {item.tokens.map((tok) => (
            <button
              key={tok.id}
              type="button"
              className={styles.carChip}
              disabled={coupled.includes(tok.id) || solved}
              onClick={() => couple(tok.id)}
            >
              <span lang={item.lang}>{tok.text}</span>
              <span className={styles.carRole}>{tok.role[locale]}</span>
            </button>
          ))}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={dispatch}
            disabled={solved || coupled.length !== item.tokens.length}
          >
            {locale === "vi" ? "Cho tàu chạy" : "Dispatch train"}
          </button>
          {!solved && coupled.length > 0 && (
            <button type="button" className={styles.secondaryBtn} onClick={() => setCoupled([])}>
              {locale === "vi" ? "Tháo hết toa" : "Reset"}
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
              {index + 1 >= SWITCHYARD_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Câu tiếp theo" : "Next sentence"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function SentenceSwitchyardResults({ results }: { results: PlayResult[] }) {
  const { locale } = usePreferences();
  const rows = SWITCHYARD_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: it.meaning[locale], misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
