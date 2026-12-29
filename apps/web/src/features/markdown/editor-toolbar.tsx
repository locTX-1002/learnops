"use client";

import type { KeyboardEvent, RefObject } from "react";
import { useOptionalLocale } from "@/features/preferences/preferences-provider";
import {
  applyMarkdownAction,
  insertMarkdownTemplate,
  shortcutToAction,
  type MarkdownAction,
  type NoteTemplateId,
} from "./markdown-edit";
import styles from "./editor-toolbar.module.css";
import { mdText, type MarkdownTextKey } from "./markdown-texts";

const ACTIONS: readonly { action: MarkdownAction; label: MarkdownTextKey; glyph: string; style?: string }[] = [
  { action: "heading", label: "heading", glyph: "H" },
  { action: "bold", label: "bold", glyph: "B", style: styles.bold },
  { action: "italic", label: "italic", glyph: "I", style: styles.italic },
  { action: "code", label: "inlineCode", glyph: "`", style: styles.mono },
  { action: "codeblock", label: "codeBlockInsert", glyph: "{ }", style: styles.mono },
  { action: "link", label: "link", glyph: "Link" },
  { action: "list", label: "list", glyph: "- " },
  { action: "checklist", label: "checklist", glyph: "[ ]" },
  { action: "table", label: "table", glyph: "Tbl" },
];

const TEMPLATES: readonly { id: NoteTemplateId; label: MarkdownTextKey }[] = [
  { id: "summary", label: "tplSummary" },
  { id: "checklist", label: "tplChecklist" },
  { id: "compare", label: "tplCompare" },
];

function applyAndFocus(
  textarea: HTMLTextAreaElement,
  value: string,
  action: MarkdownAction,
  locale: "vi" | "en",
  onChange: (next: string) => void,
) {
  const result = applyMarkdownAction(value, textarea.selectionStart, textarea.selectionEnd, action, locale);
  onChange(result.value);
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
  });
}

export function handleMarkdownShortcut(
  event: KeyboardEvent<HTMLTextAreaElement>,
  value: string,
  locale: "vi" | "en",
  onChange: (next: string) => void,
) {
  const action = shortcutToAction(event);
  if (!action) return;
  event.preventDefault();
  applyAndFocus(event.currentTarget, value, action, locale, onChange);
}

export function EditorToolbar({
  textareaRef,
  value,
  onChange,
  compact = false,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
}) {
  const locale = useOptionalLocale();

  function trigger(action: MarkdownAction) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    applyAndFocus(textarea, value, action, locale, onChange);
  }

  function applyTemplate(templateId: NoteTemplateId) {
    const result = insertMarkdownTemplate(value, templateId, locale);
    onChange(result.value);
    const textarea = textareaRef.current;
    if (!textarea) return;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  return (
    <div className={compact ? `${styles.wrap} ${styles.compact}` : styles.wrap}>
      <div className={styles.bar} role="toolbar" aria-label={mdText(locale, "toolbar")}>
        {ACTIONS.map(({ action, label, glyph, style }) => {
          const useLabelText = action === "link" || action === "table";
          return (
            <button
              key={action}
              type="button"
              className={style ? `${styles.btn} ${style}` : styles.btn}
              aria-label={useLabelText ? undefined : mdText(locale, label)}
              title={mdText(locale, label)}
              onClick={() => trigger(action)}
            >
              {useLabelText ? mdText(locale, label) : glyph}
            </button>
          );
        })}
      </div>
      {!compact && value.trim() === "" && (
        <div className={styles.templates} role="group" aria-label={mdText(locale, "templatesLabel")}>
          {TEMPLATES.map(({ id, label }) => (
            <button key={id} type="button" className={styles.chip} onClick={() => applyTemplate(id)}>
              {mdText(locale, label)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
