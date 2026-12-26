"use client";

import { useEffect, useRef } from "react";
import { isLeavingToLogin } from "@/features/api/api-client";

/** Đóng tab hoặc tải lại khi còn chữ chưa lưu thì trình duyệt hỏi lại (TC-26b). */
export function useLeaveWarning(hasUnsaved: () => boolean) {
  const latest = useRef(hasUnsaved);
  useEffect(() => {
    latest.current = hasUnsaved;
  }, [hasUnsaved]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (latest.current() && !isLeavingToLogin()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
}
