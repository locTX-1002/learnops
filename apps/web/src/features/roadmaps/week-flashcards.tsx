"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { callApi } from "@/features/api/api-client";
import type { ItemDetail } from "@/features/items/item-detail";
import { hasVoice, speakWord, stopSpeaking, watchVoices } from "@/features/play/word-voice";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapWeek } from "./roadmap-data";
import {
  checkTypedAnswer,
  extractWeekFlashcards,
  type FlashcardKind,
  type TypedAnswerResult,
  type WeekFlashcard,
} from "./week-flashcard-extractor";
import styles from "./week-flashcards.module.css";

interface QueueEntry {
  card: WeekFlashcard;
  requeued: boolean;
}

const FETCH_CONCURRENCY = 4;

const KIND_KEY: Record<FlashcardKind, "weekCards.kindVocab" | "weekCards.kindCheck" | "weekCards.kindCheckpoint" | "weekCards.kindSummary"> = {
  vocab: "weekCards.kindVocab",
  check: "weekCards.kindCheck",
  checkpoint: "weekCards.kindCheckpoint",
  summary: "weekCards.kindSummary",
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "BUTTON" || target.tagName === "A" || Boolean(target.closest("button, a"));
}

async function fetchWeekLessons(
  week: RoadmapWeek,
  locale: "vi" | "en",
  signal: AbortSignal,
): Promise<{ lessons: { id: string; title: string; descriptionMd: string | null }[]; hadError: boolean; fetchedAny: boolean }> {
  const results: { id: string; title: string; descriptionMd: string | null }[] = [];
  let hadError = false;
  let fetchedAny = false;
  let cursor = 0;

  async function worker() {
    while (cursor < week.items.length && !signal.aborted) {
      const idx = cursor;
      cursor += 1;
      const item = week.items[idx]!;
      const res = await callApi<ItemDetail>("GET", `items/${item.id}`, locale, undefined, { signal });
      if (signal.aborted) return;
      if (res.ok) {
        fetchedAny = true;
        results[idx] = {
          id: res.data.id,
          title: res.data.title || item.title,
          descriptionMd: res.data.descriptionMd,
        };
      } else {
        hadError = true;
      }
    }
  }

  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, week.items.length) }, () => worker());
  await Promise.all(workers);

  return {
    lessons: results.filter((entry): entry is { id: string; title: string; descriptionMd: string | null } => Boolean(entry)),
    hadError,
    fetchedAny,
  };
}

function shuffleCards(cards: readonly WeekFlashcard[]): QueueEntry[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.map((card) => ({ card, requeued: false }));
}

function SpeakerGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

export function WeekFlashcardsTrigger({ week }: { week: RoadmapWeek }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);

  if (week.items.length === 0) return null;

  return (
    <>
      <div className={styles.triggerRow}>
        <button type="button" className={styles.triggerBtn} onClick={() => setOpen(true)}>
          {t("weekCards.open", { position: week.position })}
        </button>
      </div>
      {open && <WeekFlashcardsDialog week={week} onClose={() => setOpen(false)} />}
    </>
  );
}

