"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { callApi, type ApiResult } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import type { Locale } from "@/i18n";
import { usePreferences } from "@/features/preferences/preferences-provider";

const UNDO_MS = 10_000;

/** Phần chung trong phản hồi của mọi lệnh cho vào thùng rác. */
export interface TrashedBatch {
  batchId: string;
  /** Chỉ có khi xóa thứ chứa mục học. */
  unlinkedNotes?: number;
  unlinkedErrorLogs?: number;
}

interface UndoContextValue {
  /** Tăng sau mỗi lần hoàn tác thành công, để trang đang mở tải lại dữ liệu. */
  undoneCount: number;
  offerUndo: (name: string, batch: TrashedBatch) => void;
  /** Hoàn tác tạm dừng khóa: cho khóa học trở lại (FR-18). */
  offerUndoPause: (title: string, roadmapId: string) => void;
  /** Báo đã xong bài ở trang kế tiếp, lỡ tay thì đưa bài về trạng thái trước. */
  offerUndoDone: (title: string, itemId: string, before: string) => void;
}

interface Offer {
  /** Lần đề nghị thứ mấy: tạm dừng lại đúng khóa vừa hoàn tác thì đồng hồ vẫn chạy lại từ đầu. */
  key: number;
  message: string;
  send: (locale: Locale) => Promise<ApiResult<unknown>>;
  tooLate: string;
}

const UndoContext = createContext<UndoContextValue | null>(null);

export function useUndo(): UndoContextValue {
  const value = useContext(UndoContext);
  if (!value) throw new Error("useUndo phải nằm trong UndoProvider");
  return value;
}

/** Nằm ở khung chung: xóa lộ trình xong trang chuyển đi, nút Hoàn tác vẫn phải còn. */
export function UndoProvider({ children }: { children: ReactNode }) {
  const { t } = usePreferences();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [undoneCount, setUndoneCount] = useState(0);
  const show = useCallback(
    (next: Omit<Offer, "key">) => setOffer((current) => ({ ...next, key: (current?.key ?? 0) + 1 })),
    [],
  );
  const offerUndo = useCallback(
    (name: string, { batchId, unlinkedNotes = 0, unlinkedErrorLogs = 0 }: TrashedBatch) => {
      const unlinked = [
        unlinkedNotes > 0 && t("dashboard.notes", { count: unlinkedNotes }),
        unlinkedErrorLogs > 0 && t("dashboard.errors", { count: unlinkedErrorLogs }),
      ].filter(Boolean);
      const facts = unlinked.length > 0 ? ` ${t("undo.unlinked", { facts: unlinked.join(", ") })}` : "";
      show({
        message: t("undo.trashed", { name }) + facts,
        send: (locale) => callApi("POST", `trash/batches/${batchId}/undo`, locale),
        tooLate: t("undo.tooLate"),
      });
    },
    [show, t],
  );
  const offerUndoPause = useCallback(
    (name: string, roadmapId: string) =>
      show({ message: t("undo.paused", { name }), send: (locale) => callApi("POST", `roadmaps/${roadmapId}/resume`, locale), tooLate: t("roadmap.gone") }),
    [show, t],
  );
  const offerUndoDone = useCallback(
    (name: string, itemId: string, before: string) =>
      show({
        message: t("undo.done", { name }),
        // Lấy số phiên bản mới nhất, vì bài vừa đổi trạng thái.
        send: async (locale) => {
          const latest = await callApi<{ version: number }>("GET", `items/${itemId}`, locale);
          return latest.ok ? callApi("PATCH", `items/${itemId}`, locale, { version: latest.data.version, status: before }) : latest;
        },
        tooLate: t("roadmap.gone"),
      }),
    [show, t],
  );
  return (
    <UndoContext value={{ undoneCount, offerUndo, offerUndoPause, offerUndoDone }}>
      {children}
      <div className="undo-place" role="status">
        {offer && (
          <UndoBar
            key={offer.key}
            offer={offer}
            onUndone={() => setUndoneCount((count) => count + 1)}
            onClose={() => setOffer(null)}
          />
        )}
      </div>
    </UndoContext>
  );
}

function UndoBar({
  offer,
  onUndone,
  onClose,
}: {
  offer: Offer;
  onUndone: () => void;
  onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  // Hai cờ riêng: chuột rời đi mà bàn phím còn đứng trên nút thì vẫn phải dừng đếm.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const left = useRef(UNDO_MS);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Đang rê chuột hoặc đứng bằng bàn phím trên thông báo thì dừng đếm (FR-13).
  useEffect(() => {
    if (held || busy) return;
    const start = performance.now();
    const timer = setTimeout(() => closeRef.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= performance.now() - start;
    };
  }, [held, busy]);

  async function undo() {
    if (busy) return;
    setBusy(true);
    const result = await offer.send(locale);
    if (result.ok) {
      onUndone();
      onClose();
      return;
    }
    const { code } = result.problem;
    left.current = UNDO_MS;
    setBusy(false);
    setMessage(
      code === "undo_expired" || code === "undo_conflict" || code === "not_found"
        ? offer.tooLate
        : t(problemKey(result.problem), problemParams(result.problem, locale, t("error.later"))),
    );
  }

  return (
    <div
      className="undo"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <p>
        {message ?? offer.message}
      </p>
      {message ? (
        <button type="button" onClick={onClose}>
          {t("undo.close")}
        </button>
      ) : (
        <button type="button" aria-disabled={busy} onClick={undo}>
          {t("undo.action")}
        </button>
      )}
    </div>
  );
}
