"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import { buildOrderedResults, SQL_OPTIMIZER_ITEMS, SQL_OPTIMIZER_KEYS } from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function SqlOptimizerLesson({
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

  const item = SQL_OPTIMIZER_ITEMS[index]!;
  const chosenOption = item.options.find((o) => o.id === picked) ?? null;
  const activeMs = chosenOption ? chosenOption.latencyMs : item.baselineMs;
  const activePlan = chosenOption ? chosenOption.plan : item.explainBefore;

  const choose = (optId: string, correct: boolean) => {
    if (solved) return;
    setPicked(optId);
    if (correct) setSolved(true);
    else setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
  };

  const next = () => {
    if (index + 1 >= SQL_OPTIMIZER_ITEMS.length) {
      const done = buildOrderedResults(SQL_OPTIMIZER_KEYS, misses);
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
        <h3 className={styles.title}>{locale === "vi" ? "Hoàn thành SQL Query Optimizer!" : "SQL Query Optimizer complete!"}</h3>
        <SqlOptimizerResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {SQL_OPTIMIZER_ITEMS.length}</span>
        <span>{locale === "vi" ? `Mục tiêu <= ${item.targetMs}ms` : `Target <= ${item.targetMs}ms`}</span>
      </div>

      <div className={styles.card}>
        <p className={styles.prompt}>{item.prompt[locale]}</p>
        <pre className={styles.codeBox}>{item.query}</pre>

        <div className={styles.meterRow}>
          <span className={styles.latencyBadge} data-level={activeMs <= item.targetMs * 2 ? "fast" : "slow"}>
            {activeMs}ms
          </span>
          <span className={styles.optionPreview}>{activePlan}</span>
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
                <strong>{opt.label}</strong>
              </button>
            );
          })}
        </div>

        {picked && (
          <p className={styles.notice} role="status" data-tone={solved ? "good" : "warn"}>
            {solved
              ? `${locale === "vi" ? "Tối ưu thành công! " : "Optimized! "}${item.explanation[locale]}`
              : locale === "vi" ? "Độ trễ vẫn cao, thử phương án tối ưu khác." : "Latency is still high, try another optimization."}
          </p>
        )}

        {solved && (
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= SQL_OPTIMIZER_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Truy vấn tiếp theo" : "Next query"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function SqlOptimizerResults({ results }: { results: PlayResult[] }) {
  const rows = SQL_OPTIMIZER_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: it.key, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
