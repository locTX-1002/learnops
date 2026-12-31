"use client";

import { useState } from "react";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { CheckQuestion } from "./lesson-guide";
import styles from "./lesson-practice.module.css";
import { stepId } from "./lesson-stepper";
import { lessonText } from "./lesson-texts";

type Mark = "right" | "review";

/** Bước kiểm tra nhanh: tự trả lời, xem đáp án rồi tự chấm. App không lưu câu trả lời. */
export function LessonCheck({
  questions,
  onStart,
  onComplete,
}: {
  questions: readonly CheckQuestion[];
  onStart: () => void;
  onComplete: () => void;
}) {
  const { locale } = usePreferences();
  const [marks, setMarks] = useState<Readonly<Record<number, Mark>>>({});
  const total = questions.length;
  const count = Object.values(marks).filter((mark) => mark === "right").length;

  function grade(index: number, mark: Mark) {
    const next = { ...marks, [index]: mark };
    setMarks(next);
    onStart();
    if (Object.keys(next).length === total) onComplete();
  }

  return (
    <section id={stepId("check")} tabIndex={-1} className={styles.step} aria-labelledby="check-title">
      <h2 id="check-title">{lessonText(locale, "check")}</h2>
      <p>{lessonText(locale, "checkIntro")}</p>
      <ol className={styles.questions}>
        {questions.map((question, index) => (
          <Question
            key={index}
            number={index + 1}
            {...question}
            mark={marks[index]}
            onGrade={(mark) => grade(index, mark)}
          />
        ))}
      </ol>
      <p role="status">
        {Object.keys(marks).length === total &&
          `${lessonText(locale, "checkResult", { count, total })} ${lessonText(locale, count === total ? "checkAllRight" : "checkReview")}`}
      </p>
    </section>
  );
}

function Question({
  number,
  question,
  answer,
  mark,
  onGrade,
}: CheckQuestion & { number: number; mark: Mark | undefined; onGrade: (mark: Mark) => void }) {
  const { locale } = usePreferences();
  return (
    <li>
      <Markdown source={question} />
      <div className={styles.field}>
        <input
          aria-label={lessonText(locale, "yourAnswer", { number })}
          placeholder={lessonText(locale, "yourAnswerHint")}
          autoComplete="off"
        />
      </div>
      <details className={styles.answer}>
        <summary>
          {lessonText(locale, "showAnswer")}
          <span className="visually-hidden"> {number}</span>
        </summary>
        <Markdown source={answer} />
        <div className={styles.modes} role="group" aria-label={lessonText(locale, "gradeFor", { number })}>
          <button type="button" aria-pressed={mark === "right"} onClick={() => onGrade("right")}>
            {lessonText(locale, "gotIt")}
          </button>
          <button type="button" aria-pressed={mark === "review"} onClick={() => onGrade("review")}>
            {lessonText(locale, "review")}
          </button>
        </div>
      </details>
    </li>
  );
}
