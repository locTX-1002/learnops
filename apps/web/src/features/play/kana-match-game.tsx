"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  chooseAltTarget,
  createMissMap,
  incrementMiss,
  KANA_MATCH_ITEMS,
  KANA_MATCH_KEYS,
  toOrderedResults,
  updateCombo,
  type ComboState,
  type PairSide,
} from "./language-games-data";
import { GameHud, SpeakerIcon, useWordSpeech, Waveform } from "./language-game-parts";
import styles from "./language-games.module.css";
import { ResultList } from "./result-list";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const TEXTS = {
  vi: {
    step: (i: number, n: number) => `Cặp ${i} / ${n}`,
    combo: (c: number) => `Chuỗi ${c}`,
    listen: "Nghe âm Nhật",
    replay: "Nghe lại",
    prompt: "Nghe âm tiếng Nhật rồi lật đúng chữ kana.",
    hintButton: "Hiện gợi ý romaji",
    hintPrefix: "Gợi ý (máy bạn chưa có giọng tiếng Nhật):",
    wrong: (romaji: string, kana: string) => `Chưa đúng. Thẻ đó là ${kana} (${romaji}). Hãy lật thẻ còn lại!`,
    right: (romaji: string, kana: string) => `Chính xác! Bạn đã bắt đúng ${kana} (${romaji}).`,
    next: "Cặp tiếp theo",
    seeResult: "Xem kết quả",
    doneTitle: "Đã hoàn thành Kana Match",
    bestCombo: (n: number) => `Chuỗi đúng dài nhất: ${n}`,
    perfectCount: (ok: number, total: number) => `Đúng ngay lần đầu: ${ok}/${total}`,
  },
  en: {
    step: (i: number, n: number) => `Pair ${i} / ${n}`,
    combo: (c: number) => `Streak ${c}`,
    listen: "Play Japanese sound",
    replay: "Replay",
    prompt: "Listen to the Japanese sound and flip the matching kana tile.",
    hintButton: "Show romaji clue",
    hintPrefix: "Clue (no Japanese voice on this device):",
    wrong: (romaji: string, kana: string) => `Not quite. That tile is ${kana} (${romaji}). Try the other tile!`,
    right: (romaji: string, kana: string) => `Correct! You matched ${kana} (${romaji}).`,
    next: "Next pair",
    seeResult: "View results",
    doneTitle: "Kana Match complete",
    bestCombo: (n: number) => `Best streak: ${n}`,
    perfectCount: (ok: number, total: number) => `Right first time: ${ok}/${total}`,
  },
} as const;

