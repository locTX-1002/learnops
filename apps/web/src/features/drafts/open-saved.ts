import type { Versioned } from "./autosave";

export interface Opened<T> {
  content: T;
  version: number;
  /** Bản máy chủ đang có, null khi chưa đọc được. */
  saved: T | null;
  status?: "conflict" | "gone";
  server?: Versioned<T>;
}

/** Ghép bản máy chủ với nháp còn trong trình duyệt. null nghĩa là không có gì để mở. */
export function openSaved<T>(
  server: Versioned<T> | "gone" | "unreachable",
  draft: Versioned<T> | null,
  same: (a: T, b: T) => boolean,
): Opened<T> | null {
  if (server === "gone" || server === "unreachable") {
    return draft && { ...draft, saved: null, ...(server === "gone" && { status: "gone" as const }) };
  }
  if (!draft || same(draft.content, server.content)) return { ...server, saved: server.content };
  // Nháp dựa trên đúng bản đang có thì mở tiếp luôn, khác bản thì phải hỏi (TC-84, TC-27).
  if (draft.version === server.version) return { ...draft, saved: server.content };
  return { ...draft, saved: server.content, status: "conflict", server };
}
