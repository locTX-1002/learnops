"use client";

import { useState, type ReactNode } from "react";
import { NoVoiceNotice, useWordSpeech } from "@/features/play/language-game-parts";
import { SPEECH_RATE, stopSpeaking } from "@/features/play/word-voice";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { formatRecordSeconds } from "@/features/speaking/speaking-data";
import { speakingText } from "@/features/speaking/speaking-texts";
import { useVoiceRecorder } from "@/features/speaking/use-voice-recorder";
import {
  convertPinyinNumbers,
  diffDictationWords,
  gradePinyin,
  isTypeableKana,
  matchesKana,
  romajiToKana,
} from "@/features/typing/typing-data";
import { scoreStrokesAgainstGlyph } from "@/features/writing/ink-drawing";
import { WritingBoard } from "@/features/writing/writing-board";
import type { OverlapMetrics, Stroke } from "@/features/writing/writing-score";
import { writingText } from "@/features/writing/writing-texts";
import { writableChars, type LessonPhrase } from "./lesson-phrases";
import styles from "./lesson-practice.module.css";
import { stepId } from "./lesson-stepper";
import { lessonText, type LessonTextKey } from "./lesson-texts";

type Mode = "speak" | "write" | "type";

/** Luyện đạt từng này mẫu là xong bước; bài ít mẫu hơn thì luyện hết. */
const GOAL = 3;

function modesOf({ lang, text, reading }: LessonPhrase): Mode[] {
  if (lang === "en-US") return ["speak", "type"];
  const canType = lang === "zh-CN" ? reading !== "" : isTypeableKana(text);
  return canType ? ["speak", "write", "type"] : ["speak", "write"];
}

function modeLabel(mode: Mode, lang: LessonPhrase["lang"]): LessonTextKey {
  if (mode !== "type") return mode;
  return lang === "en-US" ? "dictation" : lang === "ja-JP" ? "typeKana" : "type";
}

interface DrillProps {
  phrase: LessonPhrase;
  /** Người học vừa thử một lần, đạt hay chưa. */
  onTry: (passed: boolean) => void;
}

/** Bước luyện tập: nghe, nói, viết và gõ lại chính các mẫu trong bài giảng. */
export function LessonPractice({
  phrases,
  onStart,
  onComplete,
}: {
  phrases: readonly LessonPhrase[];
  onStart: () => void;
  onComplete: () => void;
}) {
  const { locale } = usePreferences();
  const [index, setIndex] = useState(0);
  const [wantedMode, setMode] = useState<Mode>("speak");
  const [passed, setPassed] = useState<ReadonlySet<number>>(new Set());
  const phrase = phrases[index]!;
  const modes = modesOf(phrase);
  const mode = modes.includes(wantedMode) ? wantedMode : "speak";
  const goal = Math.min(GOAL, phrases.length);
  const count = Math.min(passed.size, goal);

  /** Hết danh sách thì quay lại đầu, nên hai nút luôn bấm được. */
  const move = (by: number) => setIndex((index + by + phrases.length) % phrases.length);

  function record(isPassed: boolean) {
    onStart();
    if (!isPassed || passed.has(index)) return;
    const next = new Set(passed).add(index);
    setPassed(next);
    if (next.size >= goal) onComplete();
  }

  const Drill = mode === "write" ? WriteDrill : mode === "type" ? TypeDrill : SpeakDrill;
  return (
    <section id={stepId("practice")} tabIndex={-1} className={styles.step} aria-labelledby="practice-title">
      <h2 id="practice-title">{lessonText(locale, "practice")}</h2>
      <p>{lessonText(locale, "practiceIntro", { goal })}</p>
      <div className={styles.card}>
        <div className={styles.pager}>
          <button type="button" className={styles.quiet} onClick={() => move(-1)}>
            {lessonText(locale, "previous")}
          </button>
          <span>{lessonText(locale, "position", { index: index + 1, total: phrases.length })}</span>
          <button type="button" className={styles.quiet} onClick={() => move(1)}>
            {lessonText(locale, "next")}
          </button>
        </div>
        <PhraseCard key={index} phrase={phrase} isTyping={mode === "type"} />
        <div className={styles.modes} role="group" aria-label={lessonText(locale, "modes")}>
          {modes.map((item) => (
            <button key={item} type="button" aria-pressed={item === mode} onClick={() => setMode(item)}>
              {lessonText(locale, modeLabel(item, phrase.lang))}
            </button>
          ))}
        </div>
        {/* Đổi mẫu hay đổi cách luyện thì dựng lại, nên micro tắt và phần làm dở không dính sang mẫu khác. */}
        <Drill key={`${mode}-${index}`} phrase={phrase} onTry={record} />
      </div>
      <p role="status">{lessonText(locale, count === goal ? "practiceDone" : "practiceCount", { count, goal })}</p>
    </section>
  );
}

