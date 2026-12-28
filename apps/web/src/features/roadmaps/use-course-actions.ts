"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useUndo } from "@/features/undo/undo-provider";
import { studyHref, type NextStep } from "./course-data";

interface Course {
  id: string;
  title: string;
  nextStep?: NextStep | null;
}

/** Lên tàu, tạm dừng, học tiếp, bắt đầu lại. Mỗi lúc một lệnh; khóa không còn thì báo và tải lại danh sách. */
export function useCourseActions(reload?: () => void) {
  const { locale } = usePreferences();
  const router = useRouter();
  const { offerUndoPause } = useUndo();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [running, setRunning] = useState<"board" | "other" | null>(null);
  // Bấm đúp tới trước khi React vẽ lại, nên state chưa kịp chặn lần bấm thứ hai (TC-158).
  const busy = useRef(false);

  function release() {
    busy.current = false;
    setRunning(null);
  }

  async function run(kind: "board" | "other", path: string, body: object | undefined, onDone: (id: string) => void) {
    if (busy.current) return;
    busy.current = true;
    setRunning(kind);
    setProblem(null);
    const result = await callApi<{ id: string }>("POST", path, locale, body);
    // Xong thì vẫn khóa tới khi trang chuyển, vì lần bấm thứ hai có thể tới sau câu trả lời của máy chủ.
    if (result.ok) return onDone(result.data.id);
    release();
    setProblem(result.problem);
    if (result.problem.code === "not_found") reload?.();
  }

  const open = (id: string) => router.push(`/roadmaps/${id}`);
  return {
    problem,
    boarding: running === "board",
    busy: running !== null,
    board: (templateId: string) => run("board", "roadmaps/from-template", { templateId }, open),
    restart: (course: Course) => run("other", `roadmaps/${course.id}/restart`, undefined, open),
    resume: (course: Course) =>
      run("other", `roadmaps/${course.id}/resume`, undefined, () => router.push(studyHref(course))),
    pause: (course: Course) =>
      run("other", `roadmaps/${course.id}/pause`, undefined, (id) => {
        release();
        offerUndoPause(course.title, id);
        reload?.();
      }),
  };
}
