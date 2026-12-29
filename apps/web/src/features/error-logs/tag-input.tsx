"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { addTags, MAX_TAG_LENGTH, MAX_TAGS } from "./error-log-data";
import { computeQuickTagChips, ERROR_LOG_PRESET_TEXTS } from "./error-log-presets";
import presetStyles from "./error-log-presets.module.css";

const SUGGEST_AFTER_MS = 300;

/** Nhập tag tự do, gợi ý từ tag đã dùng của chính người này (BR-31). Enter, dấu phẩy hoặc rời ô thì thêm. */
export function TagInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const { t, locale } = usePreferences();
  const [typed, setTyped] = useState("");
  const [prefix, setPrefix] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setPrefix(typed.trim().toLowerCase().slice(0, MAX_TAG_LENGTH)), SUGGEST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data } = useApiData<{ items: { name: string }[] }>(`tags?${new URLSearchParams({ prefix, limit: "10" })}`);
  const suggestions = data?.items.map((tag) => tag.name).filter((name) => !tags.includes(name)) ?? [];
  const quickChips = computeQuickTagChips(tags, suggestions);

  function add(text: string) {
    setTyped("");
    const next = addTags(tags, text);
    if (next.length !== tags.length) onChange(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Bộ gõ tiếng Việt dùng Enter để chốt chữ, chưa phải thêm tag.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      add(typed);
    } else if (event.key === "Backspace" && typed === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  }

  return (
    <div className="tag-input">
      {tags.length > 0 && (
        <ul aria-label={t("errorLog.tags")}>
          {tags.map((tag) => (
            <li key={tag}>
              {tag}
              <button
                type="button"
                aria-label={t("errorLog.removeTag", { tag })}
                onClick={() => onChange(tags.filter((other) => other !== tag))}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {tags.length < MAX_TAGS ? (
        <>
          <label>
            {t("errorLog.addTag")}
            <input
              type="text"
              list="tag-suggestions"
              autoComplete="off"
              autoCapitalize="none"
              value={typed}
              onKeyDown={onKeyDown}
              onBlur={() => add(typed)}
              onChange={(event) => {
                const text = event.target.value;
                // Chọn trong danh sách gợi ý thì trình duyệt điền cả chữ một lượt, không qua từng phím.
                const { inputType } = event.nativeEvent as InputEvent;
                const picked = suggestions.includes(text) && (!inputType || inputType === "insertReplacementText");
                if (picked || text.includes(",")) add(text);
                else setTyped(text);
              }}
            />
          </label>
          {quickChips.length > 0 && (
            <div className={presetStyles.tagChips} role="group" aria-label={ERROR_LOG_PRESET_TEXTS[locale].quickTagsLabel}>
              {quickChips.map((chip) => (
                <button key={chip} type="button" className={presetStyles.chip} onClick={() => add(chip)}>
                  + {chip}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="note">{t("errorLog.enoughTags", { count: MAX_TAGS })}</p>
      )}
      <datalist id="tag-suggestions">
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}