/** Mẫu đang luyện và nút nghe. Lúc gõ thì giấu phần chính là đáp án. */
function PhraseCard({ phrase, isTyping }: { phrase: LessonPhrase; isTyping: boolean }) {
  const { locale } = usePreferences();
  const { canSpeak, speak } = useWordSpeech(phrase.lang);
  const isDictation = isTyping && phrase.lang === "en-US";
  return (
    <div className={styles.phrase}>
      {isDictation ? (
        <p>{lessonText(locale, "hiddenPhrase")}</p>
      ) : (
        <>
          <p className={styles.text} lang={phrase.lang}>
            {phrase.text}
          </p>
          {phrase.reading && !isTyping && <p className={styles.reading}>{phrase.reading}</p>}
          {phrase.meaning && <p>{phrase.meaning}</p>}
        </>
      )}
      <div className={styles.row}>
        <button type="button" className={styles.plain} onClick={() => speak(phrase.text, phrase.lang, SPEECH_RATE.normal)}>
          {lessonText(locale, "listen")}
        </button>
        <button type="button" className={styles.plain} onClick={() => speak(phrase.text, phrase.lang, SPEECH_RATE.slow)}>
          {lessonText(locale, "listenSlow")}
        </button>
      </div>
      <NoVoiceNotice canSpeak={canSpeak} className={styles.note} />
    </div>
  );
}

function SpeakDrill({ onTry }: DrillProps) {
  const { locale } = usePreferences();
  const { isSupported, isRecording, seconds, url, error, start, stop } = useVoiceRecorder(() => onTry(true));
  function toggle() {
    if (isRecording) return stop();
    // Giọng mẫu đang đọc sẽ lọt vào bản ghi.
    stopSpeaking();
    void start();
  }
  if (!isSupported) return <p className={styles.note}>{lessonText(locale, "recorderUnsupported")}</p>;
  return (
    <div className={styles.drill}>
      <div className={styles.row}>
        <button type="button" className="button" onClick={toggle}>
          {lessonText(locale, isRecording ? "recordStop" : "record")}
        </button>
        {isRecording && <span>{lessonText(locale, "recording", { time: formatRecordSeconds(seconds) })}</span>}
      </div>
      <Result>
        {error && (
          <p>{speakingText(locale, error === "denied" ? "micDenied" : error === "limit" ? "micLimitReached" : "micFailed")}</p>
        )}
      </Result>
      {url && <audio controls src={url} aria-label={lessonText(locale, "recordingPlayback")} />}
      <p className={styles.note}>{lessonText(locale, "recordingPrivate")}</p>
    </div>
  );
}

