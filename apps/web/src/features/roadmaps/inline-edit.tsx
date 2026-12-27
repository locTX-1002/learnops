"use client";

import { useId, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";

/**
 * Ô nhập tự lưu khi bấm Enter hoặc rời ô (FR-03). onSave trả false thì chữ vẫn nằm trong ô.
 * Có onCancel nghĩa là đang sửa thứ đã có: Esc để bỏ, không đổi gì thì đóng luôn.
 */
export function InlineEdit({
  label,
  initial = "",
  placeholder,
  maxLength,
  allowEmpty = false,
  wrong,
  isValid = () => true,
  onSave,
  onCancel,
}: {
  label: string;
  initial?: string;
  placeholder?: string;
  maxLength: number;
  allowEmpty?: boolean;
  wrong: string;
  isValid?: (value: string) => boolean;
  onSave: (value: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const saving = useRef(false);
  const closed = useRef(false);
  const errorId = useId();

  async function save(byEnter: boolean) {
    // Chỉ khóa khi sửa thứ đã có. Thêm mới thì ô đã trống ngay, khóa sẽ nuốt mất mục gõ liền sau đó.
    if ((onCancel && saving.current) || closed.current) return;
    const text = value.trim();
    if (onCancel && text === initial.trim()) {
      closed.current = true;
      onCancel();
      return;
    }
    // Ô thêm mới để trống rồi đi chỗ khác là chuyện bình thường, không phải lỗi.
    if (text === "" && !onCancel && !byEnter) return;
    if (text.length > maxLength || (text === "" && !allowEmpty) || !isValid(text)) {
      setInvalid(true);
      return;
    }
    saving.current = true;
    if (!onCancel) setValue("");
    const saved = await onSave(text);
    saving.current = false;
    // Trong lúc chờ có thể đã gõ mục kế tiếp: lưu hỏng thì trả chữ cũ về, không đè lên chữ mới.
    if (!saved && !onCancel) setValue((typed) => (typed === "" ? text : `${text} ${typed}`));
  }

  return (
    <div className="inline-edit">
      <input
        type="text"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        autoFocus={onCancel !== undefined}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={errorId}
        onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }}
        onKeyDown={(event) => {
          // Đang chọn dấu tiếng Việt bằng bộ gõ thì Enter chỉ chốt chữ, chưa phải lưu.
          if (event.key === "Enter" && !event.nativeEvent.isComposing) void save(true);
          if (event.key === "Escape" && onCancel) {
            closed.current = true;
            onCancel();
          }
        }}
        onBlur={() => void save(false)}
      />
      {onCancel && <span className="note">{t("roadmap.editHint")}</span>}
      <p id={errorId} role="alert" className="field-error">
        {invalid ? wrong : ""}
      </p>
    </div>
  );
}
