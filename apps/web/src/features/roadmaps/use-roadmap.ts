"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { callApi, type ApiResult } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useUndo } from "@/features/undo/undo-provider";
import type { RoadmapDetail } from "./roadmap-data";

/** Nhận bản mới nhất của lộ trình để lấy đúng số phiên bản. Trả null khi thứ cần sửa không còn. */
export type Change<T> = (latest: RoadmapDetail) => Promise<ApiResult<T>> | null | undefined;

export function useRoadmap(id: string) {
  const { locale } = usePreferences();
  const { undoneCount } = useUndo();
  const [roadmap, setRoadmap] = useState<RoadmapDetail | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const latest = useRef<RoadmapDetail | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const load = useCallback(async () => {
    const result = await callApi<RoadmapDetail>("GET", `roadmaps/${id}`, localeRef.current);
    if (result.ok) {
      latest.current = result.data;
      // Vẽ xong ngay, để nơi gọi đặt được focus vào mục ở chỗ mới.
      flushSync(() => setRoadmap(result.data));
    } else {
      setProblem(result.problem);
    }
    return result.ok;
  }, [id]);

  useEffect(() => {
    void load();
  }, [load, undoneCount]);

  const reload = useCallback(async () => {
    if (await load()) setProblem(null);
  }, [load]);

  /**
   * Lệnh chạy lần lượt: gõ hai mục liên tiếp thì lệnh sau phải mang số phiên bản do lệnh trước tạo ra.
   * Xung đột thì không tự tải lại, để chữ đang gõ còn trên màn hình cho người dùng chép lại (BR-42).
   */
  const change = useCallback(
    <T,>(send: Change<T>): Promise<T | null> => {
      const next = queue.current.then(async () => {
        const request = latest.current && send(latest.current);
        if (!request) return null;
        const result = await request;
        if (!result.ok) {
          setProblem(result.problem);
          return null;
        }
        setProblem(null);
        await load();
        return result.data;
      });
      queue.current = next;
      return next;
    },
    [load],
  );

  return { roadmap, problem, reload, change };
}
