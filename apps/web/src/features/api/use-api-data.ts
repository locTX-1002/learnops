"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { callApi } from "./api-client";

/** Tải dữ liệu chỉ đọc của một trang. Đổi ngôn ngữ hoặc refreshKey thì tải lại. */
export function useApiData<T>(path: string, refreshKey = 0) {
  const { locale } = usePreferences();
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const mountedRef = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    return callApi<T>("GET", path, locale, undefined, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted || seq !== requestSeqRef.current || !mountedRef.current) return;
      if (result.ok) setData(result.data);
      setProblem(result.ok ? null : result.problem);
    });
  }, [path, locale]);

  useEffect(() => {
    void load();
    return () => {
      controllerRef.current?.abort();
    };
  }, [load, refreshKey]);

  return { data, problem, load };
}
