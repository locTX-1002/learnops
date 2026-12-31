"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { hasVoice, speakUtterance, stopSpeaking, watchVoices } from "@/features/play/word-voice";
import { convertPinyinNumbers, diffDictationWords, romajiToKana, stripToneMarks } from "@/features/typing/typing-data";
import {
  DEFAULT_TOLERANCE_RADIUS,
  computeInkOverlap,
  rasterizeToBinaryMask,
  type OverlapMetrics,
  type Point,
  type Stroke,
} from "@/features/writing/writing-score";
import type { LessonDomain, QuickCheckItem, VocabRow } from "./lesson-vocab";
import styles from "./lesson-practice-hub.module.css";

type StudioTab = "write" | "type" | "speak";

const SCORE_SIZE = 140;
const GLYPH_RATIO = 0.72;
const FONT_BY_LANG: Record<"zh-CN" | "ja-JP", string> = {
  "zh-CN": '"Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  "ja-JP": '"Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", sans-serif',
};

function drawGlyph(ctx: CanvasRenderingContext2D, ch: string, lang: "zh-CN" | "ja-JP", size: number, color: string, alpha: number) {
  ctx.clearRect(0, 0, size, size);
  // Subtle 田字格 (tianzige) crosshair & diagonal grid so learners keep strokes balanced
  ctx.save();
  ctx.strokeStyle = "#e2e6e1";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();
  ctx.strokeStyle = "#eef1ed";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(size, size);
  ctx.moveTo(size, 0);
  ctx.lineTo(0, size);
  ctx.stroke();
  ctx.restore();
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `500 ${Math.round(size * GLYPH_RATIO)}px ${FONT_BY_LANG[lang]}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ch, size / 2, size / 2 + size * 0.025);
  ctx.restore();
}

function drawUserStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], size: number, color: string) {
  ctx.clearRect(0, 0, size, size);
  if (!strokes.length) return;
  const lw = Math.max(2, size * 0.056);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (!stroke.length) continue;
    const p0 = stroke[0]!;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(p0.x * size, p0.y * size, lw / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(p0.x * size, p0.y * size);
    for (let i = 1; i < stroke.length; i++) {
      ctx.lineTo(stroke[i]!.x * size, stroke[i]!.y * size);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function scoreCanvasStrokes(strokes: readonly Stroke[], ch: string, lang: "zh-CN" | "ja-JP"): OverlapMetrics {
  const u = document.createElement("canvas");
  const t = document.createElement("canvas");
  u.width = u.height = SCORE_SIZE;
  t.width = t.height = SCORE_SIZE;
  const uCtx = u.getContext("2d");
  const tCtx = t.getContext("2d");
  if (!uCtx || !tCtx) {
    return { coveragePct: 0, outsidePct: 0, matchScore: 0, inkPixels: 0, targetPixels: 0, hitTargetPixels: 0, outsideInkPixels: 0, grade: "empty" };
  }
  drawUserStrokes(uCtx, strokes, SCORE_SIZE, "#000000");
  drawGlyph(tCtx, ch, lang, SCORE_SIZE, "#000000", 1);
  const uMask = rasterizeToBinaryMask(uCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);
  const tMask = rasterizeToBinaryMask(tCtx.getImageData(0, 0, SCORE_SIZE, SCORE_SIZE).data);
  return computeInkOverlap(uMask, tMask, SCORE_SIZE, SCORE_SIZE, DEFAULT_TOLERANCE_RADIUS);
}

/** Interactive Audio + Write Vocab Deck shown inside Step 1 when a lesson contains vocabulary/sound tables. */
export function LessonVocabDeck({
  locale,
  rows,
  onInteract,
  onPracticeChar,
}: {
  locale: "vi" | "en";
  rows: readonly VocabRow[];
  onInteract: () => void;
  onPracticeChar?: (ch: string) => void;
}) {
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [speechNotice, setSpeechNotice] = useState(false);
  const sampleLang = rows.find((r) => r.lang)?.lang ?? "zh-CN";
  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(sampleLang),
    () => true,
  );

  useEffect(() => () => stopSpeaking(), []);

  if (rows.length === 0) return null;

  const speak = (row: VocabRow, idx: number, rate: 0.75 | 1) => {
    if (!row.lang) return;
    onInteract();
    setSpeechNotice(false);
    setSpeakingIdx(idx);
    const ok = speakUtterance(row.speakText, row.lang, {
      rate,
      onEnd: () => setSpeakingIdx(null),
      onFail: () => {
        setSpeakingIdx(null);
        setSpeechNotice(true);
      },
    });
    if (!ok) {
      setSpeakingIdx(null);
      setSpeechNotice(true);
    }
  };

  return (
    <section className={styles.vocabSection} aria-labelledby="lesson-vocab-title">
      <div className={styles.sectionHead}>
        <h3 id="lesson-vocab-title" className={styles.subHeading}>
          {locale === "vi" ? "Bảng nghe & luyện nhanh" : "Interactive audio & vocab deck"}
        </h3>
        <span className={styles.badge}>
          {locale === "vi" ? `${rows.length} mục` : `${rows.length} items`}
        </span>
      </div>
      {(!canSpeak || speechNotice) && (
        <p className={styles.voiceHint} role="status">
          {locale === "vi"
            ? "Trình duyệt/máy hiện chưa cài giọng đọc bản ngữ tương ứng. Bạn vẫn có thể xem phiên âm và tập viết trực tiếp."
            : "No matching native TTS voice is installed on this device. You can still study readings and practice writing directly."}
        </p>
      )}
      <div className={styles.vocabGrid}>
        {rows.map((row, idx) => (
          <div key={`${row.term}-${idx}`} className={styles.vocabCard} data-speaking={speakingIdx === idx || undefined}>
            <div className={styles.vocabMain}>
              <strong className={styles.vocabTerm}>{row.term}</strong>
              {row.reading && <span className={styles.vocabReading}>{row.reading}</span>}
              {row.meaning && <span className={styles.vocabMeaning}>{row.meaning}</span>}
            </div>
            <div className={styles.vocabActions}>
              {row.lang && (
                <>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => speak(row, idx, 1)}
                    aria-label={`${locale === "vi" ? "Nghe" : "Listen"} ${row.term}`}
                  >
                    {locale === "vi" ? "Nghe" : "Play"}
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    onClick={() => speak(row, idx, 0.75)}
                    aria-label={`${locale === "vi" ? "Nghe chậm" : "Slow"} ${row.term}`}
                  >
                    0.75x
                  </button>
                </>
              )}
              {row.cjkChars.length > 0 && onPracticeChar && (
                <button
                  type="button"
                  className={styles.miniBtnPrimary}
                  onClick={() => {
                    onInteract();
                    onPracticeChar(row.cjkChars[0]!);
                  }}
                >
                  {locale === "vi" ? `Viết ${row.cjkChars[0]}` : `Write ${row.cjkChars[0]}`}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Embedded Practice Studio for Step 2: Writing Pad, Pinyin/Kana/Dictation Typing, and Local RAM Shadowing. */
export function LessonPracticeStudio({
  locale,
  domain,
  chars,
  vocabRows,
  selectedChar,
  onSelectChar,
  requestedTab,
  onSelectTab,
  onInteract,
  onComplete,
}: {
  locale: "vi" | "en";
  domain: LessonDomain;
  chars: readonly string[];
  vocabRows: readonly VocabRow[];
  selectedChar: string | null;
  onSelectChar: (ch: string) => void;
  requestedTab: StudioTab | null;
  onSelectTab?: (tab: StudioTab) => void;
  onInteract: () => void;
  onComplete: () => void;
}) {
  const availableTabs: readonly StudioTab[] = useMemo(() => {
    if (domain === "chinese" || domain === "japanese") return ["write", "type", "speak"];
    if (domain === "english") return ["type", "speak"];
    return [];
  }, [domain]);

  const [localTab, setLocalTab] = useState<StudioTab>(availableTabs[0] ?? "type");
  const tab: StudioTab =
    requestedTab && availableTabs.includes(requestedTab)
      ? requestedTab
      : availableTabs.includes(localTab)
        ? localTab
        : (availableTabs[0] ?? "type");

  // Writing state
  const fallbackChars = domain === "japanese" ? ["あ", "い", "う", "え", "お", "か"] : ["一", "去", "女", "四", "十", "七"];
  const charList = chars.length > 0 ? chars : fallbackChars;
  const activeChar = selectedChar && charList.includes(selectedChar) ? selectedChar : (selectedChar ?? charList[0]!);
  const lang: "zh-CN" | "ja-JP" = domain === "japanese" ? "ja-JP" : "zh-CN";
  const [padState, setPadState] = useState<{ char: string; strokes: Stroke[]; score: OverlapMetrics | null }>({
    char: activeChar,
    strokes: [],
    score: null,
  });
  const strokes = useMemo(() => (padState.char === activeChar ? padState.strokes : []), [padState, activeChar]);
  const score = padState.char === activeChar ? padState.score : null;
  const [drawing, setDrawing] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const guideRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<Point[]>([]);

  // Typing state
  const [typeIdx, setTypeIdx] = useState(0);
  const [typeVal, setTypeVal] = useState("");
  const [typeResult, setTypeResult] = useState<"idle" | "ok" | "retry">("idle");
  const drillPool = useMemo(() => {
    if (vocabRows.length > 0) return vocabRows;
    if (domain === "chinese") {
      return [
        { term: "去", reading: "qù", meaning: "đi", lang: "zh-CN" as const, cjkChars: ["去"], speakText: "去" },
        { term: "女", reading: "nǚ", meaning: "nữ", lang: "zh-CN" as const, cjkChars: ["女"], speakText: "女" },
        { term: "四", reading: "sì", meaning: "số bốn", lang: "zh-CN" as const, cjkChars: ["四"], speakText: "四" },
        { term: "十", reading: "shí", meaning: "số mười", lang: "zh-CN" as const, cjkChars: ["十"], speakText: "十" },
      ];
    }
    if (domain === "japanese") {
      return [
        { term: "ありがとう", reading: "arigatou", meaning: "cảm ơn", lang: "ja-JP" as const, cjkChars: ["あ"], speakText: "ありがとう" },
        { term: "こんにちは", reading: "konnichiwa", meaning: "xin chào", lang: "ja-JP" as const, cjkChars: ["こ"], speakText: "こんにちは" },
      ];
    }
    return [
      { term: "I checked the server logs yesterday", reading: "", meaning: "Practice dictation sentence", lang: "en-US" as const, cjkChars: [], speakText: "I checked the server logs yesterday" },
    ];
  }, [domain, vocabRows]);
  const currentDrill = drillPool[typeIdx % drillPool.length]!;
  const liveTypingPreview =
    domain === "chinese"
      ? convertPinyinNumbers(typeVal)
      : domain === "japanese"
        ? romajiToKana(typeVal, "hiragana")
        : "";
  const dictationDiff = useMemo(
    () => (domain === "english" ? diffDictationWords(currentDrill.speakText, typeVal) : null),
    [currentDrill.speakText, domain, typeVal],
  );

  // Speaking (RAM-only local recorder) state
  const [speakIdx, setSpeakIdx] = useState(0);
  const speakItem = drillPool[speakIdx % drillPool.length]!;
  const [isRec, setIsRec] = useState(false);
  const [recUrl, setRecUrl] = useState<string | null>(null);
  const [recErr, setRecErr] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Repaint writing canvases
  useEffect(() => {
    if (tab !== "write") return;
    const g = guideRef.current;
    const ink = inkRef.current;
    if (g) {
      const ctx = g.getContext("2d");
      if (ctx) drawGlyph(ctx, activeChar, lang, g.width, "#6b7280", showGuide ? 0.28 : 0);
    }
    if (ink) {
      const ctx = ink.getContext("2d");
      if (ctx) drawUserStrokes(ctx, strokes, ink.width, "#1b1d1c");
    }
  }, [activeChar, lang, showGuide, strokes, tab]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (recUrl) URL.revokeObjectURL(recUrl);
    };
  }, [recUrl]);

  const clearPad = useCallback(() => {
    setPadState({ char: activeChar, strokes: [], score: null });
  }, [activeChar]);

  const updateStrokes = useCallback(
    (updater: (prev: Stroke[]) => Stroke[]) => {
      setPadState((prev) => ({
        char: activeChar,
        strokes: updater(prev.char === activeChar ? prev.strokes : []),
        score: prev.char === activeChar ? prev.score : null,
      }));
    },
    [activeChar],
  );

  const setScore = useCallback(
    (nextScore: OverlapMetrics | null) => {
      setPadState((prev) => ({
        char: activeChar,
        strokes: prev.char === activeChar ? prev.strokes : [],
        score: nextScore,
      }));
    },
    [activeChar],
  );

  const getNormPoint = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleCheckTyping = () => {
    onInteract();
    if (domain === "chinese") {
      const converted = convertPinyinNumbers(typeVal).toLowerCase().replace(/\s+/g, "");
      const target = (currentDrill.reading || currentDrill.term).toLowerCase().replace(/\s+/g, "");
      const ok = converted === target || stripToneMarks(typeVal) === stripToneMarks(target);
      setTypeResult(ok ? "ok" : "retry");
      if (ok) onComplete();
    } else if (domain === "japanese") {
      const out = romajiToKana(typeVal, "hiragana");
      const ok = out === currentDrill.term || typeVal.trim().toLowerCase() === currentDrill.reading.toLowerCase();
      setTypeResult(ok ? "ok" : "retry");
      if (ok) onComplete();
    } else if (dictationDiff) {
      const ok = dictationDiff.accuracyPercent >= 80;
      setTypeResult(ok ? "ok" : "retry");
      if (ok) onComplete();
    }
  };

  const toggleRecording = async () => {
    onInteract();
    setRecErr(null);
    if (isRec && recorderRef.current) {
      recorderRef.current.stop();
      setIsRec(false);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setRecErr(locale === "vi" ? "Trình duyệt chưa hỗ trợ ghi âm cục bộ." : "Local recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        setRecUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        onComplete();
      };
      recorderRef.current = rec;
      rec.start();
      setIsRec(true);
    } catch {
      setRecErr(locale === "vi" ? "Không truy cập được micro. Bạn kiểm tra quyền nhé." : "Microphone permission denied.");
    }
  };

  if (availableTabs.length === 0) return null;

  return (
    <section id="step-practice" className={styles.studio} aria-labelledby="lesson-practice-title">
      <div className={styles.sectionHead}>
        <div>
          <span className={styles.eyebrow}>{locale === "vi" ? "CHẶNG 2 · THỰC HÀNH TẠI CHỖ" : "STEP 2 · INLINE PRACTICE"}</span>
          <h2 id="lesson-practice-title" className={styles.heading}>
            {locale === "vi" ? "Thực hành ngay trong bài" : "Practice right inside this lesson"}
          </h2>
        </div>
        <Link
          className={styles.labLink}
          href={tab === "write" ? "/practice/writing" : tab === "type" ? "/practice/typing" : "/practice/speaking"}
        >
          {locale === "vi" ? "Mở phòng luyện đầy đủ" : "Open full studio"}
        </Link>
      </div>

      <div className={styles.tabs} role="tablist" aria-label={locale === "vi" ? "Chế độ thực hành" : "Practice modes"}>
        {availableTabs.map((tId) => (
          <button
            key={tId}
            type="button"
            role="tab"
            className={styles.tabBtn}
            aria-selected={tab === tId}
            onClick={() => {
              onInteract();
              setLocalTab(tId);
              onSelectTab?.(tId);
            }}
          >
            {tId === "write"
              ? locale === "vi" ? "Tập viết nét" : "Stroke pad"
              : tId === "type"
                ? domain === "chinese"
                  ? locale === "vi" ? "Tập gõ Pinyin" : "Pinyin typing"
                  : domain === "japanese"
                    ? locale === "vi" ? "Tập gõ Kana" : "Kana typing"
                    : locale === "vi" ? "Nghe chép chính tả" : "Dictation"
                : locale === "vi" ? "Nghe & Đọc theo" : "Shadowing"}
          </button>
        ))}
      </div>

      {tab === "write" && (
        <div className={styles.panel}>
          <div className={styles.charStrip} role="group" aria-label={locale === "vi" ? "Chọn chữ tập viết" : "Choose character"}>
            {charList.map((ch) => (
              <button
                key={ch}
                type="button"
                className={styles.charChip}
                aria-pressed={activeChar === ch}
                onClick={() => {
                  onInteract();
                  onSelectChar(ch);
                }}
              >
                {ch}
              </button>
            ))}
          </div>
          <div className={styles.writeGrid}>
            <div className={styles.padStack}>
              <canvas ref={guideRef} width={220} height={220} className={styles.guideCanvas} aria-hidden="true" />
              <canvas
                ref={inkRef}
                width={220}
                height={220}
                className={styles.inkCanvas}
                aria-label={locale === "vi" ? `Bảng tập viết chữ ${activeChar}` : `Writing pad for ${activeChar}`}
                onPointerDown={(e) => {
                  onInteract();
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  activeStrokeRef.current = [getNormPoint(e)];
                  setDrawing(true);
                  updateStrokes((prev) => [...prev, activeStrokeRef.current]);
                }}
                onPointerMove={(e) => {
                  if (!drawing) return;
                  const pt = getNormPoint(e);
                  activeStrokeRef.current = [...activeStrokeRef.current, pt];
                  updateStrokes((prev) => [...prev.slice(0, -1), activeStrokeRef.current]);
                }}
                onPointerUp={() => setDrawing(false)}
                onPointerCancel={() => setDrawing(false)}
              />
            </div>
            <div className={styles.writeSide}>
              <strong className={styles.bigChar}>{activeChar}</strong>
              <p className={styles.hint}>
                {locale === "vi"
                  ? "Tô theo nét mờ trên ô vuông rồi bấm Chấm nét để xem độ khớp."
                  : "Trace the faint glyph inside the grid, then click Check strokes."}
              </p>
              <div className={styles.btnRow}>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    onInteract();
                    const res = scoreCanvasStrokes(strokes, activeChar, lang);
                    setScore(res);
                    if (res.grade === "great" || res.grade === "good") onComplete();
                  }}
                >
                  {locale === "vi" ? "Chấm nét" : "Check strokes"}
                </button>
                <button type="button" className={styles.ghostBtn} onClick={() => updateStrokes((s) => s.slice(0, -1))}>
                  {locale === "vi" ? "Hoàn tác" : "Undo"}
                </button>
                <button type="button" className={styles.ghostBtn} onClick={clearPad}>
                  {locale === "vi" ? "Xóa" : "Clear"}
                </button>
                <button type="button" className={styles.ghostBtn} onClick={() => setShowGuide((g) => !g)}>
                  {locale === "vi" ? (showGuide ? "Ẩn nét mẫu" : "Hiện nét mẫu") : showGuide ? "Hide guide" : "Show guide"}
                </button>
              </div>
              {score && (
                <p className={styles.scoreBox} data-grade={score.grade} role="status">
                  {score.grade === "empty"
                    ? locale === "vi" ? "Bạn hãy viết ít nhất 1 nét lên ô trước khi chấm." : "Draw at least one stroke first."
                    : locale === "vi"
                      ? `Độ phủ nét mẫu: ${score.coveragePct}% · Điểm khớp: ${score.matchScore}/100`
                      : `Coverage: ${score.coveragePct}% · Match score: ${score.matchScore}/100`}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "type" && (
        <div className={styles.panel}>
          <div className={styles.drillCard}>
            <div className={styles.drillHead}>
              <strong className={styles.drillTerm}>{currentDrill.term}</strong>
              {currentDrill.meaning && <span className={styles.drillMeaning}>{currentDrill.meaning}</span>}
            </div>
            <p className={styles.hint}>
              {domain === "chinese"
                ? locale === "vi"
                  ? "Gõ pinyin kèm số thanh (ví dụ: qu4 -> qù, nv3 -> nǚ). Không cần cài bộ gõ tiếng Trung!"
                  : "Type numbered pinyin (e.g. qu4 -> qù, nv3 -> nǚ). Zero IME setup needed!"
                : domain === "japanese"
                  ? locale === "vi"
                    ? "Gõ romaji để tự chuyển sang Hiragana (ví dụ: arigatou -> ありがとう)."
                    : "Type romaji to auto-convert into Hiragana (e.g. arigatou -> ありがとう)."
                  : locale === "vi"
                    ? "Nghe câu mẫu rồi gõ lại chính xác từng từ."
                    : "Listen to the phrase and type it back."}
            </p>
            <div className={styles.inputRow}>
              <input
                type="text"
                className={styles.typeInput}
                aria-label={locale === "vi" ? "Nhập câu trả lời luyện gõ" : "Typing practice answer"}
                value={typeVal}
                placeholder={
                  domain === "chinese"
                    ? "Ví dụ: qu4"
                    : domain === "japanese"
                      ? "Ví dụ: arigatou"
                      : "Type what you hear..."
                }
                onChange={(e) => {
                  onInteract();
                  setTypeVal(e.target.value);
                  setTypeResult("idle");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCheckTyping();
                }}
              />
              <button type="button" className="button" onClick={handleCheckTyping}>
                {locale === "vi" ? "Kiểm tra" : "Check"}
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => {
                  setTypeIdx((i) => i + 1);
                  setTypeVal("");
                  setTypeResult("idle");
                }}
              >
                {locale === "vi" ? "Từ khác" : "Next word"}
              </button>
            </div>
            {liveTypingPreview && (
              <p className={styles.previewLine}>
                {locale === "vi" ? "Xem trước:" : "Preview:"} <strong>{liveTypingPreview}</strong>
              </p>
            )}
            {typeResult === "ok" && (
              <p className={styles.scoreBox} data-grade="great" role="status">
                {locale === "vi"
                  ? `Chính xác! Đáp án: ${currentDrill.reading || currentDrill.term}`
                  : `Correct! Answer: ${currentDrill.reading || currentDrill.term}`}
              </p>
            )}
            {typeResult === "retry" && (
              <p className={styles.scoreBox} data-grade="practice" role="status">
                {locale === "vi"
                  ? `Gần đúng rồi, thử lại nhé! Gợi ý: ${currentDrill.reading || currentDrill.term}`
                  : `Close, try again! Hint: ${currentDrill.reading || currentDrill.term}`}
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "speak" && (
        <div className={styles.panel}>
          <div className={styles.drillCard}>
            <div className={styles.drillHead}>
              <strong className={styles.drillTerm}>{speakItem.term}</strong>
              {speakItem.reading && <span className={styles.vocabReading}>{speakItem.reading}</span>}
              {speakItem.meaning && <span className={styles.drillMeaning}>{speakItem.meaning}</span>}
            </div>
            <p className={styles.hint}>
              {locale === "vi"
                ? "Bản ghi âm chỉ lưu tạm trong RAM trình duyệt để bạn tự nghe lại, không bao giờ tải lên máy chủ."
                : "Recordings stay strictly inside browser RAM for private playback and are never uploaded."}
            </p>
            <div className={styles.btnRow}>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => {
                  onInteract();
                  if (speakItem.lang) speakUtterance(speakItem.speakText, speakItem.lang, { rate: 1, onFail: () => {} });
                }}
              >
                {locale === "vi" ? "Nghe mẫu (1.0x)" : "Listen (1.0x)"}
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => {
                  onInteract();
                  if (speakItem.lang) speakUtterance(speakItem.speakText, speakItem.lang, { rate: 0.75, onFail: () => {} });
                }}
              >
                {locale === "vi" ? "Nghe chậm (0.75x)" : "Listen slow (0.75x)"}
              </button>
              <button type="button" className="button" onClick={() => void toggleRecording()}>
                {isRec
                  ? locale === "vi" ? "Dừng ghi âm" : "Stop recording"
                  : locale === "vi" ? "Ghi âm đọc theo" : "Record shadowing"}
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => setSpeakIdx((i) => i + 1)}
              >
                {locale === "vi" ? "Câu khác" : "Next item"}
              </button>
            </div>
            {recErr && <p className={styles.scoreBox} data-grade="practice" role="status">{recErr}</p>}
            {recUrl && (
              <audio className={styles.audioPlayer} controls src={recUrl}>
                {locale === "vi" ? "Nghe lại bản ghi âm" : "Play recording"}
              </audio>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** Step 3 Interactive Quick Check Quiz turning static `# Thử nhanh` questions into self-graded active recall. */
export function LessonQuickCheck({
  locale,
  items,
  isDone,
  onInteract,
  onAllMastered,
}: {
  locale: "vi" | "en";
  items: readonly QuickCheckItem[];
  isDone: boolean;
  onInteract: () => void;
  onAllMastered: () => void;
}) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [marks, setMarks] = useState<Record<number, "got" | "review">>({});

  if (items.length === 0) return null;

  const gotCount = items.filter((it) => marks[it.number] === "got").length;
  const allDone = gotCount === items.length;

  return (
    <section id="step-check" className={styles.quizSection} aria-labelledby="lesson-quiz-title">
      <div className={styles.sectionHead}>
        <div>
          <span className={styles.eyebrow}>{locale === "vi" ? "CHẶNG 3 · KIỂM TRA CHỐT BÀI" : "STEP 3 · INTERACTIVE CHECK"}</span>
          <h2 id="lesson-quiz-title" className={styles.heading}>
            {locale === "vi" ? "Tự kiểm tra nhanh" : "Interactive quick check"}
          </h2>
        </div>
        <span className={styles.badge}>
          {gotCount}/{items.length} {locale === "vi" ? "đã nắm" : "mastered"}
        </span>
      </div>

      <ol className={styles.quizList}>
        {items.map((item) => {
          const isOpen = Boolean(revealed[item.number]);
          const mark = marks[item.number];
          return (
            <li key={item.number} className={styles.quizCard} data-mark={mark}>
              <p className={styles.quizQ}>
                <span className={styles.quizNum}>{item.number}</span>
                <span>{item.question}</span>
              </p>
              <div className={styles.quizRow}>
                <input
                  type="text"
                  className={styles.typeInput}
                  aria-label={locale === "vi" ? `Câu trả lời cho câu ${item.number}` : `Answer for question ${item.number}`}
                  value={answers[item.number] ?? ""}
                  placeholder={locale === "vi" ? "Gõ câu trả lời của bạn trước khi xem đáp án..." : "Type your answer before revealing..."}
                  onChange={(e) => {
                    onInteract();
                    setAnswers((prev) => ({ ...prev, [item.number]: e.target.value }));
                  }}
                />
                <button
                  type="button"
                  className={isOpen ? styles.ghostBtn : "button"}
                  onClick={() => {
                    onInteract();
                    setRevealed((prev) => ({ ...prev, [item.number]: !prev[item.number] }));
                  }}
                >
                  {isOpen
                    ? locale === "vi" ? "Ẩn đáp án" : "Hide answer"
                    : locale === "vi" ? "Kiểm tra & xem đáp án" : "Check & reveal"}
                </button>
              </div>
              {isOpen && (
                <div className={styles.quizAnswerBox}>
                  <p className={styles.quizAnswer}>
                    <strong>{locale === "vi" ? "Đáp án chuẩn:" : "Answer:"}</strong> {item.answer}
                  </p>
                  <div className={styles.btnRow}>
                    <button
                      type="button"
                      className={styles.markBtn}
                      data-tone="got"
                      aria-pressed={mark === "got"}
                      onClick={() => {
                        onInteract();
                        const next = { ...marks, [item.number]: "got" as const };
                        setMarks(next);
                        if (items.every((q) => next[q.number] === "got")) onAllMastered();
                      }}
                    >
                      {locale === "vi" ? "✓ Đã hiểu" : "✓ Got it"}
                    </button>
                    <button
                      type="button"
                      className={styles.markBtn}
                      data-tone="review"
                      aria-pressed={mark === "review"}
                      onClick={() => {
                        onInteract();
                        setMarks((prev) => ({ ...prev, [item.number]: "review" }));
                      }}
                    >
                      {locale === "vi" ? "Cần ôn lại" : "Need review"}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {allDone && !isDone && (
        <div className={styles.celebrateBar} role="status">
          <span>
            {locale === "vi"
              ? "Tuyệt vời! Bạn đã tự kiểm tra xong tất cả câu hỏi của bài này."
              : "Nice work! You completed every check question in this lesson."}
          </span>
          <button type="button" className="button" onClick={onAllMastered}>
            {locale === "vi" ? "Đánh dấu hoàn thành bài" : "Mark lesson complete"}
          </button>
        </div>
      )}
    </section>
  );
}
