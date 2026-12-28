"use client";

import { useId, useState } from "react";
import { useLeaveWarning } from "@/features/drafts/use-leave-warning";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { HINTS, MAX_CRITERIA, MAX_CRITERION, MAX_TEXT, type HomeworkDetail, type HomeworkDraft } from "./homework-data";

interface Row {
  key: number;
  id?: string;
  title: string;
  itemId: string | null;
}

/** Soạn đề, gợi ý và tiêu chí. Dùng cho cả thêm mới lẫn sửa. onSave trả false thì chữ vẫn nằm trong ô. */
export function HomeworkForm({
  initial,
  items,
  onSave,
  onCancel,
}: {
  initial?: HomeworkDetail;
  /** Các bài của tuần, để chỉ bài nên học lại. */
  items: { id: string; title: string }[];
  onSave: (draft: HomeworkDraft) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { t } = usePreferences();
  const base = useId();
  const [texts, setTexts] = useState({
    briefMd: initial?.briefMd ?? "",
    hintStartMd: initial?.hintStartMd ?? "",
    hintPitfallMd: initial?.hintPitfallMd ?? "",
    sampleMd: initial?.sampleMd ?? "",
  });
  const [rows, setRows] = useState<Row[]>(
    () => initial?.criteria.map(({ id, title, itemId }, key) => ({ key, id, title, itemId })) ?? [{ key: 0, title: "", itemId: null }],
  );
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  useLeaveWarning(() => touched);

  const isLong = (text: string) => text.length > MAX_TEXT;
  const badTitle = (row: Row) => row.title.trim() === "" || row.title.trim().length > MAX_CRITERION;
  const wrong = texts.briefMd.trim() === "" || Object.values(texts).some(isLong) || rows.some(badTitle);
  const setText = (field: keyof typeof texts, value: string) => {
    setTouched(true);
    setTexts((current) => ({ ...current, [field]: value }));
  };
  const setRow = (key: number, change: Partial<Row>) => {
    setTouched(true);
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };

  function area(field: keyof typeof texts, label: string, error: string) {
    const id = `${base}-${field}`;
    return (
      <div>
        <label htmlFor={id}>{label}</label>
        <textarea
          id={id}
          value={texts[field]}
          aria-invalid={error !== "" || undefined}
          aria-describedby={`${id}-error`}
          onChange={(event) => setText(field, event.target.value)}
        />
        <p id={`${id}-error`} role="alert" className="field-error">
          {error}
        </p>
      </div>
    );
  }
  const longError = (text: string) => (isLong(text) ? t("homework.textLong", { count: text.length }) : "");

  return (
    <form
      className="homework-form"
      aria-label={t(initial ? "homework.edit" : "homework.add")}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        setChecked(true);
        if (wrong) {
          // Đợi ô sai được đánh dấu rồi mới đưa con trỏ tới.
          requestAnimationFrame(() => {
            const first = form.querySelector<HTMLElement>("[aria-invalid]");
            first?.closest("details")?.setAttribute("open", "");
            first?.focus();
          });
          return;
        }
        if (busy) return;
        setBusy(true);
        const saved = await onSave({
          ...texts,
          criteria: rows.map(({ id, title, itemId }) => ({ ...(id && { id }), title: title.trim(), itemId })),
        });
        setBusy(false);
        if (saved) setTouched(false);
      }}
    >
      {area(
        "briefMd",
        t("homework.brief"),
        checked && texts.briefMd.trim() === "" ? t("homework.briefRequired") : longError(texts.briefMd),
      )}
      <fieldset>
        <legend>{t("homework.criteria")}</legend>
        <p className="note">{t("homework.criteriaHint")}</p>
        <ol>
          {rows.map((row, index) => (
            <li key={row.key}>
              <input
                type="text"
                aria-label={t("homework.criterion", { index: index + 1 })}
                autoComplete="off"
                value={row.title}
                aria-invalid={(checked && badTitle(row)) || undefined}
                aria-describedby={`${base}-criteria-error`}
                onChange={(event) => setRow(row.key, { title: event.target.value })}
              />
              {items.length > 0 && (
                <select
                  aria-label={t("homework.reviewItem", { index: index + 1 })}
                  value={row.itemId ?? ""}
                  onChange={(event) => setRow(row.key, { itemId: event.target.value || null })}
                >
                  <option value="">{t("homework.noReviewItem")}</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              )}
              {rows.length > 1 && (
                <button
                  type="button"
                  className="text-link"
                  aria-label={t("homework.removeCriterion", { index: index + 1 })}
                  onClick={() => {
                    setTouched(true);
                    setRows((current) => current.filter((other) => other.key !== row.key));
                  }}
                >
                  {t("homework.remove")}
                </button>
              )}
            </li>
          ))}
        </ol>
        <p id={`${base}-criteria-error`} role="alert" className="field-error">
          {checked && rows.some(badTitle) ? t("homework.criterionWrong") : ""}
        </p>
        {rows.length < MAX_CRITERIA && (
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setTouched(true);
              setRows((current) => [...current, { key: Math.max(...current.map((row) => row.key)) + 1, title: "", itemId: null }]);
            }}
          >
            {t("homework.addCriterion")}
          </button>
        )}
      </fieldset>
      <details open={HINTS.some(([field]) => initial?.[field]) || undefined}>
        <summary>{t("homework.hintsOptional")}</summary>
        {HINTS.map(([field, label]) => (
          <div key={field}>{area(field, t(label), longError(texts[field]))}</div>
        ))}
      </details>
      <div className="dialog-actions">
        <button type="button" className="quiet" onClick={onCancel}>
          {t("roadmap.cancel")}
        </button>
        <button className="button" aria-disabled={busy}>
          {t("homework.save")}
        </button>
      </div>
    </form>
  );
}
