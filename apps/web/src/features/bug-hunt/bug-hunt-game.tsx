"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PracticeHeader } from "@/features/practice/practice-header";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  BUG_HUNT_CASES,
  BUG_HUNT_DURATION_SEC,
  formatCountdown,
  initialBugHuntState,
  localized,
  nextBugCase,
  pickBugFix,
  pickBugLine,
  shuffleFixes,
  toPlayPayload,
  type BugHuntCase,
  type BugHuntPlayResult,
  type BugHuntState,
} from "./bug-hunt-data";
import { bugHuntText } from "./bug-hunt-texts";
import { highlightCodeLine } from "./syntax-highlight";
import styles from "./bug-hunt.module.css";

/** Từng đoạn code: bạn tìm đúng ngay hay phải thử lại mấy lần. */
export function BugHuntResults({
  results,
  cases = BUG_HUNT_CASES,
}: {
  results: readonly BugHuntPlayResult[];
  cases?: readonly BugHuntCase[];
}) {
  const { locale } = usePreferences();
  return (
    <ul className={styles.summaryList}>
      {cases.map((item) => {
        const result = results.find((entry) => entry.key === item.key);
        const misses = result?.misses ?? 0;
        return (
          <li key={item.key} className={styles.summaryRow}>
            <div>
              <span className={styles.tag}>{item.tag}</span>
              <span className={styles.summaryTitle}>{localized(item.title, locale)}</span>
            </div>
            <span className={misses === 0 ? styles.cleanBadge : styles.missBadge}>
              {misses === 0 ? bugHuntText(locale, "cleanCase") : `${misses} ${bugHuntText(locale, "retryUnit")}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Trò chơi đặt trong trang bài học: lưu kết quả của lượt và để bài học lo tiêu đề, nút đi tiếp. */
export function BugHuntLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: { results: BugHuntPlayResult[]; track: null }) => void;
  children?: ReactNode;
}) {
  const finish = useCallback(({ results }: { results: BugHuntPlayResult[] }) => onFinish({ results, track: null }), [onFinish]);
  return <BugHuntGame onComplete={finish} lessonFooter={children ?? null} />;
}

export function BugHuntGame({
  onComplete,
  lessonFooter,
  cases = BUG_HUNT_CASES,
  playKey = "bug-hunt",
}: {
  /** Có mặt khi trò chơi nằm trong bài học: phần này thay cho nút chơi lại và link của trang riêng. */
  lessonFooter?: ReactNode;
  onComplete?: (payload: { playKey: string; results: BugHuntPlayResult[] }) => void;
  cases?: readonly BugHuntCase[];
  playKey?: string;
}) {
  const { locale } = usePreferences();
  const [state, setState] = useState<BugHuntState>(() => initialBugHuntState(true));
  const [round, setRound] = useState(0);
  // Đồng hồ chờ lần chọn đầu tiên, để người chơi kịp đọc đề.
  const [hasPicked, setHasPicked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(BUG_HUNT_DURATION_SEC);
  const completedSentRef = useRef(false);
  const firstFixRef = useRef<HTMLButtonElement | null>(null);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (state.step === "pick_fix") firstFixRef.current?.focus();
    if (state.step === "solved") nextBtnRef.current?.focus();
  }, [state.step]);

  useEffect(() => {
    if (!hasPicked || !state.timed || state.step === "done" || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasPicked, state.timed, state.step, secondsLeft]);

  useEffect(() => {
    if (state.step === "done" && !completedSentRef.current) {
      completedSentRef.current = true;
      onComplete?.(toPlayPayload(state, playKey));
    }
  }, [state, onComplete, playKey]);

  function restart() {
    completedSentRef.current = false;
    setRound((prev) => prev + 1);
    setHasPicked(false);
    setSecondsLeft(BUG_HUNT_DURATION_SEC);
    setState(initialBugHuntState(state.timed));
  }

  const currentCase = cases[state.caseIndex];
  const displayedFixes = useMemo(
    () => (currentCase ? shuffleFixes(currentCase, round) : []),
    [currentCase, round],
  );
  const isLastCase = state.caseIndex >= cases.length - 1;
  const cleanCount = state.results.filter((entry) => entry.misses === 0).length;

  const inLesson = lessonFooter !== undefined;
  const Page = inLesson ? "div" : "article";
  const Title = inLesson ? "h3" : "h2";

  return (
    <Page className={styles.page}>
      {!inLesson && <PracticeHeader id="bug-hunt" />}

      <header className={styles.header}>
        {state.step !== "done" && (
          <div className={styles.hud}>
            <span className={styles.progress}>
              {bugHuntText(locale, "caseLabel")} {state.caseIndex + 1}/{cases.length}
            </span>
            <span className={styles.timer} data-expired={state.timed && secondsLeft === 0 ? "true" : undefined}>
              {formatCountdown(secondsLeft)}
            </span>
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={() => setState((prev) => ({ ...prev, timed: !prev.timed }))}
            >
              {bugHuntText(locale, state.timed ? "timerOn" : "timerOff")}
            </button>
          </div>
        )}
      </header>

      {state.timed && secondsLeft === 0 && state.step !== "done" && (
        <p className={styles.timeUp} role="status">
          {bugHuntText(locale, "timeUp")}
        </p>
      )}

      {state.step === "done" ? (
        <section className={styles.card} aria-label={bugHuntText(locale, "doneTitle")}>
          <Title className={styles.caseTitle}>{bugHuntText(locale, "doneTitle")}</Title>
          <p className={styles.score}>
            {bugHuntText(locale, "cleanSummaryPrefix")}:{" "}
            <strong>
              {cleanCount}/{cases.length}
            </strong>
          </p>
          <BugHuntResults results={state.results} cases={cases} />
          {inLesson ? (
            lessonFooter
          ) : (
            <div className={styles.actions}>
              <button type="button" className="button" onClick={restart}>
                {bugHuntText(locale, "playAgain")}
              </button>
              <Link className={styles.secondaryLink} href="/error-logs/new">
                {bugHuntText(locale, "logError")}
              </Link>
            </div>
          )}
        </section>
      ) : (
        currentCase && (
          <section className={styles.card} aria-label={localized(currentCase.title, locale)}>
            <div className={styles.caseHead}>
              <span className={styles.tag}>{currentCase.tag}</span>
              <Title className={styles.caseTitle}>{localized(currentCase.title, locale)}</Title>
              <p className={styles.scenario}>{localized(currentCase.scenario, locale)}</p>
            </div>

            <p className={styles.stepHint}>
              {state.step === "pick_line" ? bugHuntText(locale, "pickLineHint") : bugHuntText(locale, "pickFixHint")}
              {state.timed && state.step === "pick_line" && state.caseIndex === 0 && ` ${bugHuntText(locale, "timerWaits")}`}
            </p>

            <div
              className={styles.codeBox}
              role="group"
              aria-label={localized(currentCase.title, locale)}
              tabIndex={0}
            >
              {currentCase.lines.map((entry) => {
                const isFound = state.step !== "pick_line" && entry.line === currentCase.bugLine;
                const isWrong = state.lastWrongLine === entry.line;
                return (
                  <button
                    key={entry.line}
                    type="button"
                    className={styles.codeLine}
                    data-state={isFound ? "found" : isWrong ? "wrong" : undefined}
                    disabled={state.step !== "pick_line"}
                    onClick={() => {
                      setHasPicked(true);
                      setState((prev) => pickBugLine(prev, currentCase, entry.line));
                    }}
                  >
                    <span className={styles.lineNo}>
                      <span className="visually-hidden">{bugHuntText(locale, "linePrefix")} </span>
                      {entry.line}
                    </span>
                    <code className={styles.codeText}>
                      {highlightCodeLine(entry.code).map((tok, idx) =>
                        tok.kind === "plain" ? (
                          tok.text
                        ) : (
                          <span key={idx} className={styles[`tok_${tok.kind}`]}>
                            {tok.text}
                          </span>
                        ),
                      )}
                    </code>
                  </button>
                );
              })}
            </div>

            {state.lastFeedback && state.lastFeedbackTone && (
              <p
                className={styles.feedback}
                data-tone={state.lastFeedbackTone}
                role="status"
              >
                <span className={styles.feedbackBadge}>
                  <svg
                    className={styles.feedbackIcon}
                    viewBox="0 0 16 16"
                    width="16"
                    height="16"
                    aria-hidden="true"
                  >
                    {state.lastFeedbackTone === "good" ? (
                      <path d="M3 8.5 6.5 12 13 4.5" />
                    ) : (
                      <path d="M4 4 12 12M12 4 4 12" />
                    )}
                  </svg>
                  {bugHuntText(locale, state.lastFeedbackTone === "good" ? "feedbackGood" : "feedbackWarn")}
                </span>
                <span className={styles.feedbackText}>{localized(state.lastFeedback, locale)}</span>
              </p>
            )}

            {state.step === "pick_fix" && (
              <div className={styles.fixes}>
                {displayedFixes.map((fix, idx) => (
                  <button
                    key={fix.id}
                    ref={idx === 0 ? firstFixRef : undefined}
                    type="button"
                    className={styles.fixBtn}
                    onClick={() => setState((prev) => pickBugFix(prev, currentCase, fix.id))}
                  >
                    {localized(fix.label, locale)}
                  </button>
                ))}
              </div>
            )}

            {state.step === "solved" && (
              <div className={styles.takeawayBox}>
                <p className={styles.takeawayLabel}>{bugHuntText(locale, "takeawayLabel")}</p>
                <p className={styles.takeawayText}>{localized(currentCase.takeaway, locale)}</p>
                <button
                  ref={nextBtnRef}
                  type="button"
                  className="button"
                  onClick={() => setState((prev) => nextBugCase(prev, cases.length))}
                >
                  {bugHuntText(locale, isLastCase ? "seeSummary" : "nextCase")}
                </button>
              </div>
            )}
          </section>
        )
      )}
    </Page>
  );
}
