"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  chooseAltTarget,
  createMissMap,
  incrementMiss,
  MINIMAL_PAIRS_ITEMS,
  MINIMAL_PAIRS_KEYS,
  toOrderedResults,
  updateCombo,
  type ComboState,
  type EnglishAccent,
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
    listen: "Nghe từ",
    replay: "Nghe lại",
    accentLabel: "Chọn giọng đọc tiếng Anh",
    prompt: "Nghe kỹ âm đang phát rồi chọn đúng từ bạn nghe được.",
    hintPrefix: "Gợi ý phát âm (thiết bị chưa có giọng):",
    hintButton: "Hiện gợi ý phiên âm",
    wrong: (word: string, ipa: string) => `Chưa đúng. Bạn vừa chọn ${word} (${ipa}). Hãy nghe lại và thử từ còn lại.`,
    right: (word: string, ipa: string) => `Chuẩn rồi! Từ mục tiêu là ${word} (${ipa}).`,
    next: "Cặp tiếp theo",
    seeResult: "Xem kết quả",
    doneTitle: "Đã hoàn thành Minimal Pairs",
    bestCombo: (n: number) => `Chuỗi đúng dài nhất: ${n}`,
    perfectCount: (ok: number, total: number) => `Đúng ngay lần đầu: ${ok}/${total}`,
  },
  en: {
    step: (i: number, n: number) => `Pair ${i} / ${n}`,
    combo: (c: number) => `Streak ${c}`,
    listen: "Play word",
    replay: "Replay",
    accentLabel: "Select English accent",
    prompt: "Listen closely and pick the word you hear.",
    hintPrefix: "Phonetic clue (no voice on this device):",
    hintButton: "Show phonetic clue",
    wrong: (word: string, ipa: string) => `Not quite. You picked ${word} (${ipa}). Replay and try the other word.`,
    right: (word: string, ipa: string) => `Spot on! Target word: ${word} (${ipa}).`,
    next: "Next pair",
    seeResult: "View results",
    doneTitle: "Minimal Pairs complete",
    bestCombo: (n: number) => `Best streak: ${n}`,
    perfectCount: (ok: number, total: number) => `Right first time: ${ok}/${total}`,
  },
} as const;