function WeekFlashcardsDialog({ week, onClose }: { week: RoadmapWeek; onClose: () => void }) {
  const { t, locale } = usePreferences();
  const titleId = useId();
  const inputId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const [loadNonce, setLoadNonce] = useState(0);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [cards, setCards] = useState<WeekFlashcard[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());
  const [retries, setRetries] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const [typingMode, setTypingMode] = useState(false);
  const [typedValue, setTypedValue] = useState("");
  const [feedback, setFeedback] = useState<TypedAnswerResult | null>(null);
  const [speechUnavailable, setSpeechUnavailable] = useState(false);
  const [partialError, setPartialError] = useState(false);

  const current = queue[0] ?? null;
  const currentLang = current?.card.voice?.lang ?? "";
  const voiceReady = useSyncExternalStore(
    watchVoices,
    () => (currentLang ? hasVoice(currentLang) : false),
    () => false,
  );

  const resetCardState = useCallback(() => {
    stopSpeaking();
    setFlipped(false);
    setHintOpen(false);
    setTypedValue("");
    setFeedback(null);
    setSpeechUnavailable(false);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      stopSpeaking();
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;

    void fetchWeekLessons(week, locale, controller.signal).then(({ lessons, hadError, fetchedAny }) => {
      if (controller.signal.aborted || reqId !== requestIdRef.current) return;
      if (!fetchedAny && hadError) {
        setStatus("error");
        return;
      }
      const extracted = extractWeekFlashcards(lessons);
      setPartialError(hadError);
      setCards(extracted);
      setQueue(extracted.map((card) => ({ card, requeued: false })));
      setMasteredIds(new Set());
      setRetries(0);
      resetCardState();
      setStatus("ready");
    });

    return () => {
      controller.abort();
      stopSpeaking();
    };
  }, [week, locale, loadNonce, resetCardState]);

  const retryLoad = () => {
    setStatus("loading");
    setPartialError(false);
    setLoadNonce((n) => n + 1);
  };

  const markForgot = useCallback(() => {
    if (!current || !flipped) return;
    setRetries((count) => count + 1);
    setQueue((prev) => {
      if (prev.length === 0) return prev;
      const [head, ...rest] = prev;
      return [...rest, { card: head!.card, requeued: true }];
    });
    resetCardState();
  }, [current, flipped, resetCardState]);

  const markRemembered = useCallback(() => {
    if (!current || !flipped) return;
    setMasteredIds((prev) => {
      const next = new Set(prev);
      next.add(current.card.id);
      return next;
    });
    setQueue((prev) => prev.slice(1));
    resetCardState();
  }, [current, flipped, resetCardState]);

  const stepQueue = useCallback(
    (direction: 1 | -1) => {
      if (queue.length < 2) return;
      setQueue((prev) => {
        if (prev.length < 2) return prev;
        if (direction === 1) return [...prev.slice(1), prev[0]!];
        return [prev[prev.length - 1]!, ...prev.slice(0, prev.length - 1)];
      });
      resetCardState();
    },
    [queue.length, resetCardState],
  );

  const restartDeck = useCallback(
    (shouldShuffle: boolean) => {
      setQueue(shouldShuffle ? shuffleCards(cards) : cards.map((card) => ({ card, requeued: false })));
      setMasteredIds(new Set());
      setRetries(0);
      resetCardState();
    },
    [cards, resetCardState],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (status !== "ready" || !current) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      if (event.code === "Space" || event.key === " " || event.key === "Enter") {
        if (isInteractiveTarget(event.target)) return;
        event.preventDefault();
        setFlipped((value) => !value);
        return;
      }

      if (flipped && (event.key === "ArrowLeft" || event.key === "1")) {
        event.preventDefault();
        markForgot();
        return;
      }
      if (flipped && (event.key === "ArrowRight" || event.key === "2")) {
        event.preventDefault();
        markRemembered();
        return;
      }
      if (!flipped && event.key === "ArrowLeft") {
        event.preventDefault();
        stepQueue(-1);
        return;
      }
      if (!flipped && event.key === "ArrowRight") {
        event.preventDefault();
        stepQueue(1);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [status, current, flipped, markForgot, markRemembered, stepQueue]);

  useEffect(() => {
    if (typingMode && status === "ready" && current && !flipped) {
      inputRef.current?.focus();
    }
  }, [typingMode, status, current, flipped]);

  const handleCheckAnswer = (event: React.FormEvent) => {
    event.preventDefault();
    if (!current || !typedValue.trim()) return;
    setFeedback(checkTypedAnswer(typedValue, current.card));
    setFlipped(true);
  };

  const handleSpeak = (event: React.MouseEvent) => {
    event.stopPropagation();
    const voice = current?.card.voice;
    if (!voice) return;
    const started = speakWord(voice.text, voice.lang, () => setSpeechUnavailable(true));
    if (!started) setSpeechUnavailable(true);
    else setSpeechUnavailable(false);
  };

  const totalCount = cards.length;
  const masteredCount = masteredIds.size;
  const deckComplete = status === "ready" && totalCount > 0 && queue.length === 0;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        stopSpeaking();
        onClose();
      }}
      onClose={() => {
        stopSpeaking();
        onClose();
      }}
    >
      <div className={styles.shell}>
        <header className={styles.header}>
          <div className={styles.titleGroup}>
            <h2 id={titleId} className={styles.title}>
              {t("weekCards.title", { position: week.position })}
            </h2>
            {status === "ready" && totalCount > 0 && (
              <p className={styles.counter}>
                {t("weekCards.progress", { done: masteredCount, total: totalCount })}
              </p>
            )}
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label={t("weekCards.close")}>
            {t("weekCards.close")}
          </button>
        </header>

        {status === "ready" && totalCount > 0 && (
          <progress
            className={styles.progress}
            value={masteredCount}
            max={totalCount}
            aria-label={t("weekCards.progress", { done: masteredCount, total: totalCount })}
          />
        )}

        {status === "loading" && (
          <div className={styles.stateBox} role="status">
            <p>{t("weekCards.loading")}</p>
          </div>
        )}

        {status === "error" && (
          <div className={styles.stateBox} role="alert">
            <p>{t("weekCards.loadFailed")}</p>
            <button type="button" className="button" onClick={retryLoad}>
              {t("weekCards.retry")}
            </button>
          </div>
        )}

        {status === "ready" && totalCount === 0 && (
          <div className={styles.stateBox}>
            <p>{t("weekCards.empty")}</p>
            <Link href="/review" className="button" onClick={onClose}>
              {t("weekCards.openReview")}
            </Link>
          </div>
        )}

        {deckComplete && (
          <section className={styles.summaryBox} aria-live="polite">
            <h3 className={styles.title}>{t("weekCards.doneTitle")}</h3>
            <p className={styles.counter}>{t("weekCards.doneBody", { total: totalCount })}</p>
            <div className={styles.summaryStats}>
              <div className={styles.statCard}>
                <span className={styles.statVal}>{masteredCount}</span>
                <span className={styles.statLbl}>{t("weekCards.statMastered")}</span>
              </div>
              <div className={styles.statCard}>
                <span className={styles.statVal}>{retries}</span>
                <span className={styles.statLbl}>{t("weekCards.statRetries")}</span>
              </div>
            </div>
            <p className={styles.counter}>{t("weekCards.sessionNotice")}</p>
            <div className={styles.toolbarActions}>
              <button type="button" className="button" onClick={() => restartDeck(false)}>
                {t("weekCards.restart")}
              </button>
              <button type="button" className={styles.secondaryBtn} onClick={() => restartDeck(true)}>
                {t("weekCards.shuffle")}
              </button>
              <Link href="/review" className={styles.secondaryBtn} onClick={onClose}>
                {t("weekCards.openReview")}
              </Link>
            </div>
          </section>
        )}

        {status === "ready" && current && (
          <>
            {partialError && (
              <p role="status" className={styles.counter}>
                {t("weekCards.partialNotice")}
              </p>
            )}

            <div className={styles.toolbar}>
              <button
                type="button"
                className={styles.modeBtn}
                aria-pressed={typingMode}
                onClick={() => {
                  setTypingMode((on) => !on);
                  setFeedback(null);
                }}
              >
                {t("weekCards.typeToggle")}
              </button>
              <div className={styles.toolbarActions}>
                <button type="button" className={styles.secondaryBtn} onClick={() => restartDeck(true)}>
                  {t("weekCards.shuffle")}
                </button>
                <span className={styles.counter} aria-live="polite">
                  {t("weekCards.remaining", { count: queue.length })}
                </span>
              </div>
            </div>

            <div className={styles.scene}>
              <div
                className={styles.card}
                data-flipped={flipped ? "true" : "false"}
                data-requeue={current.requeued ? "true" : "false"}
                onClick={(event) => {
                  if (isInteractiveTarget(event.target)) return;
                  setFlipped((value) => !value);
                }}
              >
                <div className={`${styles.face} ${styles.faceFront}`} aria-hidden={flipped}>
                  <div className={styles.faceTop}>
                    <div className={styles.badges}>
                      <span className={styles.badge}>{t(KIND_KEY[current.card.kind])}</span>
                      {current.requeued && (
                        <span className={`${styles.badge} ${styles.requeueBadge}`}>
                          {t("weekCards.requeuedBadge")}
                        </span>
                      )}
                    </div>
                    {current.card.voice && (voiceReady || speechUnavailable) && (
                      <button
                        type="button"
                        className={styles.audioBtn}
                        onClick={handleSpeak}
                        aria-label={t("weekCards.listen")}
                        disabled={speechUnavailable}
                        tabIndex={flipped ? -1 : undefined}
                      >
                        <SpeakerGlyph />
                        <span>{t(speechUnavailable ? "weekCards.noVoice" : "weekCards.listen")}</span>
                      </button>
                    )}
                  </div>

                  <div className={styles.faceBody}>
                    <p className={styles.faceLabel}>{t("weekCards.frontLabel")}</p>
                    <p className={styles.promptText}>{current.card.front}</p>
                    {current.card.hint && (
                      hintOpen ? (
                        <p className={styles.hintBox}>{current.card.hint}</p>
                      ) : (
                        <button
                          type="button"
                          className={styles.hintToggle}
                          tabIndex={flipped ? -1 : undefined}
                          onClick={(event) => {
                            event.stopPropagation();
                            setHintOpen(true);
                          }}
                        >
                          {t("weekCards.showHint")}
                        </button>
                      )
                    )}
                  </div>

                  <div className={styles.faceFoot}>
                    <span className={styles.sourceTitle}>{current.card.itemTitle}</span>
                    <span>{t("weekCards.tapFlip")}</span>
                  </div>
                </div>

                <div className={`${styles.face} ${styles.faceBack}`} aria-hidden={!flipped}>
                  <div className={styles.faceTop}>
                    <div className={styles.badges}>
                      <span className={styles.badge}>{t("weekCards.backLabel")}</span>
                      <span className={styles.badge}>{t(KIND_KEY[current.card.kind])}</span>
                    </div>
                    {current.card.voice && voiceReady && !speechUnavailable && (
                      <button
                        type="button"
                        className={styles.audioBtn}
                        onClick={handleSpeak}
                        aria-label={t("weekCards.listen")}
                        tabIndex={!flipped ? -1 : undefined}
                      >
                        <SpeakerGlyph />
                        <span>{t("weekCards.listen")}</span>
                      </button>
                    )}
                  </div>

                  <div className={styles.faceBody}>
                    <p className={styles.faceLabel}>{t("weekCards.backLabel")}</p>
                    <p className={styles.answerText}>{current.card.back}</p>
                    {current.card.hint && <p className={styles.hintBox}>{current.card.hint}</p>}
                  </div>

                  <div className={styles.faceFoot}>
                    <span className={styles.sourceTitle}>{current.card.itemTitle}</span>
                    <Link
                      href={`/items/${current.card.itemId}`}
                      className={styles.lessonLink}
                      tabIndex={!flipped ? -1 : undefined}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {t("weekCards.openLesson")}
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {typingMode && (
              <form className={styles.typeForm} onSubmit={handleCheckAnswer}>
                <label htmlFor={inputId} className={styles.typeLabel}>
                  {t(current.card.exactMatch ? "weekCards.typeLabelCjk" : "weekCards.typeLabel")}
                </label>
                <div className={styles.typeRow}>
                  <input
                    id={inputId}
                    ref={inputRef}
                    type="text"
                    autoComplete="off"
                    className={styles.typeInput}
                    value={typedValue}
                    placeholder={t("weekCards.typePlaceholder")}
                    onChange={(event) => setTypedValue(event.target.value)}
                  />
                  <button type="submit" className="button" disabled={!typedValue.trim()}>
                    {t("weekCards.checkAnswer")}
                  </button>
                </div>
                {feedback && (
                  <p role="status" className={styles.feedback} data-match={feedback.match}>
                    {feedback.match === "exact"
                      ? t("weekCards.feedbackExact")
                      : feedback.match === "near"
                        ? t("weekCards.feedbackNear", { expected: feedback.expected })
                        : t("weekCards.feedbackMiss", { expected: feedback.expected })}
                  </p>
                )}
              </form>
            )}

            <div className={styles.controls}>
              {!flipped ? (
                <div className={styles.navRow}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={queue.length < 2}
                    onClick={() => stepQueue(-1)}
                  >
                    {t("weekCards.prev")}
                  </button>
                  <button type="button" className="button" onClick={() => setFlipped(true)}>
                    {t("weekCards.flip")}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={queue.length < 2}
                    onClick={() => stepQueue(1)}
                  >
                    {t("weekCards.next")}
                  </button>
                </div>
              ) : (
                <div className={styles.rateRow}>
                  <button type="button" className={styles.rateAgain} onClick={markForgot}>
                    {t("weekCards.forgot")}
                  </button>
                  <button type="button" className={styles.rateGood} onClick={markRemembered}>
                    {t("weekCards.remembered")}
                  </button>
                </div>
              )}
              <p className={styles.keyHint}>
                {t(flipped ? "weekCards.keyHintBack" : "weekCards.keyHintFront")}
              </p>
            </div>
          </>
        )}

        <footer className={styles.footer}>
          <span>{t("weekCards.sessionNotice")}</span>
          <Link href="/review" className={styles.reviewLink} onClick={onClose}>
            {t("weekCards.openReview")}
          </Link>
        </footer>
      </div>
    </dialog>
  );
}
