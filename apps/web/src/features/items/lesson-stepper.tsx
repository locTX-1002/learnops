"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";
import { lessonText } from "./lesson-texts";
import styles from "./lesson-stepper.module.css";
import { prefersInstantScroll } from "./lesson-toc";

export type LessonStep = "lecture" | "practice" | "check" | "finish";

export const stepId = (step: LessonStep) => `step-${step}`;

/** Đưa bước vào đầu màn hình và đặt focus vào đó, để bàn phím và trình đọc màn hình đi tiếp từ đúng chỗ. */
function goToStep(step: LessonStep) {
  const target = document.getElementById(stepId(step));
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ behavior: prefersInstantScroll() ? "auto" : "smooth", block: "start" });
}

/** Các bước của bài, vẽ như một tuyến có ga dừng. Bấm vào ga là tới bước đó. */
export function LessonStepper({
  steps,
  onJump,
}: {
  steps: readonly { step: LessonStep; isDone: boolean }[];
  onJump: (step: LessonStep) => void;
}) {
  const { locale } = usePreferences();
  const current = steps.find(({ isDone }) => !isDone)?.step;
  return (
    <nav className={styles.line} aria-label={lessonText(locale, "steps")}>
      <ol>
        {steps.map(({ step, isDone }) => (
          <li key={step} data-done={isDone || undefined}>
            <a
              href={`#${stepId(step)}`}
              aria-current={step === current ? "step" : undefined}
              onClick={(event) => {
                event.preventDefault();
                onJump(step);
                goToStep(step);
              }}
            >
              <span className={styles.stop} aria-hidden="true" />
              {lessonText(locale, step)}
              {isDone && <span className="visually-hidden">, {lessonText(locale, "stepDone")}</span>}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
