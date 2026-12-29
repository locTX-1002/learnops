"use client";

import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./error-paste.module.css";
import { cleanPastedError, PASTE_TEXTS } from "./error-paste";

/** Chỉ hiện khi ô Hiện tượng còn trống, nên không bao giờ đè lên chữ đã viết. */
export function PasteErrorButton({ empty, onPaste }: { empty: boolean; onPaste: (symptom: string) => void }) {
  const { locale } = usePreferences();
  const texts = PASTE_TEXTS[locale];
  const [message, setMessage] = useState<"masked" | "failed" | "empty" | null>(null);

  async function paste() {
    let raw: string;
    try {
      raw = await navigator.clipboard.readText();
    } catch {
      return setMessage("failed");
    }
    const { text, masked } = cleanPastedError(raw);
    if (!text) return setMessage("empty");
    setMessage(masked ? "masked" : null);
    onPaste(text);
  }

  // Chữ báo "đã che" ở lại sau khi dán; hai báo lỗi kia hết ý nghĩa khi ô đã có chữ.
  const shown = empty || message === "masked" ? message : null;
  return (
    <div>
      {empty && (
        <button type="button" className={styles.paste} onClick={() => void paste()}>
          {texts.paste}
        </button>
      )}
      <p className="note" role="status">
        {shown && texts[shown]}
      </p>
    </div>
  );
}
