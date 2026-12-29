"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { studyHref } from "./course-data";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary } from "./roadmap-data";

/** Nút đổi khóa ở đầu trang lộ trình, bài học và bài tập: hai chạm là tới bài nên học tiếp của khóa khác (UC-13). */
export function CourseSwitcher({ currentId }: { currentId: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const [courses, setCourses] = useState<RoadmapSummary[] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  async function refresh(): Promise<RoadmapSummary[] | null> {
    const result = await callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", locale);
    setProblem(result.ok ? null : result.problem);
    if (!result.ok) return null;
    const studying = result.data.items.filter(({ id, status }) => status === "studying" && id !== currentId);
    setCourses(studying);
    return studying;
  }

  /** Hỏi lại ngay lúc chọn: khóa có thể vừa bị xóa hoặc vừa học thêm ở nơi khác. */
  async function open(course: RoadmapSummary) {
    const latest = await refresh();
    if (!latest) return;
    const found = latest.find(({ id }) => id === course.id);
    if (found) router.push(studyHref(found));
    else setGone(course.title);
  }

  return (
    <div className="course-switcher">
      <ActionsMenu
        id="menu-courses"
        label={t("courses.switch")}
        text={t("courses.switch")}
        onOpen={() => {
          setGone(null);
          void refresh();
        }}
      >
        {!courses && !problem && <p role="status">{t("roadmap.loading")}</p>}
        {courses?.length === 0 && <p>{t("courses.noOther")}</p>}
        {courses?.map((course) => (
          <button key={course.id} type="button" onClick={() => void open(course)}>
            <strong>{course.title}</strong>
            <span>
              {course.percent ?? 0}%
              {course.nextStep && `. ${course.nextStep.title ?? t("homework.title")}`}
            </span>
          </button>
        ))}
        <Link href="/roadmaps">{t("courses.seeAll")}</Link>
      </ActionsMenu>
      {problem && <ProblemMessage problem={problem} />}
      {gone && (
        <p role="alert" className="form-message">
          {t("courses.gone", { name: gone })}
        </p>
      )}
    </div>
  );
}
