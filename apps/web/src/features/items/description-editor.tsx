"use client";

import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";

const MAX_LENGTH = 10_000;

/**
 * Rời ô thì lưu nhưng ô vẫn mở, vì chuyển sang cửa sổ khác cũng là rời ô. Bấm "Xong" mới đóng.
 * saved là bản đang có ở máy chủ.
 */
export function DescriptionEditor({
  saved,
  onSave,
  onClose,
}: {
  saved: string;
  onSave: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(saved);
  /** Các bản đã thấy hoặc đã gửi từ ô này. Máy chủ có bản khác nghĩa là nơi khác vừa sửa. */
  const [known, setKnown] = useState([saved]);
  const last = useRef({ text: saved, result: Promise.resolve(true) });
  const tooLong = value.length > MAX_LENGTH;
  const unsaved = value !== saved;

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  /** Bấm "Xong" gây ra cả rời ô lẫn bấm nút: lần sau dùng lại kết quả của lần gửi trước. */
  async function save(): Promise<boolean> {
    if (tooLong) return false;
    if (value !== last.current.text) {
      setKnown((texts) => [...texts, value]);
      last.current = { text: value, result: onSave(value) };
    }
    const attempt = last.current;
    const ok = await attempt.result;
    // Lưu hỏng thì quên lần đó đi, để lần rời ô sau gửi lại.
    if (!ok && last.current === attempt) last.current = { text: saved, result: Promise.resolve(true) };
    return ok;
  }

  return (
    <div>
      <textarea
        aria-labelledby="description-title"
        aria-describedby="description-hint description-error"
        aria-invalid={tooLong || undefined}
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void save()}
      />
      <p id="description-hint" className="note">
        {t("item.descriptionHint")}
      </p>
      <p id="description-error" role="alert" className="field-error">
        {tooLong ? t("item.descriptionLong", { count: value.length }) : ""}
      </p>
      <button
        type="button"
        className="button"
        onClick={async () => {
          if (await save()) onClose();
        }}
      >
        {t("item.finish")}
      </button>
      {!known.includes(saved) && (
        <div>
          <h3>{t("item.savedElsewhere")}</h3>
          <Markdown source={saved} />
        </div>
      )}
    </div>
  );
}