function WriteDrill({ phrase, onTry }: DrillProps) {
  const { locale } = usePreferences();
  const chars = writableChars(phrase.text);
  const [char, setChar] = useState(chars[0]!);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [score, setScore] = useState<OverlapMetrics | null>(null);
  const [hasGuide, setHasGuide] = useState(true);
  const lang = phrase.lang === "ja-JP" ? "ja-JP" : "zh-CN";
  const isPass = score?.grade === "great" || score?.grade === "good";

  function redraw(next: Stroke[]) {
    setStrokes(next);
    setScore(null);
  }
  function check() {
    const result = scoreStrokesAgainstGlyph(strokes, char, lang);
    setScore(result);
    if (result.grade !== "empty") onTry(result.grade !== "practice");
  }

  return (
    <div className={styles.drill}>
      {chars.length > 1 && (
        <div className={styles.modes} role="group" aria-label={lessonText(locale, "chars")}>
          {chars.map((item) => (
            <button
              key={item}
              type="button"
              lang={lang}
              aria-pressed={item === char}
              onClick={() => {
                setChar(item);
                redraw([]);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      <div className={styles.write}>
        <WritingBoard
          glyph={char}
          lang={lang}
          guideAlpha={hasGuide ? 0.24 : 0}
          strokes={strokes}
          label={lessonText(locale, "board", { char })}
          onStrokeStart={() => setScore(null)}
          onStroke={(stroke) => setStrokes((drawn) => [...drawn, stroke])}
        />
        <div className={styles.drill}>
          <p className={styles.note}>{lessonText(locale, "boardHint")}</p>
          <div className={styles.row}>
            <button type="button" className="button" onClick={check}>
              {writingText(locale, "scoreBtn")}
            </button>
            <button type="button" className={styles.plain} disabled={!strokes.length} onClick={() => redraw(strokes.slice(0, -1))}>
              {writingText(locale, "undo")}
            </button>
            <button type="button" className={styles.plain} disabled={!strokes.length} onClick={() => redraw([])}>
              {writingText(locale, "clear")}
            </button>
            <button type="button" className={styles.plain} onClick={() => setHasGuide(!hasGuide)}>
              {lessonText(locale, hasGuide ? "hideGuide" : "showGuide")}
            </button>
          </div>
          <Result tone={score && (isPass ? "right" : "retry")}>
            {score &&
              (score.grade === "empty" ? (
                <p>{writingText(locale, "gradeEmpty")}</p>
              ) : (
                <p>
                  {lessonText(locale, "score", { score: score.matchScore })} {lessonText(locale, isPass ? "scorePass" : "scoreRetry")}
                </p>
              ))}
          </Result>
        </div>
      </div>
    </div>
  );
}

function TypeDrill({ phrase, onTry }: DrillProps) {
  const { locale } = usePreferences();
  const [typed, setTyped] = useState("");
  const [grade, setGrade] = useState<"right" | "tone" | "wrong" | null>(null);
  const [isShown, setShown] = useState(false);
  const { lang, text, reading } = phrase;
  const kind = lang === "en-US" ? "dictation" : lang === "ja-JP" ? "kana" : "pinyin";
  const preview = kind === "pinyin" ? convertPinyinNumbers(typed) : kind === "kana" ? romajiToKana(typed, "hiragana") : "";
  const percent = kind === "dictation" ? diffDictationWords(text, typed).accuracyPercent : 0;

  function check() {
    if (!typed.trim()) return;
    const isMatch = kind === "kana" ? matchesKana(typed, text) : diffDictationWords(text, typed).isExact;
    const next = kind === "pinyin" ? gradePinyin(typed, reading) : isMatch ? "right" : "wrong";
    setGrade(next);
    // Đã xem đáp án rồi chép lại thì không tính là luyện đạt.
    onTry(next === "right" && !isShown);
  }

  return (
    <form
      className={styles.drill}
      onSubmit={(event) => {
        event.preventDefault();
        check();
      }}
    >
      <label className={styles.field}>
        {lessonText(locale, `${kind}Label`)}
        <input
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value);
            setGrade(null);
          }}
        />
      </label>
      {kind !== "dictation" && (
        <p className={styles.note}>
          {preview ? (
            <>
              {lessonText(locale, "preview")} <strong lang={lang}>{preview}</strong>
            </>
          ) : (
            lessonText(locale, `${kind}Hint`)
          )}
        </p>
      )}
      <div className={styles.row}>
        <button type="submit" className="button">
          {lessonText(locale, "checkAnswer")}
        </button>
        <button type="button" className={styles.plain} onClick={() => setShown(true)}>
          {lessonText(locale, "showAnswer")}
        </button>
      </div>
      <Result tone={grade && (grade === "right" ? "right" : "retry")}>
        {grade && (
          <p>
            {grade === "wrong" && kind === "dictation"
              ? lessonText(locale, "dictationPercent", { percent })
              : lessonText(locale, grade === "tone" ? "wrongTone" : grade)}
          </p>
        )}
        {(isShown || grade === "right") && (
          <p>
            {lessonText(locale, "answer")} <strong lang={lang}>{kind === "dictation" ? text : reading || text}</strong>
            {kind === "dictation" && phrase.meaning && <> ({phrase.meaning})</>}
          </p>
        )}
      </Result>
    </form>
  );
}

/** Vùng báo kết quả luôn có sẵn, để trình đọc màn hình đọc được lúc nội dung hiện ra. */
function Result({ tone, children }: { tone?: "right" | "retry" | null; children: ReactNode }) {
  return (
    <div role="status" className={styles.result} data-tone={tone ?? undefined}>
      {children}
    </div>
  );
}
