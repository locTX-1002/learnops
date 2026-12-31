"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  buildToneSandhiTrack,
  createMissMap,
  formatTonePair,
  incrementMiss,
  sameTonePair,
  syllableContourPoints,
  TONE_SANDHI_ITEMS,
  TONE_SANDHI_KEYS,
  toOrderedResults,
  updateCombo,
  type ComboState,
  type TonePair,
} from "./language-games-data";
import { GameHud, SpeakerIcon, useWordSpeech, Waveform } from "./language-game-parts";
import styles from "./language-games.module.css";
import { ResultList } from "./result-list";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const TEXTS = {
  vi: {
    step: (i: number, n: number) => `Cụm ${i} / ${n}`,
    combo: (c: number) => `Chuỗi ${c}`,
    listen: "Nghe biến điệu",
    replay: "Nghe lại",
    prompt: "Quan sát thanh gốc nét đứt, nghe âm zh-CN rồi chọn cặp thanh thực tế được đọc.",
    hintButton: "Hiện gợi ý quy tắc",
    hintPrefix: "Gợi ý (thiết bị chưa có giọng zh-CN):",
    originalLegend: "Thanh gốc (nét đứt)",
    spokenLegend: "Thanh thực tế đọc (nét vàng)",
    wrong: (label: string) => `Chưa khớp. Cách đọc thực tế không phải ${label}. Nghe lại cao độ âm tiết đầu nhé.`,
    right: (label: string) => `Đúng rồi! Cặp thanh thực tế là ${label}.`,
    next: "Cụm tiếp theo",
    seeResult: "Xem kết quả",
    doneTitle: "Đã hoàn thành Tone Sandhi",
    bestCombo: (n: number) => `Chuỗi đúng dài nhất: ${n}`,
    perfectCount: (ok: number, total: number) => `Đúng ngay lần đầu: ${ok}/${total}`,
  },
  en: {
    step: (i: number, n: number) => `Phrase ${i} / ${n}`,
    combo: (c: number) => `Streak ${c}`,
    listen: "Play phrase",
    replay: "Replay",
    prompt: "Check the dashed base tones, listen to zh-CN, and pick the spoken tone pair.",
    hintButton: "Show rule clue",
    hintPrefix: "Clue (no zh-CN voice on this device):",
    originalLegend: "Original tones (dashed)",
    spokenLegend: "Spoken sandhi tones (gold)",
    wrong: (label: string) => `Not quite. The spoken pair isn't ${label}. Listen closely to the first syllable.`,
    right: (label: string) => `Correct! The spoken tone pair is ${label}.`,
    next: "Next phrase",
    seeResult: "View results",
    doneTitle: "Tone Sandhi complete",
    bestCombo: (n: number) => `Best streak: ${n}`,
    perfectCount: (ok: number, total: number) => `Right first time: ${ok}/${total}`,
  },
} as const;

const PITCH_LEVELS = [5, 4, 3, 2, 1] as const;

function DualPitchSvg({
  original,
  spoken,
  revealSpoken,
}: {
  original: TonePair;
  spoken: TonePair;
  revealSpoken: boolean;
}) {
  const topY = 18;
  const bottomY = 118;
  const orig1 = syllableContourPoints(original[0], 34, 178, topY, bottomY);
  const orig2 = syllableContourPoints(original[1], 212, 356, topY, bottomY);
  const spk1 = syllableContourPoints(spoken[0], 34, 178, topY, bottomY);
  const spk2 = syllableContourPoints(spoken[1], 212, 356, topY, bottomY);

  const firstPoint = (pts: string) => pts.split(" ")[0]!.split(",").map(Number);
  const lastPoint = (pts: string) => {
    const arr = pts.split(" ");
    return arr[arr.length - 1]!.split(",").map(Number);
  };
  const [s1x, s1y] = firstPoint(spk1);
  const [e1x, e1y] = lastPoint(spk1);
  const [s2x, s2y] = firstPoint(spk2);
  const [e2x, e2y] = lastPoint(spk2);

  return (
    <svg className={styles.contourSvg} viewBox="0 0 384 136" role="img" aria-label={`${formatTonePair(original)} -> ${formatTonePair(spoken)}`}>
      {PITCH_LEVELS.map((level) => {
        const y = bottomY - ((level - 1) / 4) * (bottomY - topY);
        return (
          <g key={level}>
            <line x1="24" y1={y} x2="366" y2={y} className={styles.gridLine} />
            <text x="10" y={y + 3.5} className={styles.gridLabel}>
              {level}
            </text>
          </g>
        );
      })}
      <line x1="195" y1="12" x2="195" y2="124" className={styles.syllableSplit} />

      <polyline points={orig1} className={styles.origPath} />
      <polyline points={orig2} className={styles.origPath} />

      {revealSpoken && (
        <>
          <polyline points={spk1} className={styles.spokenPath} data-animate="true" />
          <polyline points={spk2} className={styles.spokenPath} data-animate="true" />
          <circle cx={s1x} cy={s1y} r="4.2" className={styles.spokenNode} />
          <circle cx={e1x} cy={e1y} r="4.2" className={styles.spokenNode} />
          <circle cx={s2x} cy={s2y} r="4.2" className={styles.spokenNode} />
          <circle cx={e2x} cy={e2y} r="4.2" className={styles.spokenNode} />
        </>
      )}
    </svg>
  );
}

