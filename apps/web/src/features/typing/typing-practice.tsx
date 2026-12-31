"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { hasVoice, SPEECH_RATE, speakUtterance, stopSpeaking, watchVoices, type SpeechRate } from "@/features/play/word-voice";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  buildPinyinCandidates,
  convertPinyinNumbers,
  DICTATION_DRILLS,
  diffDictationWords,
  hasExactPinyinTones,
  KANA_DRILLS,
  matchesPinyinInput,
  PINYIN_DRILLS,
  romajiToKana,
  type DictationAccent,
  type TypingMode,
} from "./typing-data";
import { typingText } from "./typing-texts";
import styles from "./typing.module.css";

export function TypingPractice() {
  const { locale } = usePreferences();
  const tx = useCallback((key: Parameters<typeof typingText>[1]) => typingText(locale, key), [locale]);

  const [mode, setMode] = useState<TypingMode>("pinyin");
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);

  // Tab 1: Pinyin
  const [pinyinIdx, setPinyinIdx] = useState(0);
  const [pinyinInput, setPinyinInput] = useState("");
  const [pinyinPick, setPinyinPick] = useState<{ hanzi: string; ok: boolean } | null>(null);
  const pinyinDrill = PINYIN_DRILLS[pinyinIdx] ?? PINYIN_DRILLS[0]!;
  const pinyinPreview = useMemo(() => convertPinyinNumbers(pinyinInput), [pinyinInput]);
  const pinyinCandidates = useMemo(() => buildPinyinCandidates(pinyinDrill, pinyinIdx), [pinyinDrill, pinyinIdx]);
  const pinyinMatched = useMemo(() => matchesPinyinInput(pinyinInput, pinyinDrill), [pinyinInput, pinyinDrill]);
  const pinyinExactTones = useMemo(() => hasExactPinyinTones(pinyinInput, pinyinDrill), [pinyinInput, pinyinDrill]);

  // Tab 2: Kana
  const [kanaIdx, setKanaIdx] = useState(0);
  const [kanaInput, setKanaInput] = useState("");
  const [showKanaHint, setShowKanaHint] = useState(true);
  const [kanaSolvedId, setKanaSolvedId] = useState<string | null>(null);
  const kanaDrill = KANA_DRILLS[kanaIdx] ?? KANA_DRILLS[0]!;
  const kanaOutput = useMemo(() => romajiToKana(kanaInput, kanaDrill.script), [kanaInput, kanaDrill.script]);
  const kanaMatched = kanaOutput === kanaDrill.kana;

  // Tab 3: English Dictation
  const [dictIdx, setDictIdx] = useState(0);
  const [dictAccent, setDictAccent] = useState<DictationAccent>("en-US");
  const [dictInput, setDictInput] = useState("");
  const [dictChecked, setDictChecked] = useState(false);
  const [revealSentence, setRevealSentence] = useState(false);
  const [dictScoredId, setDictScoredId] = useState<string | null>(null);
  const dictDrill = DICTATION_DRILLS[dictIdx] ?? DICTATION_DRILLS[0]!;
  const dictDiff = useMemo(() => diffDictationWords(dictDrill.sentence, dictInput), [dictDrill.sentence, dictInput]);

  // Voice support
  const activeVoiceLang = mode === "pinyin" ? "zh-CN" : mode === "kana" ? "ja-JP" : dictAccent;
  const canSpeak = useSyncExternalStore(
    watchVoices,
    () => hasVoice(activeVoiceLang),
    () => true,
  );
  const [speechFailed, setSpeechFailed] = useState(false);

  useEffect(() => () => stopSpeaking(), []);

  const play = useCallback((text: string, lang: string, rate: SpeechRate = SPEECH_RATE.normal) => {
    setSpeechFailed(false);
    const ok = speakUtterance(text, lang, {
      rate,
      onFail: () => setSpeechFailed(true),
    });
    if (!ok) setSpeechFailed(true);
  }, []);

  const handlePinyinChoice = useCallback(
    (hanzi: string) => {
      if (pinyinPick?.ok) return;
      const ok = hanzi === pinyinDrill.hanzi;
      setPinyinPick({ hanzi, ok });
      if (ok) {
        setCorrectCount((n) => n + 1);
        setStreak((s) => s + 1);
      } else {
        setStreak(0);
      }
    },
    [pinyinDrill.hanzi, pinyinPick],
  );

  // Allow keyboard keys 1-4 to pick Hanzi candidates when typing Pinyin (if input isn't focused or Ctrl/Alt held).
  useEffect(() => {
    if (mode !== "pinyin") return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (inField && !pinyinMatched) return;
      if (["1", "2", "3", "4"].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const pick = pinyinCandidates[Number(e.key) - 1];
        if (pick) {
          e.preventDefault();
          handlePinyinChoice(pick);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePinyinChoice, mode, pinyinCandidates, pinyinMatched]);

  // Track score cleanly for Kana exact match once per prompt.
  const handleKanaChange = (value: string) => {
    setKanaInput(value);
    const converted = romajiToKana(value, kanaDrill.script);
    if (converted === kanaDrill.kana && kanaSolvedId !== kanaDrill.id) {
      setKanaSolvedId(kanaDrill.id);
      setCorrectCount((n) => n + 1);
      setStreak((s) => s + 1);
    }
  };

  const handleDictCheck = () => {
    setDictChecked(true);
    if (dictDiff.isExact && dictScoredId !== dictDrill.id) {
      setDictScoredId(dictDrill.id);
      setCorrectCount((n) => n + 1);
      setStreak((s) => s + 1);
    } else if (!dictDiff.isExact) {
      setStreak(0);
    }
  };

  const switchMode = (next: TypingMode) => {
    stopSpeaking();
    setSpeechFailed(false);
    setMode(next);
  };

  const movePinyin = (delta: number) => {
    stopSpeaking();
    setPinyinIdx((i) => (i + delta + PINYIN_DRILLS.length) % PINYIN_DRILLS.length);
    setPinyinInput("");
    setPinyinPick(null);
    setSpeechFailed(false);
  };

  const moveKana = (delta: number) => {
    stopSpeaking();
    setKanaIdx((i) => (i + delta + KANA_DRILLS.length) % KANA_DRILLS.length);
    setKanaInput("");
    setKanaSolvedId(null);
    setSpeechFailed(false);
  };

  const moveDict = (delta: number) => {
    stopSpeaking();
    setDictIdx((i) => (i + delta + DICTATION_DRILLS.length) % DICTATION_DRILLS.length);
    setDictInput("");
    setDictChecked(false);
    setRevealSentence(false);
    setDictScoredId(null);
    setSpeechFailed(false);
  };

  return (
    <div className={styles.page}>
      <Link href="/dashboard" className={styles.back}>
        {tx("back")}
      </Link>

      <header className={styles.header}>
        <div className={styles.headingRow}>
          <h1 className={styles.heading}>{tx("title")}</h1>
          <span className={styles.badge}>{tx("privacyBadge")}</span>
        </div>
        <p className={styles.subtitle}>{tx("subtitle")}</p>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.tabGroup} role="tablist" aria-label={tx("tabLabel")}>
          {(
            [
              ["pinyin", tx("tabPinyin")],
              ["kana", tx("tabKana")],
              ["dictation", tx("tabDictation")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              className={styles.tabBtn}
              onClick={() => switchMode(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={styles.hud} aria-live="polite">
          <span className={styles.statChip}>
            {tx("scoreLabel")}: {correctCount}
          </span>
          <span className={styles.statChip}>
            {tx("streakLabel")}: {streak}
          </span>
        </div>
      </div>

      {mode === "pinyin" && (
        <section className={styles.card} aria-label={tx("tabPinyin")}>
          <div className={styles.promptHead}>
            <div className={styles.meaningBlock}>
              <span className={styles.promptIndex}>
                {tx("promptLabel")} {pinyinIdx + 1} / {PINYIN_DRILLS.length}
              </span>
              <h2 className={styles.meaningText}>{pinyinDrill.meaning[locale]}</h2>
            </div>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => play(pinyinDrill.hanzi, "zh-CN", SPEECH_RATE.slow)}
            >
              {tx("listenBtn")} (zh-CN)
            </button>
          </div>

          <label className={styles.inputLabel}>
            {tx("pinyinInputLabel")}
            <input
              type="text"
              className={styles.input}
              value={pinyinInput}
              onChange={(e) => setPinyinInput(e.target.value)}
              placeholder={tx("pinyinPlaceholder")}
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <div className={styles.previewBar} role="status">
            <span className={styles.previewLabel}>{tx("pinyinPreviewLabel")}</span>
            <span className={styles.previewValue} lang="zh-Latn">
              {pinyinPreview || pinyinDrill.pinyinNumbered}
            </span>
          </div>

          <div>
            <p className={styles.previewLabel}>{tx("pinyinPickHint")}</p>
            <div className={styles.candidateGrid}>
              {pinyinCandidates.map((hanzi, i) => {
                const state =
                  pinyinPick?.hanzi === hanzi ? (pinyinPick.ok ? "right" : "wrong") : undefined;
                return (
                  <button
                    key={hanzi}
                    type="button"
                    className={styles.candidateBtn}
                    data-state={state}
                    lang="zh-CN"
                    onClick={() => handlePinyinChoice(hanzi)}
                  >
                    <span className={styles.keycap}>{i + 1}</span>
                    <span>{hanzi}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {pinyinPick && (
            <p className={styles.notice} role="status" data-tone={pinyinPick.ok ? "good" : "warn"}>
              {pinyinPick.ok
                ? `${tx("pinyinRight")} ${pinyinDrill.hanzi} (${pinyinDrill.pinyinMarked})${pinyinExactTones ? ` ${tx("pinyinToneExact")}` : ""}`
                : tx("pinyinWrong")}
            </p>
          )}

          {(!canSpeak || speechFailed) && (
            <p className={styles.notice} role="status">
              {tx("noVoiceNotice")}
            </p>
          )}

          <div className={styles.navFooter}>
            <button type="button" className={styles.secondaryBtn} onClick={() => movePinyin(-1)}>
              {tx("prevBtn")}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => movePinyin(1)}>
              {tx("nextBtn")}
            </button>
          </div>
        </section>
      )}

      {mode === "kana" && (
        <section className={styles.card} aria-label={tx("tabKana")}>
          <div className={styles.promptHead}>
            <div className={styles.meaningBlock}>
              <span className={styles.promptIndex}>
                {tx("promptLabel")} {kanaIdx + 1} / {KANA_DRILLS.length}
              </span>
              <h2 className={styles.kanaTarget} lang="ja">
                {kanaDrill.kana}
              </h2>
              <p className={styles.subtitle}>{kanaDrill.meaning[locale]}</p>
            </div>
            <div className={styles.btnRow}>
              <span className={styles.focusTag}>{kanaDrill.focusTag[locale]}</span>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => play(kanaDrill.kana, "ja-JP", SPEECH_RATE.slow)}
              >
                {tx("listenBtn")} (ja-JP)
              </button>
            </div>
          </div>

          <label className={styles.inputLabel}>
            {tx("kanaInputLabel")}
            <input
              type="text"
              className={styles.input}
              value={kanaInput}
              onChange={(e) => handleKanaChange(e.target.value)}
              placeholder={tx("kanaPlaceholder")}
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <div className={styles.previewBar} role="status">
            <span className={styles.previewLabel}>{tx("kanaPreviewLabel")}</span>
            <span className={styles.previewValue} lang="ja">
              {kanaOutput || "…"}
            </span>
          </div>

          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              aria-pressed={showKanaHint}
              onClick={() => setShowKanaHint((v) => !v)}
            >
              {showKanaHint ? tx("kanaHideHint") : tx("kanaShowHint")}
            </button>
            {showKanaHint && (
              <span className={styles.focusTag}>{kanaDrill.romajiHint}</span>
            )}
          </div>

          {kanaInput.length > 0 && (
            <p className={styles.notice} role="status" data-tone={kanaMatched ? "good" : "warn"}>
              {kanaMatched ? tx("kanaRight") : tx("kanaMismatch")}
            </p>
          )}

          {(!canSpeak || speechFailed) && (
            <p className={styles.notice} role="status">
              {tx("noVoiceNotice")}
            </p>
          )}

          <div className={styles.navFooter}>
            <button type="button" className={styles.secondaryBtn} onClick={() => moveKana(-1)}>
              {tx("prevBtn")}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => moveKana(1)}>
              {tx("nextBtn")}
            </button>
          </div>
        </section>
      )}

      {mode === "dictation" && (
        <section className={styles.card} aria-label={tx("tabDictation")}>
          <div className={styles.promptHead}>
            <div className={styles.meaningBlock}>
              <span className={styles.promptIndex}>
                {tx("promptLabel")} {dictIdx + 1} / {DICTATION_DRILLS.length}
              </span>
              <h2 className={styles.meaningText}>{dictDrill.translation[locale]}</h2>
            </div>
            <div className={styles.btnRow}>
              {(["en-US", "en-GB"] as const).map((acc) => (
                <button
                  key={acc}
                  type="button"
                  className={styles.secondaryBtn}
                  aria-pressed={dictAccent === acc}
                  onClick={() => setDictAccent(acc)}
                >
                  {acc}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => play(dictDrill.sentence, dictAccent, SPEECH_RATE.slow)}
            >
              {tx("listenSlow")}
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => play(dictDrill.sentence, dictAccent, 1)}
            >
              {tx("listenNormal")}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              aria-pressed={revealSentence}
              onClick={() => setRevealSentence((v) => !v)}
            >
              {revealSentence ? tx("dictHideAnswer") : tx("dictRevealAnswer")}
            </button>
          </div>

          {revealSentence && (
            <p className={styles.notice} lang="en">
              {dictDrill.sentence}
            </p>
          )}

          <label className={styles.inputLabel}>
            {tx("dictInputLabel")}
            <textarea
              className={styles.textarea}
              value={dictInput}
              onChange={(e) => {
                setDictInput(e.target.value);
                setDictChecked(false);
              }}
              placeholder={tx("dictPlaceholder")}
              spellCheck={false}
            />
          </label>

          <div className={styles.btnRow}>
            <button type="button" className={styles.primaryBtn} onClick={handleDictCheck}>
              {tx("dictCheckBtn")}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setDictInput("");
                setDictChecked(false);
              }}
            >
              {tx("resetBtn")}
            </button>
          </div>

          {dictChecked && (
            <div className={styles.diffWrap} role="status">
              <p className={styles.notice} data-tone={dictDiff.isExact ? "good" : "warn"}>
                {dictDiff.isExact
                  ? tx("dictExact")
                  : `${tx("dictAccuracy")}: ${dictDiff.accuracyPercent}%`}
              </p>

              {dictDiff.droppedEndings.length > 0 && (
                <p className={styles.notice} data-tone="warn">
                  <strong>{tx("dictDroppedWarning")}</strong> {dictDiff.droppedEndings.join(", ")}
                </p>
              )}

              <div className={styles.diffTokens} lang="en">
                {dictDiff.tokens.map((tok, i) => (
                  <span key={`${tok.expected ?? ""}-${tok.actual ?? ""}-${i}`} className={styles.diffToken} data-status={tok.status}>
                    {tok.status === "correct" && tok.expected}
                    {tok.status === "typo" && `${tok.actual} -> ${tok.expected}`}
                    {tok.status === "missing" && tok.expected}
                    {tok.status === "extra" && tok.actual}
                  </span>
                ))}
              </div>

              <div className={styles.legend}>
                <span>● {tx("dictLegendCorrect")}</span>
                <span>● {tx("dictLegendTypo")}</span>
                <span>● {tx("dictLegendMissing")}</span>
                <span>● {tx("dictLegendExtra")}</span>
              </div>

              <p className={styles.subtitle}>{dictDrill.tip[locale]}</p>
            </div>
          )}

          {(!canSpeak || speechFailed) && (
            <p className={styles.notice} role="status">
              {tx("noVoiceNotice")}
            </p>
          )}

          <div className={styles.navFooter}>
            <button type="button" className={styles.secondaryBtn} onClick={() => moveDict(-1)}>
              {tx("prevBtn")}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => moveDict(1)}>
              {tx("nextBtn")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