export function KanaMatchLesson({
  startsAtOnce,
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const tx = TEXTS[locale];
  const [index, setIndex] = useState(0);
  const [misses, setMisses] = useState<Record<string, number>>(() => createMissMap(KANA_MATCH_KEYS));
  const [combo, setCombo] = useState<ComboState>({ current: 0, best: 0 });
  const [comboPop, setComboPop] = useState(false);
  const [flipped, setFlipped] = useState<Record<PairSide, boolean>>({ a: false, b: false });
  const [pickedWrong, setPickedWrong] = useState<PairSide | null>(null);
  const [solvedSide, setSolvedSide] = useState<PairSide | null>(null);
  const [showClue, setShowClue] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [results, setResults] = useState<PlayResult[] | null>(null);
  const finishRef = useRef(onFinish);
  const autoPlayedRef = useRef(false);
  const { canSpeak, isSpeaking, speak } = useWordSpeech("ja-JP", 900);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  const item = KANA_MATCH_ITEMS[index]!;
  const targetSide = chooseAltTarget(item.defaultTarget, index, false);
  const targetOption = item[targetSide];

  const playTarget = useCallback(() => {
    setHasPlayed(true);
    const ok = speak(targetOption.speechText, "ja-JP");
    if (!ok) setShowClue(true);
  }, [speak, targetOption.speechText]);

  useEffect(() => {
    if (!startsAtOnce || autoPlayedRef.current || index !== 0 || results) return;
    autoPlayedRef.current = true;
    const id = window.setTimeout(() => {
      playTarget();
    }, 80);
    return () => window.clearTimeout(id);
  }, [index, playTarget, results, startsAtOnce]);

  function handleFlip(side: PairSide) {
    if (solvedSide) return;
    if (side === targetSide) {
      setFlipped({ a: true, b: true });
      setSolvedSide(side);
      setCombo((prev) => updateCombo(prev, true));
      setComboPop(true);
      window.setTimeout(() => setComboPop(false), 360);
    } else {
      setFlipped((prev) => ({ ...prev, [side]: true }));
      setPickedWrong(side);
      setMisses((prev) => incrementMiss(prev, item.key));
      setCombo((prev) => updateCombo(prev, false));
    }
  }

  function handleNext() {
    if (index + 1 >= KANA_MATCH_ITEMS.length) {
      const finalResults = toOrderedResults(KANA_MATCH_KEYS, misses);
      setResults(finalResults);
      finishRef.current({ results: finalResults, track: null });
      return;
    }
    const nextIdx = index + 1;
    setIndex(nextIdx);
    setFlipped({ a: false, b: false });
    setPickedWrong(null);
    setSolvedSide(null);
    setShowClue(false);
    setHasPlayed(false);
    const nextItem = KANA_MATCH_ITEMS[nextIdx]!;
    const nextOpt = nextItem[chooseAltTarget(nextItem.defaultTarget, nextIdx, false)];
    window.setTimeout(() => {
      setHasPlayed(true);
      const ok = speak(nextOpt.speechText, "ja-JP");
      if (!ok) setShowClue(true);
    }, 60);
  }

  useEffect(() => {
    if (results) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "1") handleFlip("a");
      else if (event.key === "2") handleFlip("b");
      else if (event.key.toLowerCase() === "r") playTarget();
      else if (event.key === "Enter" && solvedSide) handleNext();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (results) {
    const perfect = results.filter((row) => row.misses === 0).length;
    return (
      <div className={styles.endCard}>
        <h3>{tx.doneTitle}</h3>
        <div className={styles.endStats}>
          <span className={styles.statChip}>{tx.perfectCount(perfect, results.length)}</span>
          <span className={styles.statChip}>{tx.bestCombo(combo.best)}</span>
        </div>
        <KanaMatchResults results={results} />
        {children}
      </div>
    );
  }

  const clueVisible = showClue || !canSpeak;

  return (
    <div className={styles.shell}>
      <GameHud
        step={index + 1}
        total={KANA_MATCH_ITEMS.length}
        combo={combo.current}
        comboPop={comboPop}
        stepText={tx.step(index + 1, KANA_MATCH_ITEMS.length)}
        comboText={tx.combo(combo.current)}
      />

      <div className={styles.audioDeck}>
        <button type="button" className={styles.listenBtn} onClick={playTarget}>
          <SpeakerIcon />
          <span>{hasPlayed ? tx.replay : tx.listen}</span>
        </button>
        <Waveform isPlaying={isSpeaking} />
        <span className={styles.contrastTag}>{locale === "vi" ? item.scriptLabelVi : item.scriptLabelEn}</span>

        <div className={styles.deckMeta}>
          <p className={styles.deckPrompt}>{tx.prompt}</p>
          {canSpeak && !clueVisible && !solvedSide && (
            <button type="button" className="text-link" onClick={() => setShowClue(true)}>
              {tx.hintButton}
            </button>
          )}
        </div>

        {clueVisible && (
          <p className={styles.fallbackHint} role="status">
            {tx.hintPrefix} <strong>/{targetOption.romaji}/</strong> ({targetOption.anchorWord}:{" "}
            {locale === "vi" ? targetOption.anchorVi : targetOption.anchorEn})
          </p>
        )}
      </div>

      <div className={styles.kanaGrid}>
        {(["a", "b"] as const).map((side, idx) => {
          const opt = item[side];
          const isFlipped = flipped[side];
          const cardResult =
            solvedSide && side === targetSide
              ? "right"
              : pickedWrong === side
                ? "wrong"
                : undefined;

          return (
            <button
              key={side}
              type="button"
              className={styles.flipSlot}
              disabled={solvedSide !== null || (isFlipped && pickedWrong === side)}
              onClick={() => handleFlip(side)}
              aria-label={`${idx + 1}: ${opt.kana}`}
            >
              <span className={styles.flipCard} data-flipped={isFlipped} data-result={cardResult}>
                <span className={`${styles.flipFace} ${styles.flipFront}`}>
                  <span className={styles.cardKeycap} aria-hidden="true">
                    {idx + 1}
                  </span>
                  <span className={styles.kanaGlyph} lang="ja">
                    {opt.kana}
                  </span>
                </span>
                <span className={`${styles.flipFace} ${styles.flipBack}`}>
                  <span className={styles.kanaBackHead}>
                    <span className={styles.kanaBackGlyph} lang="ja">
                      {opt.kana}
                    </span>
                    <span className={styles.kanaRomaji}>{opt.romaji}</span>
                  </span>
                  <span className={styles.kanaAnchor}>
                    {opt.anchorWord} - {locale === "vi" ? opt.anchorVi : opt.anchorEn}
                  </span>
                  <span className={styles.kanaTip}>{locale === "vi" ? opt.strokeTipVi : opt.strokeTipEn}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div
        className={styles.feedback}
        data-tone={solvedSide ? "right" : pickedWrong ? "wrong" : undefined}
        role="status"
      >
        {solvedSide ? (
          <strong>{tx.right(targetOption.romaji, targetOption.kana)}</strong>
        ) : pickedWrong ? (
          <strong>{tx.wrong(item[pickedWrong].romaji, item[pickedWrong].kana)}</strong>
        ) : (
          <span>{item.contrastLabel}</span>
        )}
      </div>

      {solvedSide && (
        <div className={styles.actions}>
          <button type="button" className="button" onClick={handleNext}>
            {index + 1 >= KANA_MATCH_ITEMS.length ? tx.seeResult : tx.next}
          </button>
        </div>
      )}
    </div>
  );
}

export function KanaMatchResults({ results }: { results: PlayResult[] }) {
  const rows = KANA_MATCH_ITEMS.flatMap((item) => {
    const found = results.find(({ key }) => key === item.key);
    return found ? [{ key: item.key, label: `${item.a.kana} (${item.a.romaji}) / ${item.b.kana} (${item.b.romaji})`, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
