"use client";

import styles from "./lesson-stepper.module.css";

export interface LessonStepState {
  id: "lecture" | "practice" | "check" | "finish";
  label: string;
  href: string;
  done: boolean;
  active: boolean;
}

export function LessonStepper({
  locale,
  status,
  hasPractice,
  hasQuickCheck,
  lectureSeen,
  practiceDone,
  checkDone,
  onStart,
  onJump,
}: {
  locale: "vi" | "en";
  status: "todo" | "in_progress" | "done";
  hasPractice: boolean;
  hasQuickCheck: boolean;
  lectureSeen: boolean;
  practiceDone: boolean;
  checkDone: boolean;
  onStart: () => void;
  onJump: (stepId: LessonStepState["id"]) => void;
}) {
  const isDone = status === "done";
  const steps: LessonStepState[] = [
    {
      id: "lecture",
      label: locale === "vi" ? "Bài giảng" : "Lecture",
      href: "#step-lecture",
      done: isDone || lectureSeen,
      active: !isDone && status === "todo",
    },
    ...(hasPractice
      ? [
          {
            id: "practice" as const,
            label: locale === "vi" ? "Thực hành" : "Practice",
            href: "#step-practice",
            done: isDone || practiceDone,
            active: !isDone && status === "in_progress" && !practiceDone,
          },
        ]
      : []),
    ...(hasQuickCheck
      ? [
          {
            id: "check" as const,
            label: locale === "vi" ? "Kiểm tra" : "Quick check",
            href: "#step-check",
            done: isDone || checkDone,
            active: !isDone && status === "in_progress" && (!hasPractice || practiceDone) && !checkDone,
          },
        ]
      : []),
    {
      id: "finish",
      label: locale === "vi" ? "Hoàn thành" : "Complete",
      href: "#step-finish",
      done: isDone,
      active: !isDone && status === "in_progress" && (hasQuickCheck ? checkDone : !hasPractice || practiceDone),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <section
      className={styles.wrap}
      aria-label={locale === "vi" ? "Tiến trình học bài này" : "Lesson progress steps"}
    >
      <div className={styles.top}>
        <div className={styles.meta}>
          <span className={styles.eyebrow}>
            {locale === "vi" ? "LỘ TRÌNH BÀI HỌC" : "GUIDED LESSON"}
          </span>
          <span className={styles.count}>
            {locale === "vi"
              ? `${completedCount}/${steps.length} chặng xong`
              : `${completedCount}/${steps.length} steps done`}
          </span>
        </div>
        {status === "todo" && (
          <button type="button" className={`button ${styles.startBtn}`} onClick={onStart}>
            {locale === "vi" ? "Bắt đầu bài học" : "Start lesson"}
          </button>
        )}
        {status === "in_progress" && (
          <span className={styles.statusChip} data-tone="active">
            {locale === "vi" ? "Đang học" : "In progress"}
          </span>
        )}
        {status === "done" && (
          <span className={styles.statusChip} data-tone="done">
            {locale === "vi" ? "Đã hoàn thành" : "Completed"}
          </span>
        )}
      </div>

      <ol className={styles.track}>
        {steps.map((step, idx) => (
          <li key={step.id} className={styles.item}>
            <button
              type="button"
              className={styles.stepBtn}
              data-done={step.done || undefined}
              data-active={step.active || undefined}
              onClick={() => onJump(step.id)}
            >
              <span className={styles.num} aria-hidden="true">
                {step.done ? "✓" : idx + 1}
              </span>
              <span className={styles.label}>{step.label}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
