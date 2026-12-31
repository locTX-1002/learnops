"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { hasVoice, SPEECH_RATE, speakUtterance, stopSpeaking, watchVoices, type SpeechRate } from "@/features/play/word-voice";
import { PracticeHeader } from "@/features/practice/practice-header";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  formatRecordSeconds,
  langMeta,
  readingForSentence,
  scoreTranscript,
  sentencesForLang,
  SPEAKING_LANGS,
  type SpeakingLang,
} from "./speaking-data";
import { speakingText } from "./speaking-texts";
import styles from "./speaking.module.css";
import { useVoiceRecorder } from "./use-voice-recorder";

const REPEAT_GAP_MS = 900;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const subscribeNoop = () => () => {};
const getRecognitionSupported = () => getSpeechRecognitionCtor() !== null;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function SpeakingPractice() {
  const { locale } = usePreferences();
  const [lang, setLang] = useState<SpeakingLang>("en-US");
  const [index, setIndex] = useState(0);
  const [showReading, setShowReading] = useState(true);

  // Reference audio (Web Speech API)
  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(lang),
    () => true,
  );
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeRate, setActiveRate] = useState<SpeechRate>(SPEECH_RATE.normal);
  const [repeatLine, setRepeatLine] = useState(false);
  const [repeatWaiting, setRepeatWaiting] = useState(false);
  const [speechFailed, setSpeechFailed] = useState(false);
  const repeatTimerRef = useRef<number | null>(null);
  const repeatLineRef = useRef(false);
  const activeRateRef = useRef<SpeechRate>(SPEECH_RATE.normal);

  const {
    isSupported: recorderSupported,
    isRecording,
    seconds: recordSeconds,
    url: recordingUrl,
    error: recordError,
    start: startRecorder,
    stop: stopRecording,
    reset: clearRecording,
  } = useVoiceRecorder();

  // Optional live transcript check (SpeechRecognition)
  const recognitionSupported = useSyncExternalStore(subscribeNoop, getRecognitionSupported, () => true);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [recognitionError, setRecognitionError] = useState<"no-speech" | "denied" | "network" | "failed" | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef("");

  const sentences = useMemo(() => sentencesForLang(lang), [lang]);
  const current = sentences[index] ?? sentences[0]!;
  const currentMeta = useMemo(() => langMeta(lang), [lang]);
  const score = useMemo(() => scoreTranscript(current.text, transcript, lang), [current.text, transcript, lang]);

  useEffect(() => {
    repeatLineRef.current = repeatLine;
  }, [repeatLine]);

  useEffect(() => {
    activeRateRef.current = activeRate;
  }, [activeRate]);

  const clearRepeatTimer = useCallback(() => {
    if (repeatTimerRef.current !== null) {
      window.clearTimeout(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
    setRepeatWaiting(false);
  }, []);

  const stopAudio = useCallback(
    (disableRepeat = false) => {
      clearRepeatTimer();
      stopSpeaking();
      setIsSpeaking(false);
      if (disableRepeat) setRepeatLine(false);
    },
    [clearRepeatTimer],
  );

  const stopRecognition = useCallback(() => {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognitionRef.current = null;
      try {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.abort();
      } catch {
        // Bỏ qua lỗi khi hủy phiên đã dừng.
      }
    }
    setIsListening(false);
  }, []);

  const resetSessionMedia = useCallback(() => {
    stopAudio(true);
    clearRecording();
    stopRecognition();
    finalTranscriptRef.current = "";
    setTranscript("");
    setRecognitionError(null);
    setSpeechFailed(false);
  }, [clearRecording, stopAudio, stopRecognition]);

  // Rời trang thì tắt tiếng đọc và nhận diện giọng nói; phần ghi âm tự dọn trong useVoiceRecorder.
  useEffect(() => {
    return () => {
      stopAudio(true);
      stopRecognition();
    };
  }, [stopAudio, stopRecognition]);

  const playSentence = useCallback(
    (rate: SpeechRate) => {
      clearRepeatTimer();
      setActiveRate(rate);
      activeRateRef.current = rate;
      setSpeechFailed(false);

      const speakNow = (targetRate: SpeechRate) => {
        const started = speakUtterance(current.text, lang, {
          rate: targetRate,
          onEnd: () => {
            setIsSpeaking(false);
            if (repeatLineRef.current) {
              setRepeatWaiting(true);
              repeatTimerRef.current = window.setTimeout(() => {
                repeatTimerRef.current = null;
                setRepeatWaiting(false);
                if (repeatLineRef.current) {
                  speakNow(activeRateRef.current);
                }
              }, REPEAT_GAP_MS);
            }
          },
          onFail: () => {
            clearRepeatTimer();
            setIsSpeaking(false);
            setRepeatLine(false);
            setSpeechFailed(true);
          },
        });

        if (!started) {
          setIsSpeaking(false);
          setRepeatLine(false);
          setSpeechFailed(true);
          return;
        }
        setIsSpeaking(true);
      };

      speakNow(rate);
    },
    [clearRepeatTimer, current.text, lang],
  );

  const toggleRepeat = useCallback(() => {
    setRepeatLine((prev) => {
      const next = !prev;
      if (!next) {
        clearRepeatTimer();
      }
      return next;
    });
  }, [clearRepeatTimer]);

  const startRecording = useCallback(async () => {
    stopAudio(true);
    stopRecognition();
    await startRecorder();
  }, [startRecorder, stopAudio, stopRecognition]);

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    stopAudio(true);
    if (isRecording) stopRecording();
    stopRecognition();

    finalTranscriptRef.current = "";
    setTranscript("");
    setRecognitionError(null);

    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript ?? "";
        if (result?.isFinal) {
          finalTranscriptRef.current += `${finalTranscriptRef.current ? " " : ""}${piece.trim()}`;
        } else {
          interim += piece;
        }
      }
      const combined = `${finalTranscriptRef.current}${interim ? ` ${interim}` : ""}`.trim();
      setTranscript(combined);
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech") setRecognitionError("no-speech");
      else if (event.error === "not-allowed" || event.error === "service-not-allowed") setRecognitionError("denied");
      else if (event.error === "network") setRecognitionError("network");
      else if (event.error !== "aborted") setRecognitionError("failed");
      setIsListening(false);
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      recognitionRef.current = null;
      setRecognitionError("failed");
      setIsListening(false);
    }
  }, [isRecording, lang, stopAudio, stopRecognition, stopRecording]);

  const selectLanguage = useCallback(
    (nextLang: SpeakingLang) => {
      if (nextLang === lang) return;
      resetSessionMedia();
      setLang(nextLang);
      setIndex(0);
    },
    [lang, resetSessionMedia],
  );

  const selectSentence = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(sentences.length - 1, nextIndex));
      if (clamped === index) return;
      resetSessionMedia();
      setIndex(clamped);
    },
    [index, resetSessionMedia, sentences.length],
  );

  // Safe Alt-modified keyboard shortcuts so Space/Enter never break native button behavior.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "p") {
        event.preventDefault();
        if (isSpeaking || repeatWaiting) stopAudio(true);
        else playSentence(SPEECH_RATE.normal);
      } else if (key === "s") {
        event.preventDefault();
        if (isSpeaking || repeatWaiting) stopAudio(true);
        else playSentence(SPEECH_RATE.slow);
      } else if (key === "r" && recorderSupported) {
        event.preventDefault();
        if (isRecording) stopRecording();
        else void startRecording();
      } else if (key === "l") {
        event.preventDefault();
        toggleRepeat();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        selectSentence(index - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        selectSentence(index + 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    index,
    isRecording,
    isSpeaking,
    playSentence,
    recorderSupported,
    repeatWaiting,
    selectSentence,
    startRecording,
    stopAudio,
    stopRecording,
    toggleRepeat,
  ]);

  const tx = (key: Parameters<typeof speakingText>[1]) => speakingText(locale, key);
  const voiceUnavailable = !canSpeak || speechFailed;

  return (
    <div className={styles.page}>
      <PracticeHeader id="speaking">
        <p>{tx("privacyBadge")}</p>
      </PracticeHeader>

      <div className={styles.toolbar}>
        <div className={styles.langGroup} role="group" aria-label={tx("langGroupLabel")}>
          {SPEAKING_LANGS.map((entry) => (
            <button
              key={entry.code}
              type="button"
              className={styles.langBtn}
              aria-pressed={lang === entry.code}
              onClick={() => selectLanguage(entry.code)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className={styles.hud}>
          <span className={styles.counter}>
            {tx("sentenceCounter")} {index + 1}/{sentences.length}
          </span>
        </div>
      </div>

      <section className={styles.card} aria-label={tx("sentenceCounter")}>
        <div className={styles.sentenceMeta}>
          <span className={styles.tag}>{current.category[locale]}</span>
          <div className={styles.sentenceJump} role="group" aria-label={tx("sentenceListLabel")}>
            {sentences.map((item, i) => (
              <button
                key={item.id}
                type="button"
                className={styles.dotBtn}
                aria-current={i === index ? "true" : undefined}
                aria-label={`${tx("sentenceCounter")} ${i + 1}`}
                onClick={() => selectSentence(i)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>

        <p className={styles.sentenceText} lang={lang}>
          {current.text}
        </p>

        {showReading && (
          <div className={styles.readingBox}>
            <p className={styles.reading} lang={lang}>
              {readingForSentence(current, lang)}
            </p>
            <p className={styles.translation}>{current.translation[locale]}</p>
          </div>
        )}

        <p className={styles.tip}>
          <strong>{tx("tipLabel")}:</strong> {current.tip[locale]}
        </p>

        <div className={styles.navRow}>
          <button
            type="button"
            className={styles.secondaryBtn}
            aria-pressed={showReading}
            onClick={() => setShowReading((prev) => !prev)}
          >
            {showReading ? tx("hideReading") : tx("showReading")}
          </button>
          <div className={styles.navBtns}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={index === 0}
              onClick={() => selectSentence(index - 1)}
            >
              {tx("prevSentence")}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={index >= sentences.length - 1}
              onClick={() => selectSentence(index + 1)}
            >
              {tx("nextSentence")}
            </button>
          </div>
        </div>
      </section>

      <div className={styles.panelGrid}>
        <section className={styles.panel} aria-labelledby="sp-step1">
          <h2 id="sp-step1" className={styles.panelTitle}>
            {tx("step1Title")}
          </h2>
          <div className={styles.btnRow}>
            <button type="button" className={styles.secondaryBtn} disabled={!canSpeak} onClick={() => playSentence(SPEECH_RATE.slow)}>
              <svg className={styles.btnIcon} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 9v6h4l5 4V5L9 9H5z" />
                <path d="M17.5 9.5a4 4 0 0 1 0 5" />
              </svg>
              {tx("playSlow")}
            </button>
            <button type="button" className={styles.primaryBtn} disabled={!canSpeak} onClick={() => playSentence(SPEECH_RATE.normal)}>
              <svg className={styles.btnIcon} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 9v6h4l5 4V5L9 9H5z" />
                <path d="M17.5 8a6 6 0 0 1 0 8" />
              </svg>
              {tx("playNormal")}
            </button>
            {(isSpeaking || repeatWaiting) && (
              <button type="button" className={styles.dangerBtn} onClick={() => stopAudio(true)}>
                {tx("stopAudio")}
              </button>
            )}
            <button
              type="button"
              className={styles.secondaryBtn}
              aria-pressed={repeatLine}
              onClick={toggleRepeat}
            >
              {repeatLine ? tx("repeatOn") : tx("repeatOff")}
            </button>
          </div>
          <div role="status" className={styles.voiceStatus}>
            {isSpeaking && (
              <p className={styles.notice} data-tone="good">
                {tx("speakingStatus").replace("{rate}", activeRate === SPEECH_RATE.slow ? "0.75x" : "1.0x")}
              </p>
            )}
            {!isSpeaking && repeatWaiting && (
              <p className={styles.notice} data-tone="good">
                {tx("repeatWaitingStatus")}
              </p>
            )}
            {!canSpeak && (
              <p className={styles.notice} data-tone="warn">
                {tx("noVoiceNotice").replace("{lang}", currentMeta.bcp47Note[locale])}
              </p>
            )}
            {canSpeak && speechFailed && (
              <p className={styles.notice} data-tone="warn">
                {tx("speechFailedNotice")}
              </p>
            )}
            {!isSpeaking && !repeatWaiting && !voiceUnavailable && (
              <p className={styles.notice}>{currentMeta.bcp47Note[locale]}</p>
            )}
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="sp-step2">
          <h2 id="sp-step2" className={styles.panelTitle}>
            {tx("step2Title")}
          </h2>
          {recorderSupported ? (
            <>
              <div className={styles.btnRow}>
                {isRecording ? (
                  <button type="button" className={styles.dangerBtn} onClick={stopRecording}>
                    {tx("recordStop")}
                  </button>
                ) : (
                  <button type="button" className={styles.primaryBtn} onClick={() => void startRecording()}>
                    <svg className={styles.btnIcon} viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="9" y="3" width="6" height="11" rx="3" />
                      <path d="M5 11a7 7 0 0 0 14 0" />
                      <path d="M12 18v3" />
                    </svg>
                    {tx("recordStart")}
                  </button>
                )}
                {recordingUrl && !isRecording && (
                  <button type="button" className={styles.secondaryBtn} onClick={clearRecording}>
                    {tx("clearRecording")}
                  </button>
                )}
              </div>

              <div role="status">
                {isRecording && (
                  <p className={styles.recordMeta}>
                    <span className={styles.recordDot} aria-hidden="true" />
                    {tx("recordingStatus")}: {formatRecordSeconds(recordSeconds)} / 01:00
                  </p>
                )}
                {recordError === "denied" && (
                  <p className={styles.notice} data-tone="warn">
                    {tx("micDenied")}
                  </p>
                )}
                {recordError === "failed" && (
                  <p className={styles.notice} data-tone="warn">
                    {tx("micFailed")}
                  </p>
                )}
                {recordError === "limit" && (
                  <p className={styles.notice} data-tone="warn">
                    {tx("micLimitReached")}
                  </p>
                )}
              </div>

              {recordingUrl && (
                <div className={styles.audioWrap}>
                  <label htmlFor="sp-playback" className={styles.audioLabel}>
                    {tx("playbackLabel")}
                  </label>
                  <audio id="sp-playback" className={styles.audio} controls src={recordingUrl} preload="metadata" />
                  <p className={styles.notice} data-tone="good">
                    {tx("playbackReady")}
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className={styles.notice} role="status" data-tone="warn">
              {tx("recorderUnsupported")}
            </p>
          )}
        </section>
      </div>

      <section className={styles.panel} aria-labelledby="sp-step3">
        <h2 id="sp-step3" className={styles.panelTitle}>
          {tx("step3Title")}
        </h2>
        {recognitionSupported ? (
          <>
            <div className={styles.btnRow}>
              {isListening ? (
                <button type="button" className={styles.dangerBtn} onClick={stopRecognition}>
                  {tx("checkStop")}
                </button>
              ) : (
                <button type="button" className={styles.secondaryBtn} onClick={startRecognition}>
                  {tx("checkStart")}
                </button>
              )}
              {transcript && !isListening && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    finalTranscriptRef.current = "";
                    setTranscript("");
                    setRecognitionError(null);
                  }}
                >
                  {tx("clearTranscript")}
                </button>
              )}
            </div>

            <div role="status">
              {isListening && (
                <p className={styles.notice} data-tone="good">
                  {tx("checkListening")}
                </p>
              )}
              {recognitionError === "no-speech" && (
                <p className={styles.notice} data-tone="warn">
                  {tx("checkNoSpeech")}
                </p>
              )}
              {recognitionError === "denied" && (
                <p className={styles.notice} data-tone="warn">
                  {tx("checkDenied")}
                </p>
              )}
              {recognitionError === "network" && (
                <p className={styles.notice} data-tone="warn">
                  {tx("checkNetwork")}
                </p>
              )}
              {recognitionError === "failed" && (
                <p className={styles.notice} data-tone="warn">
                  {tx("checkFailed")}
                </p>
              )}
            </div>

            {score.hasSpeech ? (
              <div className={styles.transcriptBox}>
                <p className={styles.audioLabel}>{tx("transcriptLabel")}</p>
                <p className={styles.transcriptText} lang={lang}>
                  {transcript}
                </p>
                <div className={styles.scoreRow}>
                  <span>{tx("matchLabel")}</span>
                  <span>
                    {score.percent}% (
                    {tx("matchedCountLabel")
                      .replace("{matched}", String(score.matchedCount))
                      .replace("{total}", String(score.totalExpected))}
                    )
                  </span>
                </div>
                <progress className={styles.progress} max={100} value={score.percent} aria-label={tx("matchLabel")} />
                <div className={styles.tokenList}>
                  {score.tokens.map((entry, idx) => (
                    <span key={`${entry.token}-${idx}`} className={styles.token} data-matched={entry.matched}>
                      {entry.token}
                    </span>
                  ))}
                </div>
                {score.missing.length > 0 && (
                  <p className={styles.notice}>
                    <strong>{tx("missingLabel")}:</strong> {score.missing.join(", ")}
                  </p>
                )}
              </div>
            ) : (
              !isListening && <p className={styles.notice}>{tx("emptyTranscriptHint")}</p>
            )}
          </>
        ) : (
          <p className={styles.notice} role="status">
            {tx("checkUnsupported")}
          </p>
        )}
      </section>

      <p className={styles.shortcuts}>
        <strong>{tx("shortcutsTitle")}</strong>
        <span>{tx("shortcutPlay")}</span>
        <span>{tx("shortcutSlow")}</span>
        <span>{tx("shortcutRecord")}</span>
        <span>{tx("shortcutRepeat")}</span>
        <span>{tx("shortcutNav")}</span>
      </p>
    </div>
  );
}
