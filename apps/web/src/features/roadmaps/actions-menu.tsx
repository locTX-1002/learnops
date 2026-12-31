"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** Nút ba chấm mở một danh sách nút thường, nên bàn phím và trình đọc màn hình dùng như mọi nút khác. */
export function ActionsMenu({
  id,
  label,
  text,
  avatarInitial,
  onOpen,
  children,
}: {
  id: string;
  label: string;
  /** Chữ hiện trên nút thay cho ba chấm. */
  text?: string;
  /** Chữ cái đầu vẽ bằng CSS ::before để không lệch tên nút (WCAG 2.5.3). */
  avatarInitial?: string | null;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollIntoView({ block: "nearest" });
    const closeOutside = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="actions"
      // Safari không focus vào nút khi bấm chuột mà vào phần tử cha gần nhất nhận được focus.
      // Phần tử đó phải nằm trong menu, nếu không menu đóng trước khi lệnh chạy và phím Esc không tới.
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className="quiet"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        data-initial={avatarInitial || undefined}
        onClick={() => {
          setOpen(!open);
          if (!open) onOpen?.();
        }}
      >
        {text ?? "⋯"}
      </button>
      <div
        ref={listRef}
        id={listId}
        className="actions-list"
        hidden={!open}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button, a")) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
