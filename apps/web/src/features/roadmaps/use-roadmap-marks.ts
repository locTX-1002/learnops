"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { RoadmapSummary } from "./roadmap-data";

export type RoadmapMark = Pick<RoadmapSummary, "id" | "templateId">;

/** Mã và khóa mẫu của mọi lộ trình, kể cả khóa tạm dừng, để một khóa giữ một màu ở mọi trang. null là chưa tải xong; tải hỏng thì coi như không có. */
export function useRoadmapMarks(): RoadmapMark[] | null {
  const [marks, setMarks] = useState<RoadmapMark[] | null>(null);
  useEffect(() => {
    void callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", "vi").then((result) => {
      setMarks(result.ok ? result.data.items : []);
    });
  }, []);
  return marks;
}
