"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

interface Place {
  search: string;
  count: number;
  top: number;
}

const STATE_KEY = "listPlace";
const MAX_RESTORED_ROWS = 200;
/** Vị trí của danh sách vừa rời, cho link "Về danh sách" nằm trong trang. */
const lastPlace = new Map<string, Place>();
let returning: Place | null = null;

/** Địa chỉ danh sách kèm từ khóa và bộ lọc lần trước. Gọi goingBack khi bấm link để cuộn về đúng chỗ. */
export function backToList(path: string) {
  const place = lastPlace.get(path);
  return {
    href: path + (place?.search ?? ""),
    goingBack: () => {
      returning = place ?? null;
    },
  };
}

/** Mã của lượt hiện tại trong lịch sử, chưa có thì đóng vào. */
function currentId(): string {
  const state = (history.state ?? {}) as Record<string, unknown>;
  const known = state[STATE_KEY];
  if (typeof known === "string") return known;
  const id = crypto.randomUUID();
  history.replaceState({ ...state, [STATE_KEY]: id }, "");
  return id;
}

function read(id: string): Place | null {
  try {
    return JSON.parse(sessionStorage.getItem(`${STATE_KEY}:${id}`) ?? "null") as Place | null;
  } catch {
    return null;
  }
}

/**
 * Nhớ số dòng đã tải và chỗ đang cuộn theo từng lượt trong lịch sử trình duyệt, nên bấm Quay lại
 * hay tải lại trang đều về chỗ cũ, còn vào mới từ menu thì ở đầu trang (TC-126).
 * `isSettled`: phần nằm trên danh sách đã hiện xong, lúc đó cuộn mới đúng chỗ.
 */
export function useListPlace(path: string, count: number | null, isSettled = true) {
  const pending = useRef<Place | null>(null);
  const rows = useRef<number | null>(null);

  // Chạy trước effect tải dữ liệu để firstCount đọc được.
  useLayoutEffect(() => {
    const state = (history.state ?? {}) as Record<string, unknown>;
    const known = state[STATE_KEY];
    pending.current = typeof known === "string" ? read(known) : returning;
    returning = null;
    currentId();
    const save = () => {
      // Bấm trước khi danh sách kịp hiện đủ thì giữ chỗ đang chờ cuộn tới, không ghi đè bằng đầu trang.
      const waiting = pending.current;
      const place = { search: location.search, count: rows.current ?? waiting?.count ?? 0, top: waiting && scrollY === 0 ? waiting.top : scrollY };
      lastPlace.set(path, place);
      try {
        sessionStorage.setItem(`${STATE_KEY}:${currentId()}`, JSON.stringify(place));
      } catch {
        // Trình duyệt chặn bộ nhớ thì chỉ mất chỗ cuộn, trang vẫn dùng được.
      }
    };
    // Lưu lúc bấm, không phải lúc gỡ trang: khi đó trình duyệt đã cuộn lên đầu trang mới.
    document.addEventListener("click", save, true);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("click", save, true);
      window.removeEventListener("pagehide", save);
    };
  }, [path]);

  useEffect(() => {
    if (count === null) return;
    rows.current = count;
    if (!isSettled || !pending.current) return;
    const { top } = pending.current;
    pending.current = null;
    window.scrollTo(0, top);
  });

  /**
   * Đổi từ khóa hay bộ lọc: sửa địa chỉ tại chỗ, không thêm lượt vào lịch sử. Luôn sửa trên địa chỉ đang có,
   * vì hai thay đổi sát nhau mà dựa vào lần vẽ trước thì cái sau xóa mất cái trước.
   */
  const setQuery = useCallback((change: Record<string, string | null>) => {
    const params = new URLSearchParams(location.search);
    for (const [name, value] of Object.entries(change)) {
      if (value?.trim()) params.set(name, value.trim());
      else params.delete(name);
    }
    // Không chép các khóa nội bộ của Next.js: có chúng thì Next.js tưởng tự mình đổi địa chỉ và không báo cho trang.
    history.replaceState({ [STATE_KEY]: currentId() }, "", location.pathname + (params.size ? `?${params}` : ""));
  }, []);

  return { firstCount: useCallback(() => Math.min(pending.current?.count ?? 0, MAX_RESTORED_ROWS), []), setQuery };
}
