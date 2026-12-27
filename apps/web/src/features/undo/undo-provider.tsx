"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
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
}

const UndoContext = createContext<UndoContextValue | null>(null);

export function useUndo(): UndoContextValue {
  const value = useContext(UndoContext);
  if (!value) throw new Error("useUndo phải nằm trong UndoProvider");
  return value;
}

/** Nằm ở khung chung: xóa lộ trình xong trang chuyển đi, nút Hoàn tác vẫn phải còn. */
export function UndoProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<{ name: string; batch: TrashedBatch } | null>(null);
  const [undoneCount, setUndoneCount] = useState(0);
  const offerUndo = useCallback((name: string, batch: TrashedBatch) => setOffer({ name, batch }), []);
  return (
    <UndoContext value={{ undoneCount, offerUndo }}>
      {children}
      <div className="undo-place" role="status">
        {offer && (
          <UndoBar
            key={offer.batch.batchId}
            {...offer}
            onUndone={() => setUndoneCount((count) => count + 1)}
            onClose={() => setOffer(null)}
          />
        )}
      </div>
    </UndoContext>
  );
}

function UndoBar({
  name,
  batch,
  onUndone,
  onClose,
}: {
  name: string;
  batch: TrashedBatch;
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
    const result = await callApi("POST", `trash/batches/${batch.batchId}/undo`, locale);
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
        ? t("undo.tooLate")
        : t(problemKey(result.problem), problemParams(result.problem, locale, t("error.later"))),
    );
  }

  const { unlinkedNotes = 0, unlinkedErrorLogs = 0 } = batch;
  const unlinked = [
    unlinkedNotes > 0 && t("dashboard.notes", { count: unlinkedNotes }),
    unlinkedErrorLogs > 0 && t("dashboard.errors", { count: unlinkedErrorLogs }),
  ].filter(Boolean);

  return (
    <div
      className="undo"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <p>
        {message ?? t("undo.trashed", { name })}
        {!message && unlinked.length > 0 && ` ${t("undo.unlinked", { facts: unlinked.join(", ") })}`}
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
