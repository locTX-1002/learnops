"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import { buildOrderedResults, CI_DOMINO_ITEMS, CI_DOMINO_KEYS, isCiOrderCorrect } from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function CiDominoLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [order, setOrder] = useState<string[]>([]);
  const [ran, setRan] = useState(false);
  const [solved, setSolved] = useState(false);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [results, setResults] = useState<PlayResult[] | null>(null);

  const item = CI_DOMINO_ITEMS[index]!;

  const pushStage = (id: string) => {
    if (solved || order.includes(id)) return;
    setOrder((prev) => [...prev, id]);
    setRan(false);
  };

  const popStage = (id: string) => {
    if (solved) return;
    setOrder((prev) => prev.filter((x) => x !== id));
    setRan(false);
  };

  const runPipeline = () => {
    setRan(true);
    if (isCiOrderCorrect(order, item)) {
      setSolved(true);
    } else {
      setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
    }
  };

  const next = () => {
    if (index + 1 >= CI_DOMINO_ITEMS.length) {
      const done = buildOrderedResults(CI_DOMINO_KEYS, misses);
      setResults(done);
      onFinish({ results: done, track: null });
      return;
    }
    setIndex(index + 1);
    setOrder([]);
    setRan(false);
    setSolved(false);
  };

  if (results) {
    return (
      <div className={styles.card}>
        <h3 className={styles.title}>{locale === "vi" ? "Hoàn thành CI Pipeline Domino!" : "CI Pipeline Domino complete!"}</h3>
        <CiDominoResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {CI_DOMINO_ITEMS.length}</span>
        <span>{locale === "vi" ? "Xếp các chặng CI an toàn rồi chạy pipeline" : "Order safe CI stages and run pipeline"}</span>
      </div>

      <div className={styles.card}>
        <p className={styles.prompt}>{item.prompt[locale]}</p>

        <div className={styles.railTrack}>
          {order.length === 0 ? (
            <span className={styles.prompt}>{locale === "vi" ? "Chọn các bước bên dưới theo thứ tự..." : "Select stages below in order..."}</span>
          ) : (
            <div className={styles.dominoRail}>
              {order.map((id, pos) => {
                const st = item.stages.find((s) => s.id === id)!;
                const state = ran ? (item.expectedOrder[pos] === id ? "ok" : "bad") : undefined;
                return (
                  <button key={id} type="button" className={styles.dominoNode} data-state={state} onClick={() => popStage(id)}>
                    <span>{pos + 1}. {st.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.wordRow}>
          {item.stages.map((st) => (
            <button
              key={st.id}
              type="button"
              className={styles.carChip}
              disabled={order.includes(st.id) || solved}
              onClick={() => pushStage(st.id)}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={solved || order.length !== item.stages.length}
            onClick={runPipeline}
          >
            {locale === "vi" ? "Chạy Pipeline" : "Run Pipeline"}
          </button>
          {!solved && order.length > 0 && (
            <button type="button" className={styles.secondaryBtn} onClick={() => { setOrder([]); setRan(false); }}>
              {locale === "vi" ? "Xếp lại" : "Reset"}
            </button>
          )}
        </div>

        {ran && (
          <p className={styles.notice} role="status" data-tone={solved ? "good" : "warn"}>
            {solved
              ? `${locale === "vi" ? "Pipeline xanh 100%! " : "Pipeline green! "}${item.explanation[locale]}`
              : locale === "vi" ? "Thứ tự domino chưa an toàn (xem ô đỏ). Thử xếp lại." : "Unsafe domino order (see red nodes). Try reordering."}
          </p>
        )}

        {solved && (
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= CI_DOMINO_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Màn tiếp theo" : "Next pipeline"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function CiDominoResults({ results }: { results: PlayResult[] }) {
  const { locale } = usePreferences();
  const rows = CI_DOMINO_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: it.prompt[locale], misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
