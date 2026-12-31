"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { hasVoice, speakWord, stopSpeaking, watchVoices } from "@/features/play/word-voice";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  WRITING_DECKS,
  getWritingDeck,
  type WritingChar,
  type WritingDeckId,
  type WritingLang,
} from "./writing-decks";
import {
  DEFAULT_TOLERANCE_RADIUS,
  computeInkOverlap,
  rasterizeToBinaryMask,
  type OverlapMetrics,
  type Point,
  type Stroke,
} from "./writing-score";
import styles from "./writing-pad.module.css";
import { writingText } from "./writing-texts";

type PracticeMode = "trace" | "recall";

const SCORE_SIZE = 160;
const STROKE_WIDTH_RATIO = 0.052;
const GLYPH_SIZE_RATIO = 0.74;

const FONT_STACK_BY_LANG: Record<WritingLang, string> = {
  "zh-CN":
    '"Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", "Source Han Sans SC", "WenQuanYi Zen Hei", sans-serif',
  "ja-JP": '"Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", "Meiryo", "Source Han Sans", sans-serif',
};

function drawGuideGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: string,
  lang: WritingLang,
  size: number,
  color: string,
  alpha: number,
) {
  ctx.clearRect(0, 0, size, size);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `500 ${Math.round(size * GLYPH_SIZE_RATIO)}px ${FONT_STACK_BY_LANG[lang]}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(glyph, size / 2, size / 2 + size * 0.025);
  ctx.restore();
}

function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  size: number,
  color: string,
) {
  ctx.clearRect(0, 0, size, size);
  if (strokes.length === 0) return;
  const lineWidth = Math.max(2, size * STROKE_WIDTH_RATIO);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const first = stroke[0]!;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(first.x * size, first.y * size, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(first.x * size, first.y * size);
    for (let i = 1; i < stroke.length - 1; i++) {
      const curr = stroke[i]!;
      const next = stroke[i + 1]!;
      const midX = ((curr.x + next.x) / 2) * size;
      const midY = ((curr.y + next.y) / 2) * size;
      ctx.quadraticCurveTo(curr.x * size, curr.y * size, midX, midY);
    }
    const last = stroke[stroke.length - 1]!;
    ctx.lineTo(last.x * size, last.y * size);
    ctx.stroke();
  }
  ctx.restore();
}

function scoreStrokesAgainstGlyph(strokes: readonly Stroke[], item: WritingChar): OverlapMetrics {
  const userCanvas = document.createElement("canvas");
  userCanvas.width = SCORE_SIZE;
  userCanvas.height = SCORE_SIZE;
  const userCtx = userCanvas.getContext("2d");

  const targetCanvas = document.createElement("canvas");
  targetCanvas.width = SCORE_SIZE;
  targetCanvas.height = SCORE_SIZE;
  const targetCtx = targetCanvas.getContext("2d");

  if (!userCtx || !targetCtx) {
    return {
      coveragePct: 0,
      outsidePct: 0,
      matchScore: 0,
      inkPixels: 0,
      targetPixels: 0,
      hitTargetPixels: 0,
      outsideInkPixels: 0,
      grade: "empty",
    };
  }

  drawStrokes(userCtx, strokes, SCORE_SIZE, "#000000");
  drawGuideGlyph(targetCtx, item.char, item.lang, SCORE_SIZE, "#000000", 1);

  const userMask = rasterizeToBinaryMask(userCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);
  const targetMask = rasterizeToBinaryMask(targetCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);

  return computeInkOverlap(userMask, targetMask, SCORE_SIZE, SCORE_SIZE, DEFAULT_TOLERANCE_RADIUS);
}

function readCanvasColors(el: HTMLElement | null): { ink: string; guide: string } {
  if (!el) return { ink: "#1b1d1c", guide: "#50565a" };
  const computed = getComputedStyle(el);
  const ink = computed.getPropertyValue("--ink").trim() || "#1b1d1c";
  const guide = computed.getPropertyValue("--ink-soft").trim() || "#50565a";
  return { ink, guide };
}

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
  const [themeVersion, setThemeVersion] = useState(0);
  const [canvasSize, setCanvasSize] = useState(320);

  const deck = getWritingDeck(deckId);
  const current = deck.chars[Math.min(charIndex, deck.chars.length - 1)]!;
  const currentChar = current.char;
  const currentLang = current.lang;

  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(currentLang),
    () => true,
  );

  const padFrameRef = useRef<HTMLDivElement>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<Point[] | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const showGuide = mode === "trace" || revealed;

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  // Track board size so both canvases stay crisp across 360px phones and desktop screens.
  useEffect(() => {
    const frame = padFrameRef.current;
    if (!frame) return;
    const updateSize = () => {
      const next = Math.max(200, Math.round(frame.clientWidth));
      setCanvasSize(next);
    };
    updateSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // Repaint canvas colors immediately when user toggles light/dark theme or OS preference changes.
  useEffect(() => {
    const bump = () => setThemeVersion((v) => v + 1);
    const observer = new MutationObserver(bump);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", bump);
    return () => {
      observer.disconnect();
      mq?.removeEventListener?.("change", bump);
    };
  }, []);

  const paintInk = useCallback(
    (extraStroke?: readonly Point[] | null) => {
      const canvas = inkCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvasSize * dpr);
      canvas.height = Math.round(canvasSize * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { ink } = readCanvasColors(padFrameRef.current);
      const list = extraStroke ? [...strokes, extraStroke] : strokes;
      drawStrokes(ctx, list, canvasSize, ink);
    },
    [canvasSize, strokes],
  );

  useEffect(() => {
    void themeVersion;
    const canvas = guideCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvasSize * dpr);
    canvas.height = Math.round(canvasSize * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { guide } = readCanvasColors(padFrameRef.current);
    const alpha = showGuide ? (mode === "recall" ? 0.36 : 0.24) : 0;
    drawGuideGlyph(ctx, currentChar, currentLang, canvasSize, guide, alpha);
  }, [canvasSize, currentChar, currentLang, mode, showGuide, themeVersion]);

  useEffect(() => {
    void themeVersion;
    paintInk(activeStrokeRef.current);
  }, [paintInk, themeVersion]);

  const resetBoard = useCallback(() => {
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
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
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    setStrokes([]);
    setScore(null);
  }

  function handleCheckScore() {
    setScore(scoreStrokesAgainstGlyph(strokes, current));
  }

  function handleSpeak() {
    if (!canSpeak) {
      setSpeechNote("unavailable");
      return;
    }
    const ok = speakWord(current.char, current.lang, () => setSpeechNote("failed"));
    setSpeechNote(ok ? null : "unavailable");
  }

  function toNormalizedPoint(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
    const y = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0;
    return {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
    };
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerIdRef.current = event.pointerId;
    const point = toNormalizedPoint(event);
    activeStrokeRef.current = [point];
    setScore(null);
    paintInk(activeStrokeRef.current);
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (activePointerIdRef.current !== event.pointerId || !activeStrokeRef.current) return;
    event.preventDefault();
    const nextPoint = toNormalizedPoint(event);
    const prev = activeStrokeRef.current[activeStrokeRef.current.length - 1]!;
    const distSq = (nextPoint.x - prev.x) ** 2 + (nextPoint.y - prev.y) ** 2;
    if (distSq < 0.00001) return;
    activeStrokeRef.current.push(nextPoint);
    paintInk(activeStrokeRef.current);
  }

  function finishStroke(event: PointerEvent<HTMLCanvasElement>) {
    if (activePointerIdRef.current !== event.pointerId) return;
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    if (completed && completed.length > 0) {
      const frozen = [...completed];
      setStrokes((prev) => [...prev, frozen]);
    }
  }

  const charHidden = mode === "recall" && !revealed;

  return (
    <article className={styles.page}>
      <title>{writingText(locale, "pageTitle")}</title>
      <Link className={styles.back} href="/dashboard">
        {writingText(locale, "backDashboard")}
      </Link>

      <header className={styles.header}>
        <h1 className={styles.heading}>{writingText(locale, "heading")}</h1>
        <p className={styles.subtitle}>{writingText(locale, "subtitle")}</p>
      </header>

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

          <div ref={padFrameRef} className={styles.padFrame}>
            <svg className={styles.gridSvg} viewBox="0 0 100 100" aria-hidden="true">
              <rect className={styles.gridBorder} x="1" y="1" width="98" height="98" rx="2" />
              <line className={styles.gridCross} x1="50" y1="0" x2="50" y2="100" />
              <line className={styles.gridCross} x1="0" y1="50" x2="100" y2="50" />
              <line className={styles.gridDiag} x1="0" y1="0" x2="100" y2="100" />
              <line className={styles.gridDiag} x1="100" y1="0" x2="0" y2="100" />
            </svg>
            <canvas ref={guideCanvasRef} className={styles.guideCanvas} aria-hidden="true" />
            <canvas
              ref={inkCanvasRef}
              className={styles.inkCanvas}
              role="img"
              aria-label={`${writingText(locale, "boardLabel")}: ${current.reading}`}
              tabIndex={0}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
            />
          </div>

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
