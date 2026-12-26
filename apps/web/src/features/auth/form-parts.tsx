"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";

const SLOW_MS = 4000;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldProps extends Omit<ComponentProps<"input">, "id" | "value" | "onChange"> {
  id: string;
  label: string;
  value: string;
  onValue: (value: string) => void;
  error?: string | null;
  hint?: ReactNode;
  hintId?: string;
  /** Nút đặt chồng ở cuối ô, ví dụ Hiện/Ẩn mật khẩu. */
  action?: ReactNode;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function Field({ id, label, error, hint, hintId, action, inputRef, value, onValue, ...input }: FieldProps) {
  const ownRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? ownRef;
  const adoptTyped = useRef(() => {
    const typed = ref.current?.value ?? "";
    if (typed !== value) onValue(typed);
  });
  // Chữ gõ hoặc tự điền trước khi React chạy vẫn nằm trong ô nhưng state còn rỗng: không nhận lại thì lần vẽ sau xóa mất.
  useLayoutEffect(() => adoptTyped.current(), []);
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={action ? "input-with-action" : undefined}>
        <input
          {...input}
          id={id}
          ref={ref}
          value={value}
          onChange={(event) => onValue(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(" ")}
        />
        {action}
      </div>
      <p className="field-error" id={errorId} role="alert">
        {error}
      </p>
      {hint}
    </div>
  );
}

export function RevealButton({
  controls,
  shown,
  onToggle,
}: {
  controls: string;
  shown: boolean;
  onToggle: () => void;
}) {
  const { t } = usePreferences();
  return (
    <button
      type="button"
      className="reveal"
      aria-controls={controls}
      aria-pressed={shown}
      aria-label={t("field.showPassword")}
      onClick={onToggle}
    >
      {t(shown ? "field.hide" : "field.show")}
    </button>
  );
}

/** Nút gửi. Chờ lâu thì nói rõ lý do: API có thể đang thức dậy (NFR-01). */
export function SubmitButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <>
      <button className="button" aria-disabled={busy || disabled} aria-busy={busy}>
        {children}
      </button>
      {busy && <SlowNotice />}
    </>
  );
}

function SlowNotice() {
  const { t } = usePreferences();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className="note" role="status">
      {slow ? t("error.slow") : ""}
    </p>
  );
}

export function FormMessage({ children }: { children: ReactNode }) {
  return (
    <div className="form-message" role="alert">
      {children}
    </div>
  );
}
