"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { RoadmapDetail, RoadmapItem } from "@/features/roadmaps/roadmap-data";

export interface LessonPlace {
  week: number;
  /** Bài thứ mấy trong tuần, đếm từ 1. */
  index: number;
  count: number;
  /** Bài đứng ngay sau, có thể sang tuần khác. */
  next: RoadmapItem | null;
}

export function lessonPlace(roadmap: RoadmapDetail, itemId: string): LessonPlace | null {
  const lessons = roadmap.weeks.flatMap((week) => week.items);
  const week = roadmap.weeks.find(({ items }) => items.some((item) => item.id === itemId));
  if (!week) return null;
  return {
    week: week.position,
    index: week.items.findIndex((item) => item.id === itemId) + 1,
    count: week.items.length,
    next: lessons[lessons.findIndex((item) => item.id === itemId) + 1] ?? null,
  };
}

/** Chỗ của bài trong lộ trình. Chỉ để dẫn đường, nên tải hỏng thì trang vẫn dùng được như cũ. */
export function useLessonPlace(itemId: string, roadmapId: string | undefined): LessonPlace | null {
  const [place, setPlace] = useState<LessonPlace | null>(null);
  useEffect(() => {
    if (!roadmapId) return;
    let left = false;
    void callApi<RoadmapDetail>("GET", `roadmaps/${roadmapId}`, "vi").then((result) => {
      if (!left && result.ok) setPlace(lessonPlace(result.data, itemId));
    });
    return () => {
      left = true;
    };
  }, [itemId, roadmapId]);
  return place;
}
