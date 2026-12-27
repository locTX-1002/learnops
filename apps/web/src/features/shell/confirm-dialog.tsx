"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/** Hỏi lại trước việc không quay lại được. Nút ở lại đứng trước nên nhận focus, bấm nhầm Enter không mất gì. */
export function ConfirmDialog({
  title,
  confirmLabel,
  stayLabel,
  busy = false,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  confirmLabel: string;
  stayLabel: string;
  busy?: boolean;
  children: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby={titleId} onCancel={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          {stayLabel}
        </button>
        <button type="button" className="quiet" aria-disabled={busy} onClick={() => !busy && onConfirm()}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
