"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { hasVoice, speakWord, stopSpeaking, watchVoices } from "@/features/play/word-voice";
import { PracticeHeader } from "@/features/practice/practice-header";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { scoreStrokesAgainstGlyph } from "./ink-drawing";
import { WritingBoard } from "./writing-board";
import { WRITING_DECKS, getWritingDeck, type WritingDeckId } from "./writing-decks";
import type { OverlapMetrics, Stroke } from "./writing-score";
import styles from "./writing-pad.module.css";
import { writingText } from "./writing-texts";

type PracticeMode = "trace" | "recall";

function gradeMessageKey(grade: OverlapMetrics["grade"]) {
  if (grade === "great") return "gradeGreat";
  if (grade === "good") return "gradeGood";
  if (grade === "practice") return "gradePractice";
  return "gradeEmpty";
}

export function WritingPad() {
  const { locale } = usePreferences();
  const [deckId, setDeckId] = useState<WritingDeckId>("hanzi");
  const [charIndex, setCharIndex] = useState(0);
  const [mode, setMode] = useState<PracticeMode>("trace");
  const [revealed, setRevealed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [score, setScore] = useState<OverlapMetrics | null>(null);
  const [speechNote, setSpeechNote] = useState<"unavailable" | "failed" | null>(null);

  const deck = getWritingDeck(deckId);
  const current = deck.chars[Math.min(charIndex, deck.chars.length - 1)]!;
  const currentChar = current.char;
  const currentLang = current.lang;

  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(currentLang),
    () => true,
  );

  const showGuide = mode === "trace" || revealed;

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  const resetBoard = useCallback(() => {
    setStrokes([]);
    setScore(null);
    setRevealed(false);
    setSpeechNote(null);
  }, []);

  function selectDeck(nextDeckId: WritingDeckId) {
    if (nextDeckId === deckId) return;
    stopSpeaking();
    setDeckId(nextDeckId);
    setCharIndex(0);
    resetBoard();
  }

  function selectChar(nextIndex: number) {
    const safe = ((nextIndex % deck.chars.length) + deck.chars.length) % deck.chars.length;
    stopSpeaking();
    setCharIndex(safe);
    resetBoard();
  }

  function selectMode(nextMode: PracticeMode) {
    if (nextMode === mode) return;
    setMode(nextMode);
    setRevealed(false);
    setScore(null);
  }

  function undoStroke() {
    setStrokes((prev) => prev.slice(0, -1));
    setScore(null);
  }

  function clearBoard() {
    setStrokes([]);
    setScore(null);
  }

  function handleCheckScore() {
    setScore(scoreStrokesAgainstGlyph(strokes, currentChar, currentLang));
  }

  function handleSpeak() {
    if (!canSpeak) {
      setSpeechNote("unavailable");
      return;
    }
    const ok = speakWord(current.char, current.lang, () => setSpeechNote("failed"));
    setSpeechNote(ok ? null : "unavailable");
  }

  const charHidden = mode === "recall" && !revealed;

  return (
    <article className={styles.page}>
      <PracticeHeader id="writing" />

      <div className={styles.topControls}>
        <div className={styles.pillGroup} role="group" aria-label={writingText(locale, "deckGroupLabel")}>
          {WRITING_DECKS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.pill}
              aria-pressed={deckId === item.id}
              onClick={() => selectDeck(item.id)}
            >
              {item.shortLabel[locale]}
            </button>
          ))}
        </div>

        <div className={styles.pillGroup} role="group" aria-label={writingText(locale, "modeGroupLabel")}>
          <button
            type="button"
            className={styles.pill}
            aria-pressed={mode === "trace"}
            onClick={() => selectMode("trace")}
          >
            {writingText(locale, "modeTrace")}
          </button>
          <button
            type="button"
            className={styles.pill}
            aria-pressed={mode === "recall"}
            onClick={() => selectMode("recall")}
          >
            {writingText(locale, "modeRecall")}
          </button>
        </div>
      </div>

      <section className={styles.workspace} aria-label={deck.label[locale]}>
        <div className={styles.boardCard}>
          <p className={styles.boardHint}>
            {mode === "trace" ? writingText(locale, "boardHintTrace") : writingText(locale, "boardHintRecall")}
          </p>

          <WritingBoard
            glyph={currentChar}
            lang={currentLang}
            guideAlpha={showGuide ? (mode === "recall" ? 0.36 : 0.24) : 0}
            strokes={strokes}
            label={`${writingText(locale, "boardLabel")}: ${current.reading}`}
            onStrokeStart={() => setScore(null)}
            onStroke={(stroke) => setStrokes((prev) => [...prev, stroke])}
          />

          <div className={styles.boardActions}>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={undoStroke}
              disabled={strokes.length === 0}
            >
              {writingText(locale, "undo")}
            </button>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={clearBoard}
              disabled={strokes.length === 0}
            >
              {writingText(locale, "clear")}
            </button>
            {mode === "recall" ? (
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => setRevealed((prev) => !prev)}
                aria-pressed={revealed}
              >
                {writingText(locale, revealed ? "hideGuide" : "compare")}
              </button>
            ) : (
              <button
                type="button"
                className={styles.actionBtn}
                onClick={handleSpeak}
              >
                {writingText(locale, "listen")}
              </button>
            )}
            <button type="button" className={styles.primaryBtn} onClick={handleCheckScore}>
              {writingText(locale, "scoreBtn")}
            </button>
          </div>

          {mode === "recall" && (
            <button type="button" className={styles.actionBtn} onClick={handleSpeak}>
              {writingText(locale, "listen")}
            </button>
          )}

          {speechNote && (
            <p className={styles.speechNote} role="status">
              {writingText(locale, speechNote === "unavailable" ? "listenUnavailable" : "listenFailed")}
            </p>
          )}
        </div>

        <div className={styles.infoCard}>
          <div className={styles.charHeader}>
            <div className={styles.charMeta}>
              <div className={styles.readingRow}>
                <h2 className={styles.reading} lang={charHidden ? undefined : current.lang}>
                  {charHidden ? `${current.reading}` : `${current.char} · ${current.reading}`}
                </h2>
                <span className={styles.badge}>{deck.readingLabel[locale]}</span>
              </div>
              <p className={styles.meaning}>
                {writingText(locale, "meaningLabel")}: <strong>{current.meaning[locale]}</strong>
              </p>
            </div>

            <div className={styles.navRow}>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => selectChar(charIndex - 1)}
              >
                {writingText(locale, "prevChar")}
              </button>
              <span className={styles.countChip}>
                {charIndex + 1}
                {writingText(locale, "progressSep")}
                {deck.chars.length}
              </span>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => selectChar(charIndex + 1)}
              >
                {writingText(locale, "nextChar")}
              </button>
            </div>
          </div>

          <div className={styles.statsRow}>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>{writingText(locale, "strokeCountLabel")}</span>
              <span className={styles.statValue}>
                {current.strokes} {writingText(locale, "strokeUnit")}
              </span>
            </div>
            <div className={styles.statBox}>
              <span className={styles.statLabel}>{writingText(locale, "drawnLabel")}</span>
              <span className={styles.statValue}>
                {strokes.length} {writingText(locale, "progressSep")} {current.strokes} {writingText(locale, "strokeUnit")}
              </span>
            </div>
          </div>

          <div className={styles.tipBox}>
            <p className={styles.tipLabel}>{writingText(locale, "tipLabel")}</p>
            <p className={styles.tipText}>{current.tip[locale]}</p>
          </div>

          {score && (
            <div className={styles.scoreBox} data-grade={score.grade} role="status">
              <div className={styles.scoreHeader}>
                <p className={styles.scoreTitle}>{writingText(locale, "scoreTitle")}</p>
                <span className={styles.scoreBig}>
                  {writingText(locale, "matchScoreLabel")}: {score.matchScore}/100
                </span>
              </div>

              {score.grade !== "empty" && (
                <div className={styles.meterGrid}>
                  <div className={styles.meterRow}>
                    <span className={styles.meterLabel}>{writingText(locale, "coverageLabel")}</span>
                    <span className={styles.meterPct}>{score.coveragePct}%</span>
                    <progress
                      className={styles.meter}
                      data-kind="good"
                      max={100}
                      value={score.coveragePct}
                      aria-label={writingText(locale, "coverageLabel")}
                    />
                  </div>
                  <div className={styles.meterRow}>
                    <span className={styles.meterLabel}>{writingText(locale, "outsideLabel")}</span>
                    <span className={styles.meterPct}>{score.outsidePct}%</span>
                    <progress
                      className={styles.meter}
                      data-kind="warn"
                      max={100}
                      value={score.outsidePct}
                      aria-label={writingText(locale, "outsideLabel")}
                    />
                  </div>
                </div>
              )}

              <p className={styles.gradeNote}>{writingText(locale, gradeMessageKey(score.grade))}</p>
            </div>
          )}

          <p className={styles.honestNote}>{writingText(locale, "honestNote")}</p>
        </div>
      </section>

      <section className={styles.charStripCard} aria-label={writingText(locale, "charsNavLabel")}>
        <p className={styles.charStripTitle}>{deck.label[locale]}</p>
        <div className={styles.charGrid}>
          {deck.chars.map((item, idx) => {
            const active = idx === charIndex;
            const masked = mode === "recall" && !(active && revealed);
            return (
              <button
                key={item.id}
                type="button"
                className={styles.charBtn}
                aria-pressed={active}
                onClick={() => selectChar(idx)}
              >
                {masked ? (
                  <>
                    <span className={styles.charGlyph} aria-hidden="true">?</span>
                    <span className="visually-hidden">{writingText(locale, "charMasked")} </span>
                  </>
                ) : (
                  <span className={styles.charGlyph} lang={item.lang}>
                    {item.char}
                  </span>
                )}
                {" "}
                <span className={styles.charReading}>{item.reading}</span>
              </button>
            );
          })}
        </div>
      </section>
    </article>
  );
}
