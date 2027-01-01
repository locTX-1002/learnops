import { useEffect } from "react";

/** Ghi chú đang soạn dở trong tab này. Tải lại trang giữa lúc gõ thì mở lại đúng chỗ soạn, kể cả khi nháp đã kịp gửi đi. */
const KEY = "learnops-writing-note";

export function wasWriting(id: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === id;
  } catch {
    return false;
  }
}

/** Rời ghi chú trong app thì quên đi; tải lại trang thì React không kịp dọn nên vẫn nhớ. */
export function useWritingMark(id: string, hasTyped: boolean) {
  useEffect(() => {
    if (!hasTyped) return;
    try {
      sessionStorage.setItem(KEY, id);
    } catch {
      // Trình duyệt chặn bộ nhớ thì chỉ mất phần nhớ chỗ.
    }
  }, [id, hasTyped]);
  useEffect(
    () => () => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        // Như trên.
      }
    },
    [],
  );
}
