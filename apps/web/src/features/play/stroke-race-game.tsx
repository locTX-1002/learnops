"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { computeInkOverlap, rasterizeToBinaryMask } from "@/features/writing/writing-score";
import { NoVoiceNotice, useWordSpeech } from "./language-game-parts";
import { ResultList } from "./result-list";
import { buildOrderedResults, STROKE_RACE_ITEMS, STROKE_RACE_KEYS } from "./six-games-data";
import styles from "./six-games.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const PAD = 240;

function drawTargetGlyph(canvas: HTMLCanvasElement, char: string, alpha: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, PAD, PAD);
  ctx.fillStyle = `rgba(34, 42, 46, ${alpha})`;
  ctx.font = '700 176px "Noto Sans SC", "Noto Sans JP", "Microsoft YaHei", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(char, PAD / 2, PAD / 2 + 8);
}

export function StrokeRaceLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [solved, setSolved] = useState(false);
  const [results, setResults] = useState<PlayResult[] | null>(null);
  const padRef = useRef<HTMLCanvasElement>(null);
  const guideRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const item = STROKE_RACE_ITEMS[index]!;

  const { canSpeak, speak, resetFailure } = useWordSpeech(item.lang);

  useEffect(() => {
    const pad = padRef.current;
    const guide = guideRef.current;
    if (!pad || !guide) return;
    const ctx = pad.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, PAD, PAD);
    // Crisp 田 grid guide lines.
    ctx.strokeStyle = "#d9dee0";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(PAD / 2, 0);
    ctx.lineTo(PAD / 2, PAD);
    ctx.moveTo(0, PAD / 2);
    ctx.lineTo(PAD, PAD / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(180, 140, 20, 0.22)";
    ctx.font = '700 176px "Noto Sans SC", "Noto Sans JP", "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.char, PAD / 2, PAD / 2 + 8);
    drawTargetGlyph(guide, item.char, 1);
  }, [item.char]);

  const toCanvasPt = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * PAD,
      y: ((e.clientY - rect.top) / rect.height) * PAD,
    };
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (solved) return;
    drawingRef.current = true;
    lastPtRef.current = toCanvasPt(e);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !padRef.current || !lastPtRef.current) return;
    const ctx = padRef.current.getContext("2d");
    if (!ctx) return;
    const pt = toCanvasPt(e);
    ctx.strokeStyle = "#162024";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const onUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearPad = () => {
    const pad = padRef.current;
    if (!pad) return;
    const ctx = pad.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, PAD, PAD);
    ctx.fillStyle = "rgba(180, 140, 20, 0.22)";
    ctx.font = '700 176px "Noto Sans SC", "Noto Sans JP", "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.char, PAD / 2, PAD / 2 + 8);
    setFeedback(null);
  };

  const checkStrokes = () => {
    const pad = padRef.current;
    const guide = guideRef.current;
    if (!pad || !guide) return;
    const pCtx = pad.getContext("2d");
    const gCtx = guide.getContext("2d");
    if (!pCtx || !gCtx) return;

    // Extract only dark ink pixels drawn by the learner (ignore pale amber guide & grid).
    const raw = pCtx.getImageData(0, 0, PAD, PAD).data;
    const userInk = new Uint8Array(PAD * PAD);
    for (let i = 0; i < PAD * PAD; i++) {
      const r = raw[i * 4]!;
      const g = raw[i * 4 + 1]!;
      const b = raw[i * 4 + 2]!;
      const a = raw[i * 4 + 3]!;
      userInk[i] = a > 120 && r < 90 && g < 90 && b < 90 ? 1 : 0;
    }
    const targetMask = rasterizeToBinaryMask(gCtx.getImageData(0, 0, PAD, PAD).data, 40);
    const metrics = computeInkOverlap(userInk, targetMask, PAD, PAD, 6);

    if (metrics.inkPixels === 0) {
      setFeedback({
        ok: false,
        text: locale === "vi" ? "Hãy tô nét lên ô lưới trước khi kiểm tra." : "Draw strokes on the grid before checking.",
      });
      return;
    }

    if (metrics.matchScore >= 42 || metrics.coveragePct >= 48) {
      setSolved(true);
      setFeedback({
        ok: true,
        text:
          locale === "vi"
            ? `Tàu tiến thêm 1 ga! Điểm phủ nét: ${metrics.matchScore}% (${metrics.coveragePct}% khớp).`
            : `Train advances 1 station! Stroke match: ${metrics.matchScore}% (${metrics.coveragePct}% coverage).`,
      });
    } else {
      setMisses((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
      setFeedback({
        ok: false,
        text:
          locale === "vi"
            ? `Điểm ${metrics.matchScore}%. Thử tô sát hơn theo chữ mẫu mờ rồi bấm kiểm tra lại.`
            : `Score ${metrics.matchScore}%. Trace closer to the guide character and try again.`,
      });
    }
  };

  const confirmByGuide = () => {
    setSolved(true);
    setFeedback({
      ok: true,
      text: locale === "vi" ? "Đã xác nhận thứ tự nét, tàu tiến thêm 1 ga!" : "Stroke order confirmed, train advances!",
    });
  };

  const next = () => {
    if (index + 1 >= STROKE_RACE_ITEMS.length) {
      const done = buildOrderedResults(STROKE_RACE_KEYS, misses);
      setResults(done);
      onFinish({ results: done, track: null });
      return;
    }
    setIndex(index + 1);
    setSolved(false);
    setFeedback(null);
    resetFailure();
  };

  if (results) {
    return (
      <div className={styles.card}>
        <h3 className={styles.title}>{locale === "vi" ? "Tàu đã qua hết các ga!" : "The train reached every station!"}</h3>
        <StrokeRaceResults results={results} />
        {children}
      </div>
    );
  }

  const trainX = 28 + ((index + (solved ? 1 : 0)) / STROKE_RACE_ITEMS.length) * 384;

  return (
    <div className={styles.shell}>
      <div className={styles.hud}>
        <span className={styles.stepBadge}>
          {index + 1} / {STROKE_RACE_ITEMS.length}
        </span>
        <span>{item.reading} · {item.meaning[locale]}</span>
      </div>

      <svg className={styles.trackSvg} viewBox="0 0 460 58" aria-hidden="true">
        <line x1="20" y1="38" x2="440" y2="38" stroke="#6c757d" strokeWidth="4" />
        {STROKE_RACE_ITEMS.map((st, i) => (
          <circle
            key={st.key}
            cx={28 + (i / STROKE_RACE_ITEMS.length) * 384}
            cy="38"
            r="6"
            fill={i < index + (solved ? 1 : 0) ? "#179682" : "#cfd4d8"}
          />
        ))}
        <circle cx="412" cy="38" r="8" fill="#f5b800" />
        <rect x={trainX - 18} y="16" width="36" height="18" rx="5" fill="#1d2226" />
        <rect x={trainX - 14} y="20" width="10" height="7" rx="1" fill="#ffd15c" />
        <circle cx={trainX + 14} cy="25" r="3" fill="#fff0b8" />
      </svg>

      <div className={styles.card}>
        <div className={styles.strokeWrap}>
          <div className={styles.canvasBox}>
            <canvas
              ref={padRef}
              width={PAD}
              height={PAD}
              className={styles.padCanvas}
              aria-label={locale === "vi" ? `Bảng tô chữ ${item.char}` : `Stroke pad for ${item.char}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerLeave={onUp}
            />
            <canvas ref={guideRef} width={PAD} height={PAD} hidden />
          </div>

          <div className={styles.optionStack}>
            <h3 className={styles.title} lang={item.lang === "ja-JP" ? "ja" : "zh-CN"}>
              {item.char} ({item.reading})
            </h3>
            <p className={styles.prompt}>{item.strokeHint[locale]}</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => speak(item.char)}
              >
                {locale === "vi" ? "Nghe phát âm" : "Play audio"}
              </button>
              <button type="button" className={styles.secondaryBtn} onClick={clearPad}>
                {locale === "vi" ? "Xóa nét" : "Clear"}
              </button>
            </div>
            <NoVoiceNotice canSpeak={canSpeak} className={styles.notice} />
            <div className={styles.actions}>
              <button type="button" className={styles.primaryBtn} onClick={checkStrokes}>
                {locale === "vi" ? "Kiểm tra nét" : "Check strokes"}
              </button>
              <button type="button" className={styles.secondaryBtn} onClick={confirmByGuide}>
                {locale === "vi" ? "Đã nhớ thứ tự (bàn phím)" : "Skip with guide"}
              </button>
            </div>
          </div>
        </div>

        {feedback && (
          <p className={styles.notice} role="status" data-tone={feedback.ok ? "good" : "warn"}>
            {feedback.text}
          </p>
        )}

        {solved && (
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} onClick={next}>
              {index + 1 >= STROKE_RACE_ITEMS.length
                ? locale === "vi" ? "Xem kết quả" : "View results"
                : locale === "vi" ? "Ga tiếp theo" : "Next character"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function StrokeRaceResults({ results }: { results: PlayResult[] }) {
  const rows = STROKE_RACE_ITEMS.flatMap((it) => {
    const found = results.find((r) => r.key === it.key);
    return found ? [{ key: it.key, label: `${it.char} (${it.reading})`, misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
