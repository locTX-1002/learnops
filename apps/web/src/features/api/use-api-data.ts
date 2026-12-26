"use client";

import { useCallback, useEffect, useState } from "react";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { callApi } from "./api-client";

/** Tải dữ liệu chỉ đọc của một trang. Đổi ngôn ngữ hoặc refreshKey thì tải lại. */
export function useApiData<T>(path: string, refreshKey = 0) {
  const { locale } = usePreferences();
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const load = useCallback(
    () =>
      callApi<T>("GET", path, locale).then((result) => {
        if (result.ok) setData(result.data);
        setProblem(result.ok ? null : result.problem);
      }),
    [path, locale],
  );
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  return { data, problem, load };
}
