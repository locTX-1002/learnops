"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { drawGuideGlyph, drawStrokes, inkColorOf } from "./ink-drawing";
import type { WritingLang } from "./writing-decks";
import type { Point, Stroke } from "./writing-score";
import styles from "./writing-pad.module.css";

interface WritingBoardProps {
  glyph: string;
  lang: WritingLang;
  /** Độ đậm của chữ mẫu mờ; 0 là ẩn. */
  guideAlpha: number;
  strokes: readonly Stroke[];
  label: string;
  onStrokeStart: () => void;
  onStroke: (stroke: Stroke) => void;
}

/** Ô viết chữ có lưới và chữ mẫu mờ. Dùng chung cho phòng luyện viết và phần luyện trong bài học. */
export function WritingBoard({ glyph, lang, guideAlpha, strokes, label, onStrokeStart, onStroke }: WritingBoardProps) {
  const [themeVersion, setThemeVersion] = useState(0);
  const [canvasSize, setCanvasSize] = useState(320);
  const padFrameRef = useRef<HTMLDivElement>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<Point[] | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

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
      const list = extraStroke ? [...strokes, extraStroke] : strokes;
      drawStrokes(ctx, list, canvasSize, inkColorOf(canvas));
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
    drawGuideGlyph(ctx, glyph, lang, canvasSize, inkColorOf(canvas), guideAlpha);
  }, [canvasSize, glyph, guideAlpha, lang, themeVersion]);

  useEffect(() => {
    void themeVersion;
    paintInk(activeStrokeRef.current);
  }, [paintInk, themeVersion]);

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
    onStrokeStart();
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
      onStroke([...completed]);
    }
  }

  return (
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
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
    </div>
  );
}
