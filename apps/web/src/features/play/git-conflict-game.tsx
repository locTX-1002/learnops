"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import { buildOrderedResults, GIT_CONFLICT_ITEMS, GIT_CONFLICT_KEYS } from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function GitConflictLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [solved, setSolved] = useState(false);
  const [results, setResults] = useState<PlayResult[] | null>(null);

  const item = GIT_CONFLICT_ITEMS[index]!;

  const choose = (optId: string, correct: boolean) => {
    if (solved) return;
    setPicked(optId);
    if (correct) {
      setSolved(true);
    } else {
      setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
    }
  };

  const next = () => {
    if (index + 1 >= GIT_CONFLICT_ITEMS.length) {
      const done = buildOrderedResults(GIT_CONFLICT_KEYS, misses);
      setResults(done);
      onFinish({ results: done, track: null });
      return;
    }
    setIndex(index + 1);
    setPicked(null);
    setSolved(false);
  };

  if (results) {
    return (
      <div className={styles.card}>
        <h3 className={styles.title}>{locale === "vi" ? "Hoàn thành Git Conflict Rail!" : "Git Conflict Rail complete!"}</h3>
        <GitConflictResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {GIT_CONFLICT_ITEMS.length}</span>
        <span>{item.file}</span>
      </div>

      <div className={styles.card}>
        <p className={styles.prompt}>{item.prompt[locale]}</p>

        <div className={styles.conflictGrid}>
          <div className={`${styles.diffPane} ${styles.diffHead}`}>{item.headBlock}</div>
          <div className={`${styles.diffPane} ${styles.diffIncoming}`}>{item.incomingBlock}</div>
        </div>

        <div className={styles.optionStack}>
          {item.options.map((opt) => {
            const state = picked === opt.id ? (opt.correct ? "right" : "wrong") : undefined;
            return (
              <button
                key={opt.id}
                type="button"
                className={styles.optionBtn}
                data-state={state}
                disabled={solved && !opt.correct}
                onClick={() => choose(opt.id, opt.correct)}
              >
                <strong>{opt.label[locale]}</strong>
                <span className={styles.optionPreview}>{opt.preview}</span>
              </button>
            );
          })}
        </div>

        {picked && (
          <p className={styles.notice} role="status" data-tone={solved ? "good" : "warn"}>
            {solved
              ? `${locale === "vi" ? "Hai tuyến đã thông về main! " : "Branches merged cleanly! "}${item.explanation[locale]}`
              : locale === "vi" ? "Cách gỡ này còn rủi ro. Hãy chọn phương án an toàn hơn." : "This merge choice leaves a risk. Pick a safer resolution."}
          </p>
        )}

        {solved && (
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= GIT_CONFLICT_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Conflict tiếp theo" : "Next conflict"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function GitConflictResults({ results }: { results: PlayResult[] }) {
  const rows = GIT_CONFLICT_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: it.file, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
