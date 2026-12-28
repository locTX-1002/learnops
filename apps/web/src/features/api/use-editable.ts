"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { callApi, type ApiResult } from "./api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useUndo } from "@/features/undo/undo-provider";

/** Nhận bản mới nhất để lấy đúng số phiên bản. Trả null khi thứ cần sửa không còn. */
export type Change<TData, T> = (latest: TData) => Promise<ApiResult<T>> | null | undefined;

/** Dữ liệu một trang vừa xem vừa sửa: mọi lệnh sửa đi qua change, xong thì tải lại từ API. */
export function useEditable<TData>(path: string) {
  const { locale } = usePreferences();
  const { undoneCount } = useUndo();
  const [data, setData] = useState<TData | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const latest = useRef<TData | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef(true);
  const loadControllerRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadControllerRef.current?.abort();
    };
  }, []);

  const load = useCallback(async () => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;
    const seq = ++loadSeqRef.current;

    const result = await callApi<TData>("GET", path, localeRef.current, undefined, { signal: controller.signal });
    if (controller.signal.aborted || seq !== loadSeqRef.current || !mountedRef.current) return false;
    if (result.ok) {
      latest.current = result.data;
      // Vẽ xong ngay, để nơi gọi đặt được focus vào mục ở chỗ mới.
      flushSync(() => setData(result.data));
    } else {
      setProblem(result.problem);
    }
    return result.ok;
  }, [path]);

  useEffect(() => {
    void load();
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [load, undoneCount]);

  const reload = useCallback(async () => {
    if ((await load()) && mountedRef.current) setProblem(null);
  }, [load]);

  /**
   * Lệnh chạy lần lượt: gõ hai mục liên tiếp thì lệnh sau phải mang số phiên bản do lệnh trước tạo ra.
   * Xung đột thì không tự tải lại, để chữ đang gõ còn trên màn hình cho người dùng chép lại (BR-42).
   */
  const change = useCallback(
    <T,>(send: Change<TData, T>): Promise<T | null> => {
      const next = queue.current.then(async () => {
        const request = latest.current && send(latest.current);
        if (!request) return null;
        const result = await request;
        // Đã rời trang thì không vẽ nữa, nhưng vẫn trả kết quả để nơi gọi mời Hoàn tác.
        if (!mountedRef.current) return result.ok ? result.data : null;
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

  return { data, problem, reload, change };
}
