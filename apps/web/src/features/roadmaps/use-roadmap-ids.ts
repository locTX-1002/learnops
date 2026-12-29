"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { RoadmapSummary } from "./roadmap-data";

/** Mã của mọi lộ trình, kể cả khóa tạm dừng, để một khóa giữ một màu ở mọi trang. null là chưa tải xong; tải hỏng thì coi như không có. */
export function useRoadmapIds(): string[] | null {
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => {
    void callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", "vi").then((result) => {
      setIds(result.ok ? result.data.items.map((item) => item.id) : []);
    });
  }, []);
  return ids;
}
