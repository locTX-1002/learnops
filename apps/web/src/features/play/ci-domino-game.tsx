"use client";

import { useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import { buildOrderedResults, CI_DOMINO_ITEMS, CI_DOMINO_KEYS, isCiOrderCorrect } from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";
import { TrainBuilder } from "./train-builder";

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

  const arrange = (next: string[]) => {
    setOrder(next);
    setRan(false);
  };
  // Chỉ tô đỏ từ toa sai đầu tiên: các toa sau nó lệch theo, tô hết thì không biết bắt đầu sửa từ đâu.
  const firstWrong = order.findIndex((id, position) => item.expectedOrder[position] !== id);
  const marks: Record<string, "ok" | "bad"> = {};
  if (ran) {
    order.forEach((id, position) => {
      if (firstWrong === -1 || position < firstWrong) marks[id] = "ok";
      else if (position === firstWrong) marks[id] = "bad";
    });
  }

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
        <h3 className={styles.title}>{locale === "vi" ? "Bạn đã xếp xong mọi dây chuyền!" : "Every pipeline is in order!"}</h3>
        <CiDominoResults results={results} />
        {children}
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>{index + 1} / {CI_DOMINO_ITEMS.length}</span>
        <span>{locale === "vi" ? "Xếp các bước theo thứ tự an toàn rồi chạy thử" : "Order safe CI stages and run pipeline"}</span>
      </div>

      <div className={styles.card}>
        <p className={styles.prompt}>{item.prompt[locale]}</p>

        <TrainBuilder
          key={item.key}
          cars={item.stages.map(({ id, label }) => ({ id, label }))}
          order={order}
          onOrder={arrange}
          running={solved}
          marks={marks}
          labels={
            locale === "vi"
              ? { train: "Các bước đang xếp", empty: "Chạm vào bước bên dưới, hoặc kéo lên đây.", yard: "Các bước chưa xếp" }
              : { train: "Stages in order", empty: "Tap a stage below, or drag it up here.", yard: "Waiting stages" }
          }
        />

        <div className={styles.actions}>
          {solved ? (
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= CI_DOMINO_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Màn tiếp theo" : "Next pipeline"}
            </button>
          ) : (
            <>
              <button type="button" className={styles.primaryBtn} disabled={order.length !== item.stages.length} onClick={runPipeline}>
                {locale === "vi" ? "Chạy thử" : "Run Pipeline"}
              </button>
              {order.length > 0 && (
                <button type="button" className={styles.secondaryBtn} onClick={() => arrange([])}>
                  {locale === "vi" ? "Xếp lại" : "Reset"}
                </button>
              )}
            </>
          )}
        </div>

        {ran && (
          <p className={styles.notice} role="status" data-tone={solved ? "good" : "warn"}>
            {solved
              ? `${locale === "vi" ? "Chạy xanh hết! " : "Pipeline green! "}${item.explanation[locale]}`
              : locale === "vi" ? "Thứ tự này chưa an toàn. Bạn thử đổi toa viền đỏ trước nhé." : "This order is not safe yet. Start by moving the car outlined in red."}
          </p>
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
