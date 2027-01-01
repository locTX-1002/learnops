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
import { TrainBuilder } from "./train-builder";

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

  const arrange = (order: string[]) => {
    setCoupled(order);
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
        <span>{locale === "vi" ? "Ghép các toa chữ thành câu, đọc từ trái sang phải" : "Couple the word cars into a sentence, left to right"}</span>
      </div>

      <div className={styles.card}>
        <h3 className={styles.title}>{item.meaning[locale]}</h3>

        <TrainBuilder
          key={item.key}
          cars={item.tokens.map(({ id, text, role }) => ({ id, label: text, note: role[locale], lang: item.lang }))}
          order={coupled}
          onOrder={arrange}
          running={solved}
          labels={
            locale === "vi"
              ? { train: "Đoàn tàu đang ghép", empty: "Chạm vào toa bên dưới, hoặc kéo toa lên đây.", yard: "Các toa chưa ghép" }
              : { train: "Train being coupled", empty: "Tap a car below, or drag it up here.", yard: "Waiting cars" }
          }
        />

        <div className={styles.actions}>
          {solved ? (
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= SWITCHYARD_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Câu tiếp theo" : "Next sentence"}
            </button>
          ) : (
            <>
              <button type="button" className={styles.primaryBtn} onClick={dispatch} disabled={coupled.length !== item.tokens.length}>
                {locale === "vi" ? "Cho tàu chạy" : "Dispatch train"}
              </button>
              {coupled.length > 0 && (
                <button type="button" className={styles.secondaryBtn} onClick={() => arrange([])}>
                  {locale === "vi" ? "Tháo hết toa" : "Reset"}
                </button>
              )}
            </>
          )}
        </div>

        {feedback && (
          <p className={styles.notice} role="status" data-tone={feedback.ok ? "good" : "warn"}>
            {feedback.text}
          </p>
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
