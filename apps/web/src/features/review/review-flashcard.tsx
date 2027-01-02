"use client";

import { useRef, useState, type PointerEvent, type RefObject } from "react";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { formatReviewInterval, type ReviewCard, type ReviewRating, type SessionCard } from "./review-data";
import styles from "./review-flashcard.module.css";
import { reviewText, type ReviewTextKey } from "./review-texts";

type Grade = readonly [rating: ReviewRating, label: ReviewTextKey, preview: keyof ReviewCard["previewIntervals"]];
const GRADES: readonly Grade[] = [
  [1, "rateAgain", "again"],
  [2, "rateHard", "hard"],
  [3, "rateGood", "good"],
  [4, "rateEasy", "easy"],
];
/** Kéo ngắn hơn mức này là lỡ tay, thẻ trở về chỗ cũ. */
const SWIPE_PX = 90;

interface ReviewFlashcardProps {
  session: SessionCard;
  sourceLabel: string;
  stateLabel: string;
  position: number;
  total: number;
  revealed: boolean;
  submitting: boolean;
  gradeError: string | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
  answerRef: RefObject<HTMLDivElement | null>;
  gradeErrorRef: RefObject<HTMLParagraphElement | null>;
  onReveal: () => void;
  onGrade: (rating: ReviewRating) => void;
  onRetryDone: () => void;
  onRetryAgain: () => void;
}

/** Thẻ hai mặt: chạm để lật, lật rồi thì vuốt phải là nhớ, vuốt trái là quên. */
export function ReviewFlashcard({
  session: { card, localRetry },
  sourceLabel,
  stateLabel,
  position,
  total,
  revealed,
  submitting,
  gradeError,
  titleRef,
  answerRef,
  gradeErrorRef,
  onReveal,
  onGrade,
  onRetryDone,
  onRetryAgain,
}: ReviewFlashcardProps) {
  const { locale } = usePreferences();
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; isSwipe: boolean } | null>(null);
  const [lean, setLean] = useState<"good" | "again" | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const canSwipe = revealed && !localRetry && !submitting;

  function rest() {
    dragRef.current = null;
    setLean(null);
    cardRef.current?.style.removeProperty("--drag");
  }
  function onPointerDown(event: PointerEvent) {
    // Chuột còn cần để bôi đen chữ trong đáp án, nên chỉ vuốt bằng ngón tay hoặc bút.
    if (canSwipe && event.pointerType !== "mouse") dragRef.current = { x: event.clientX, y: event.clientY, isSwipe: false };
  }
  function onPointerMove(event: PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    if (!drag.isSwipe) {
      if (Math.abs(dx) < 10) return;
      if (Math.abs(event.clientY - drag.y) > Math.abs(dx)) return rest();
      drag.isSwipe = true;
      cardRef.current!.setPointerCapture(event.pointerId);
    }
    cardRef.current!.style.setProperty("--drag", `${dx}px`);
    setLean(dx > SWIPE_PX ? "good" : dx < -SWIPE_PX ? "again" : null);
  }
  function onPointerUp() {
    const choice = lean;
    rest();
    if (choice) onGrade(choice === "good" ? 3 : 1);
  }

  return (
    <article className={styles.wrap} aria-labelledby="review-card-title">
      <div
        ref={cardRef}
        className={styles.card}
        data-side={revealed ? "back" : "front"}
        data-retry={localRetry || undefined}
        data-lean={lean ?? undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={rest}
      >
        <div className={styles.head}>
          <div>
            <h2 id="review-card-title" ref={titleRef} tabIndex={-1}>
              {card.title}
            </h2>
            <p>
              {sourceLabel}, {stateLabel.charAt(0).toLocaleLowerCase(locale) + stateLabel.slice(1)}
              {card.contextTitle && card.contextTitle !== card.title && `. ${reviewText(locale, "contextPrefix")}: ${card.contextTitle}`}
            </p>
          </div>
          <p className={styles.count}>
            <span className="visually-hidden">{reviewText(locale, "cardProgress", { current: position, total })}</span>
            <span aria-hidden="true">{`${position}/${total}`}</span>
          </p>
        </div>

        <div className={revealed ? styles.asked : styles.prompt}>
          <Markdown source={card.prompt} />
        </div>

        {revealed ? (
          <div ref={answerRef} tabIndex={-1} className={styles.answer}>
            {typed.trim() && (
              <p className={styles.typed}>
                <span>{reviewText(locale, "yourAnswer")}</span> <span>{typed.trim()}</span>
              </p>
            )}
            <span className={styles.label}>{reviewText(locale, "answerLabel")}</span>
            <Markdown source={card.answer} />
          </div>
        ) : typing ? (
          <input
            className={styles.input}
            autoFocus
            maxLength={500}
            autoComplete="off"
            aria-label={reviewText(locale, "yourAnswer")}
            placeholder={reviewText(locale, "yourAnswerHint")}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              // Enter khi bộ gõ tiếng Việt, Trung, Nhật đang ghép chữ là để chọn chữ, không phải lật thẻ.
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              onReveal();
            }}
          />
        ) : null}

        {/* Cả mặt thẻ là chỗ bấm; nút thật nằm trong để bàn phím và trình đọc màn hình dùng được. */}
        {!revealed && (
          <button type="button" className={styles.flip} onClick={onReveal}>
            {reviewText(locale, "revealAnswer")}
          </button>
        )}
      </div>

      {!revealed ? (
        <p className={styles.below}>
          {!typing && (
            <button type="button" className="text-link" onClick={() => setTyping(true)}>
              {reviewText(locale, "typeInstead")}
            </button>
          )}
          <span className={styles.keys}>{reviewText(locale, "revealHint")}</span>
        </p>
      ) : localRetry ? (
        <div className={styles.retry}>
          <button type="button" className="button" onClick={onRetryDone}>
            {reviewText(locale, "retryDone")}
          </button>
          <button type="button" className={styles.again} onClick={onRetryAgain}>
            {reviewText(locale, "retryAgain")}
          </button>
          <span>{reviewText(locale, "retryDoneHint")}</span>
        </div>
      ) : (
        <div className={styles.grading}>
          {/* Câu báo hỏng thay chỗ câu hỏi: thêm dòng mới thì hàng nút xê dịch, bấm lại đúng chỗ cũ lại trúng mức khác. */}
          {gradeError ? (
            <p ref={gradeErrorRef} role="alert" className={styles.error}>
              {gradeError}
            </p>
          ) : (
            <h3>{reviewText(locale, "gradeTitle")}</h3>
          )}
          <div className={styles.grades} role="group" aria-label={reviewText(locale, "gradeTitle")}>
            {GRADES.map(([rating, label, preview]) => (
              <button key={rating} type="button" data-rating={rating} disabled={submitting} onClick={() => onGrade(rating)}>
                <kbd>{rating}</kbd>
                <strong>{reviewText(locale, label)}</strong>
                <span>
                  {submitting ? (
                    reviewText(locale, "saving")
                  ) : (
                    <>
                      <span className={styles.lead}>{reviewText(locale, "seeAgain")} </span>
                      {formatReviewInterval(card.previewIntervals[preview], locale)}
                    </>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