export function MinimalPairsLesson({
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
  const [accent, setAccent] = useState<EnglishAccent>("en-US");
  const [index, setIndex] = useState(0);
  const [misses, setMisses] = useState<Record<string, number>>(() => createMissMap(MINIMAL_PAIRS_KEYS));
  const [combo, setCombo] = useState<ComboState>({ current: 0, best: 0 });
  const [comboPop, setComboPop] = useState(false);
  const [pickedWrong, setPickedWrong] = useState<PairSide | null>(null);
  const [solvedSide, setSolvedSide] = useState<PairSide | null>(null);
  const [showClue, setShowClue] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [results, setResults] = useState<PlayResult[] | null>(null);
  const finishRef = useRef(onFinish);
  const autoPlayedRef = useRef(false);
  const { canSpeak, isSpeaking, speak, resetFailure } = useWordSpeech(accent, 900);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  const item = MINIMAL_PAIRS_ITEMS[index]!;
  const targetSide = chooseAltTarget(item.defaultTarget, index, false);
  const targetWord = item[targetSide];
  const ipaOf = (side: PairSide) => (accent === "en-US" ? item[side].ipaUs : item[side].ipaGb);

  const playTarget = useCallback(
    (overrideAccent?: EnglishAccent) => {
      setHasPlayed(true);
      const ok = speak(targetWord.word, overrideAccent ?? accent);
      if (!ok) setShowClue(true);
    },
    [accent, speak, targetWord.word],
  );

  useEffect(() => {
    if (!startsAtOnce || autoPlayedRef.current || index !== 0 || results) return;
    autoPlayedRef.current = true;
    const id = window.setTimeout(() => {
      playTarget();
    }, 80);
    return () => window.clearTimeout(id);
  }, [index, playTarget, results, startsAtOnce]);

  function handleAccentChange(next: EnglishAccent) {
    setAccent(next);
    resetFailure();
    if (hasPlayed && !results) {
      playTarget(next);
    }
  }

  function handlePick(side: PairSide) {
    if (solvedSide) return;
    if (side === targetSide) {
      setSolvedSide(side);
      setPickedWrong(null);
      setCombo((prev) => updateCombo(prev, true));
      setComboPop(true);
      window.setTimeout(() => setComboPop(false), 360);
    } else {
      setPickedWrong(side);
      setMisses((prev) => incrementMiss(prev, item.key));
      setCombo((prev) => updateCombo(prev, false));
    }
  }

  function handleNext() {
    if (index + 1 >= MINIMAL_PAIRS_ITEMS.length) {
      const finalResults = toOrderedResults(MINIMAL_PAIRS_KEYS, misses);
      setResults(finalResults);
      finishRef.current({ results: finalResults, track: null });
      return;
    }
    const nextIdx = index + 1;
    setIndex(nextIdx);
    setPickedWrong(null);
    setSolvedSide(null);
    setShowClue(false);
    setHasPlayed(false);
    const nextItem = MINIMAL_PAIRS_ITEMS[nextIdx]!;
    const nextTarget = nextItem[chooseAltTarget(nextItem.defaultTarget, nextIdx, false)];
    window.setTimeout(() => {
      setHasPlayed(true);
      const ok = speak(nextTarget.word, accent);
      if (!ok) setShowClue(true);
    }, 60);
  }

  useEffect(() => {
    if (results) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "1") handlePick("a");
      else if (event.key === "2") handlePick("b");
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
        <MinimalPairsResults results={results} />
        {children}
      </div>
    );
  }

  const clueVisible = showClue || !canSpeak;

  return (
    <div className={styles.shell}>
      <GameHud
        step={index + 1}
        total={MINIMAL_PAIRS_ITEMS.length}
        combo={combo.current}
        comboPop={comboPop}
        stepText={tx.step(index + 1, MINIMAL_PAIRS_ITEMS.length)}
        comboText={tx.combo(combo.current)}
      />

      <div className={styles.audioDeck}>
        <button type="button" className={styles.listenBtn} onClick={() => playTarget()}>
          <SpeakerIcon />
          <span>{hasPlayed ? tx.replay : tx.listen}</span>
        </button>
        <Waveform isPlaying={isSpeaking} />
        <span className={styles.contrastTag}>{item.contrastLabel}</span>

        <div className={styles.accentSwitch} role="group" aria-label={tx.accentLabel}>
          <button
            type="button"
            className={styles.accentBtn}
            aria-pressed={accent === "en-US"}
            onClick={() => handleAccentChange("en-US")}
          >
            en-US
          </button>
          <button
            type="button"
            className={styles.accentBtn}
            aria-pressed={accent === "en-GB"}
            onClick={() => handleAccentChange("en-GB")}
          >
            en-GB
          </button>
        </div>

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
            {tx.hintPrefix} <strong>{ipaOf(targetSide)}</strong> ({locale === "vi" ? targetWord.mouthTipVi : targetWord.mouthTipEn})
          </p>
        )}
      </div>

      <div className={styles.pairGrid}>
        {(["a", "b"] as const).map((side, idx) => {
          const entry = item[side];
          const cardResult = solvedSide === side ? "right" : pickedWrong === side ? "wrong" : undefined;
          return (
            <button
              key={side}
              type="button"
              className={styles.pairCard}
              data-result={cardResult}
              disabled={solvedSide !== null && solvedSide !== side}
              onClick={() => handlePick(side)}
            >
              <span className={styles.cardKeycap} aria-hidden="true">
                {idx + 1}
              </span>
              <span className={styles.pairWord} lang="en">
                {entry.word}
              </span>
              <span className={styles.ipaBadge}>{ipaOf(side)}</span>
              <span className={styles.pairMeaning}>{locale === "vi" ? entry.meaningVi : entry.meaningEn}</span>
              {solvedSide && (
                <span className={styles.tipLine}>{locale === "vi" ? entry.mouthTipVi : entry.mouthTipEn}</span>
              )}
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
          <strong>{tx.right(targetWord.word, ipaOf(targetSide))}</strong>
        ) : pickedWrong ? (
          <strong>{tx.wrong(item[pickedWrong].word, ipaOf(pickedWrong))}</strong>
        ) : (
          <span>{item.contrastLabel}</span>
        )}
      </div>

      {solvedSide && (
        <div className={styles.actions}>
          <button type="button" className="button" onClick={handleNext}>
            {index + 1 >= MINIMAL_PAIRS_ITEMS.length ? tx.seeResult : tx.next}
          </button>
        </div>
      )}
    </div>
  );
}

export function MinimalPairsResults({ results }: { results: PlayResult[] }) {
  const rows = MINIMAL_PAIRS_ITEMS.flatMap((item) => {
    const found = results.find(({ key }) => key === item.key);
    return found ? [{ key: item.key, label: `${item.a.word} / ${item.b.word} (${item.contrastLabel})`, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