function MiniTonePreview({ pair }: { pair: TonePair }) {
  const p1 = syllableContourPoints(pair[0], 4, 30, 5, 29, 10);
  const p2 = syllableContourPoints(pair[1], 40, 66, 5, 29, 10);
  return (
    <svg className={styles.miniSvg} viewBox="0 0 70 34" aria-hidden="true">
      <line x1="35" y1="4" x2="35" y2="30" className={styles.syllableSplit} />
      <polyline points={p1} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={p2} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ToneSandhiLesson({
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
  const [misses, setMisses] = useState<Record<string, number>>(() => createMissMap(TONE_SANDHI_KEYS));
  const [combo, setCombo] = useState<ComboState>({ current: 0, best: 0 });
  const [comboPop, setComboPop] = useState(false);
  const [wrongChoice, setWrongChoice] = useState<string | null>(null);
  const [solved, setSolved] = useState(false);
  const [showClue, setShowClue] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [results, setResults] = useState<PlayResult[] | null>(null);
  const finishRef = useRef(onFinish);
  const autoPlayedRef = useRef(false);
  const { canSpeak, isSpeaking, speak } = useWordSpeech("zh-CN", 1200);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  const item = TONE_SANDHI_ITEMS[index]!;

  const playTarget = useCallback(() => {
    setHasPlayed(true);
    const ok = speak(item.hanzi, "zh-CN");
    if (!ok) setShowClue(true);
  }, [item.hanzi, speak]);

  useEffect(() => {
    if (!startsAtOnce || autoPlayedRef.current || index !== 0 || results) return;
    autoPlayedRef.current = true;
    const id = window.setTimeout(() => {
      playTarget();
    }, 80);
    return () => window.clearTimeout(id);
  }, [index, playTarget, results, startsAtOnce]);

  function handleChoose(choice: TonePair) {
    if (solved) return;
    const label = formatTonePair(choice);
    if (sameTonePair(choice, item.spokenTones)) {
      setSolved(true);
      setWrongChoice(null);
      setCombo((prev) => updateCombo(prev, true));
      setComboPop(true);
      window.setTimeout(() => setComboPop(false), 360);
    } else {
      setWrongChoice(label);
      setMisses((prev) => incrementMiss(prev, item.key));
      setCombo((prev) => updateCombo(prev, false));
    }
  }

  function handleNext() {
    if (index + 1 >= TONE_SANDHI_ITEMS.length) {
      const finalResults = toOrderedResults(TONE_SANDHI_KEYS, misses);
      setResults(finalResults);
      finishRef.current({ results: finalResults, track: buildToneSandhiTrack(TONE_SANDHI_ITEMS) });
      return;
    }
    const nextIdx = index + 1;
    setIndex(nextIdx);
    setWrongChoice(null);
    setSolved(false);
    setShowClue(false);
    setHasPlayed(false);
    const nextItem = TONE_SANDHI_ITEMS[nextIdx]!;
    window.setTimeout(() => {
      setHasPlayed(true);
      const ok = speak(nextItem.hanzi, "zh-CN");
      if (!ok) setShowClue(true);
    }, 60);
  }

  useEffect(() => {
    if (results) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      const num = Number(event.key);
      if (num >= 1 && num <= item.choices.length) handleChoose(item.choices[num - 1]!);
      else if (event.key.toLowerCase() === "r") playTarget();
      else if (event.key === "Enter" && solved) handleNext();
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
        <ToneSandhiResults results={results} />
        {children}
      </div>
    );
  }

  const clueVisible = showClue || !canSpeak;

  return (
    <div className={styles.shell}>
      <GameHud
        step={index + 1}
        total={TONE_SANDHI_ITEMS.length}
        combo={combo.current}
        comboPop={comboPop}
        stepText={tx.step(index + 1, TONE_SANDHI_ITEMS.length)}
        comboText={tx.combo(combo.current)}
      />

      <div className={styles.sandhiStage}>
        <div className={styles.sandhiHead}>
          <div className={styles.sandhiWord}>
            <span className={styles.sandhiHanzi} lang="zh">
              {item.hanzi}
            </span>
            <span className={styles.sandhiPinyin}>
              {item.originalPinyin}
              {solved && (
                <>
                  {" -> "}
                  <strong className={styles.sandhiSpoken}>{item.spokenPinyin}</strong>
                </>
              )}
            </span>
          </div>
          <span className={styles.sandhiMeaning}>{locale === "vi" ? item.meaningVi : item.meaningEn}</span>
        </div>

        <div className={styles.contourFrame}>
          <DualPitchSvg original={item.originalTones} spoken={item.spokenTones} revealSpoken={solved} />
        </div>

        <div className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={styles.swatchDash} aria-hidden="true" />
            {tx.originalLegend}: <strong>{formatTonePair(item.originalTones)}</strong>
          </span>
          <span className={styles.legendItem}>
            <span className={styles.swatchGold} aria-hidden="true" />
            {tx.spokenLegend}: <strong>{solved ? formatTonePair(item.spokenTones) : "?"}</strong>
          </span>
        </div>

        <div className={styles.audioDeck}>
          <button type="button" className={styles.listenBtn} onClick={playTarget}>
            <SpeakerIcon />
            <span>{hasPlayed ? tx.replay : tx.listen}</span>
          </button>
          <Waveform isPlaying={isSpeaking} />
          <span className={styles.contrastTag}>{formatTonePair(item.originalTones)}</span>

          <div className={styles.deckMeta}>
            <p className={styles.deckPrompt}>{tx.prompt}</p>
            {canSpeak && !clueVisible && !solved && (
              <button type="button" className="text-link" onClick={() => setShowClue(true)}>
                {tx.hintButton}
              </button>
            )}
          </div>

          {clueVisible && (
            <p className={styles.fallbackHint} role="status">
              {tx.hintPrefix} <strong>{item.ruleCode}</strong> ({locale === "vi" ? item.ruleLabelVi : item.ruleLabelEn})
            </p>
          )}
        </div>
      </div>

      <div className={styles.sandhiChoices}>
        {item.choices.map((pair) => {
          const label = formatTonePair(pair);
          const isTarget = sameTonePair(pair, item.spokenTones);
          const cardResult = solved && isTarget ? "right" : wrongChoice === label ? "wrong" : undefined;
          return (
            <button
              key={label}
              type="button"
              className={styles.toneChoice}
              data-result={cardResult}
              disabled={solved && !isTarget}
              onClick={() => handleChoose(pair)}
            >
              <MiniTonePreview pair={pair} />
              <span className={styles.toneChoiceLabel}>{label}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.feedback} data-tone={solved ? "right" : wrongChoice ? "wrong" : undefined} role="status">
        {solved ? (
          <>
            <strong>{tx.right(formatTonePair(item.spokenTones))}</strong>
            <span className={styles.rulePill}>{item.ruleCode}</span>
            <span>{locale === "vi" ? item.explanationVi : item.explanationEn}</span>
          </>
        ) : wrongChoice ? (
          <strong>{tx.wrong(wrongChoice)}</strong>
        ) : (
          <span>{locale === "vi" ? item.meaningVi : item.meaningEn}</span>
        )}
      </div>

      {solved && (
        <div className={styles.actions}>
          <button type="button" className="button" onClick={handleNext}>
            {index + 1 >= TONE_SANDHI_ITEMS.length ? tx.seeResult : tx.next}
          </button>
        </div>
      )}
    </div>
  );
}

export function ToneSandhiResults({ results }: { results: PlayResult[] }) {
  const rows = TONE_SANDHI_ITEMS.flatMap((item) => {
    const found = results.find(({ key }) => key === item.key);
    return found ? [{ key: item.key, label: `${item.hanzi} (${item.ruleCode})`, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
