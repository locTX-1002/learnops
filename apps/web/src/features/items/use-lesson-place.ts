"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { isHomeworkDue } from "@/features/homeworks/homework-data";
import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import type { ItemPlace } from "./item-detail";

export interface LessonPlace {
  week: number;
  /** Bài thứ mấy trong tuần, đếm từ 1. */
  index: number;
  count: number;
  /** Bài đứng ngay sau, có thể sang tuần khác. */
  next: { id: string; title: string } | null;
  /** Bài tập chưa nộp của tuần, khi đây là bài cuối tuần. Tuần sau còn đóng nên phải làm nó trước. */
  homeworkId: string | null;
}

export function placeFromDetail(detailPlace: ItemPlace | null | undefined): LessonPlace | null {
  if (!detailPlace) return null;
  return {
    week: detailPlace.weekPosition,
    index: detailPlace.itemIndex,
    count: detailPlace.weekItemCount,
    next: detailPlace.nextItemId ? { id: detailPlace.nextItemId, title: detailPlace.nextItemTitle ?? "" } : null,
    homeworkId: detailPlace.weekHomeworkId,
  };
}

export function lessonPlace(roadmap: RoadmapDetail, itemId: string): LessonPlace | null {
  const lessons = roadmap.weeks.flatMap((week) => week.items);
  const week = roadmap.weeks.find(({ items }) => items.some((item) => item.id === itemId));
  if (!week) return null;
  const index = week.items.findIndex((item) => item.id === itemId) + 1;
  return {
    week: week.position,
    index,
    count: week.items.length,
    next: lessons[lessons.findIndex((item) => item.id === itemId) + 1] ?? null,
    homeworkId: index === week.items.length && isHomeworkDue(week) ? week.homework!.id : null,
  };
}

/** Chỗ của bài trong lộ trình. API đã gửi sẵn `place` thì dùng ngay, không tải thừa cả lộ trình. */
export function useLessonPlace(
  itemId: string,
  roadmapId: string | undefined,
  serverPlace?: ItemPlace | null,
): LessonPlace | null {
  const [fallbackPlace, setFallbackPlace] = useState<LessonPlace | null>(null);
  const hasServerPlace = serverPlace !== undefined;

  useEffect(() => {
    if (hasServerPlace || !roadmapId) return;
    const controller = new AbortController();
    void callApi<RoadmapDetail>("GET", `roadmaps/${roadmapId}`, "vi", undefined, { signal: controller.signal }).then(
      (result) => {
        if (!controller.signal.aborted && result.ok) setFallbackPlace(lessonPlace(result.data, itemId));
      },
    );
    return () => {
      controller.abort();
    };
  }, [hasServerPlace, itemId, roadmapId]);

  return hasServerPlace ? placeFromDetail(serverPlace) : fallbackPlace;
}
