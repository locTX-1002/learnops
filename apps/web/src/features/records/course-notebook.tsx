"use client";

import Link from "next/link";
import { useEffect, type ComponentProps, type ReactNode } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { CourseSwitch, tones } from "@/features/roadmaps/course-switch";
import { studyHref } from "@/features/roadmaps/course-data";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { useNotebookCourses, type Notebook } from "./notebook-data";
import { notebookText } from "./notebook-texts";
import styles from "./notebook.module.css";
import { useStillBelow } from "./use-still-below";

/** Phần Sổ tay app tự ghi cho một khóa. Trang Ghi chú và Nhật ký lỗi chỉ khác phần vẽ bên trong. */
export function CourseNotebook(props: {
  onPick: (courseId: string) => void;
  /** Gọi khi phần này đã hiện xong hoặc báo lỗi, tức là không đẩy nội dung bên dưới nữa. */
  onSettled: () => void;
  children: (notebook: Notebook, course: RoadmapSummary) => ReactNode;
}) {
  const ref = useStillBelow();
  return (
    <div ref={ref}>
      <Courses {...props} />
    </div>
  );
}

function Courses({ onPick, onSettled, children }: Parameters<typeof CourseNotebook>[0]) {
  const { locale } = usePreferences();
  const { courses, course, isReady, problem, reload } = useNotebookCourses();
  const isOver = problem !== null || (isReady && !course);
  useEffect(() => {
    if (isOver) onSettled();
  }, [isOver, onSettled]);

  if (problem) return <Failed problem={problem} onReload={() => void reload()} />;
  if (!isReady) return <Loading />;
  if (!course) {
    return (
      <div className={styles.blank}>
        <p>{notebookText(locale, "noCourse")}</p>
        <Link className="button" href="/roadmaps">
          {notebookText(locale, "seeCourses")}
        </Link>
      </div>
    );
  }
  return (
    <div className={`${styles.auto} ${tones}`}>
      <CourseSwitch courses={courses} current={course} label={notebookText(locale, "pickCourse")} onPick={onPick} />
      <div data-course={course.templateId ?? "own"} key={course.id}>
        <Body course={course} onSettled={onSettled}>{children}</Body>
      </div>
    </div>
  );
}

function Body({
  course,
  onSettled,
  children,
}: {
  course: RoadmapSummary;
  onSettled: () => void;
  children: (notebook: Notebook, course: RoadmapSummary) => ReactNode;
}) {
  const { data, problem, load } = useApiData<Notebook>(`roadmaps/${encodeURIComponent(course.id)}/notebook`);
  const isOver = data !== null || problem !== null;
  useEffect(() => {
    if (isOver) onSettled();
  }, [isOver, onSettled]);
  if (problem) return <Failed problem={problem} onReload={() => void load()} />;
  return data ? children(data, course) : <Loading />;
}

/** Khung đầu tiên nằm gối lên ảnh đầu trang, nên câu báo lỗi phải có nền riêng mới đọc được. */
function Failed(props: ComponentProps<typeof ProblemMessage>) {
  return (
    <div className={styles.blank}>
      <ProblemMessage {...props} />
    </div>
  );
}

function Loading() {
  const { locale } = usePreferences();
  return (
    <div className={styles.loading} role="status">
      <span className="visually-hidden">{notebookText(locale, "loading")}</span>
    </div>
  );
}

/** Chưa có gì để hiện: nói khi nào sẽ có và đưa luôn nút để đi tiếp. */
export function NotebookBlank({ text, href, action }: { text: string; href: string; action: string }) {
  return (
    <div className={styles.blank}>
      <p>{text}</p>
      <Link className="button" href={href}>
        {action}
      </Link>
    </div>
  );
}

export const continueCourse = (course: RoadmapSummary) => ({
  href: studyHref(course),
  label: course.nextStep ? ("learnOn" as const) : ("openCourse" as const),
});
