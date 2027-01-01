"use client";

import { useEffect, useId, useRef, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonSlipDraft, SlipKind } from "./in-lesson-types";
import { CloseIcon } from "./lesson-margin-stub";
import styles from "./lesson-slip.module.css";

interface LessonSlipProps {
  open: boolean;
  folding: boolean;
  draft: LessonSlipDraft;
  saving: boolean;
  validationError: string | null;
  saveError: string | null;
  onChange: (patch: Partial<LessonSlipDraft>) => void;
  onClose: () => void;
  onSave: () => void;
}

const DESKTOP_MIN = 1024;
const SLIP_MAX_WIDTH = 368;
const SLIP_MIN_WIDTH = 260;

export function LessonSlip({
  open,
  folding,
  draft,
  saving,
  validationError,
  saveError,
  onChange,
  onClose,
  onSave,
}: LessonSlipProps) {
  const { t } = usePreferences();
  const frameRef = useRef<HTMLElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const symptomRef = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const symptomId = useId();
  const fixId = useId();
  const isError = draft.kind === "error";

  useEffect(() => {
    if (!open) return;
    const focusTarget = isError ? symptomRef.current : noteRef.current;
    focusTarget?.focus({ preventScroll: true });
  }, [open, isError]);

  useEffect(() => {
    if (!open) return;
    const frame = frameRef.current;
    if (!frame) return;

    const place = () => {
      if (window.innerWidth < DESKTOP_MIN) {
        const vv = window.visualViewport;
        const offset = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
        frame.style.setProperty("--slip-kb-offset", `${Math.round(offset)}px`);
        return;
      }

      const page = document.querySelector<HTMLElement>("[data-in-lesson-notes]");
      if (!page) return;
      const pageRect = page.getBoundingClientRect();
      const rightPx = Math.max(12, Math.round(window.innerWidth - pageRect.right));
      const selector = draft.blockId ? `[data-lesson-block="${draft.blockId}"]` : null;
      const blockEl = selector ? document.querySelector<HTMLElement>(selector) : null;
      const gutterEl = blockEl?.querySelector<HTMLElement>("[data-margin-gutter]");
      const anyGutter = gutterEl ?? document.querySelector<HTMLElement>("[data-margin-gutter]");

      let available = Math.floor(pageRect.width - 720 - 40);
      if (anyGutter) {
        const gutterRect = anyGutter.getBoundingClientRect();
        available = Math.floor(pageRect.right - gutterRect.left - 8);
      }
      const widthPx = Math.max(SLIP_MIN_WIDTH, Math.min(SLIP_MAX_WIDTH, available));
      const anchorTop = blockEl ? blockEl.getBoundingClientRect().top : 112;
      const slipHeight = Math.min(frame.offsetHeight || 340, window.innerHeight - 100);
      const maxTop = Math.max(84, window.innerHeight - slipHeight - 16);
      const topPx = Math.max(84, Math.min(maxTop, Math.round(anchorTop)));

      frame.style.setProperty("--slip-right", `${rightPx}px`);
      frame.style.setProperty("--slip-width", `${widthPx}px`);
      frame.style.setProperty("--slip-top", `${topPx}px`);
    };

    place();
    const raf = window.requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, draft.blockId, draft.kind, draft.quote, saveError, validationError]);

  if (!open) return null;

  const switchKind = (kind: SlipKind) => {
    if (draft.kind !== kind) onChange({ kind });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSave();
  };

  return (
    <aside
      ref={frameRef}
      className={styles.slipFrame}
      data-folding={folding ? "true" : undefined}
      data-in-lesson-slip=""
      role="dialog"
      aria-modal="false"
      aria-label={t("inLesson.slipLabel")}
    >
      <div className={`${styles.slipSurface} ${isError ? styles.slipSurfaceError : ""}`}>
        <div className={styles.slipHead}>
          <div className={styles.kindSwitch} role="group" aria-label={t("inLesson.kindGroup")}>
            <button type="button" className={styles.kindBtn} aria-pressed={!isError} onClick={() => switchKind("note")}>
              {t("inLesson.tabNote")}
            </button>
            <button type="button" className={styles.kindBtn} aria-pressed={isError} onClick={() => switchKind("error")}>
              {t("inLesson.tabError")}
            </button>
          </div>
          <button type="button" className={styles.closeBtn} aria-label={t("inLesson.closeSlip")} onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <form
          className={styles.slipForm}
          noValidate
          onSubmit={handleSubmit}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            onSave();
          }}
        >
          <div className={styles.slipScroll}>
            {draft.quote && (
              <div className={styles.slipQuote}>
                <span className={styles.slipQuoteText}>{draft.quote}</span>
                <button
                  type="button"
                  className={styles.removeQuoteBtn}
                  aria-label={t("inLesson.removeQuote")}
                  onClick={() => onChange({ quote: "" })}
                >
                  <CloseIcon />
                </button>
              </div>
            )}

            {saveError && (
              <div className={styles.slipAlert} role="alert">
                {saveError}
              </div>
            )}

            {validationError && (
              <div className={styles.slipAlert} role="alert">
                {validationError}
              </div>
            )}

            {isError ? (
              <>
                <div className={styles.slipField}>
                  <label htmlFor={symptomId}>{t("inLesson.errorSymptomLabel")}</label>
                  <input
                    id={symptomId}
                    ref={symptomRef}
                    type="text"
                    required
                    aria-required="true"
                    placeholder={t("inLesson.errorSymptomPlaceholder")}
                    value={draft.symptom}
                    onChange={(event) => onChange({ symptom: event.target.value })}
                  />
                </div>
                <div className={styles.slipField}>
                  <label htmlFor={fixId}>
                    {t("inLesson.errorFixLabel")} <span className={styles.slipOptional}>{t("inLesson.errorFixOptional")}</span>
                  </label>
                  <textarea
                    id={fixId}
                    placeholder={t("inLesson.errorFixPlaceholder")}
                    value={draft.fix}
                    onChange={(event) => onChange({ fix: event.target.value })}
                  />
                </div>
              </>
            ) : (
              <div className={styles.slipField}>
                <label htmlFor={noteId}>{t("inLesson.noteLabel")}</label>
                <textarea
                  id={noteId}
                  ref={noteRef}
                  placeholder={t("inLesson.notePlaceholder")}
                  value={draft.noteText}
                  onChange={(event) => onChange({ noteText: event.target.value })}
                />
              </div>
            )}
          </div>

          <div className={styles.slipFooter}>
            <button type="submit" className={styles.saveBtn} aria-disabled={saving} aria-keyshortcuts="Control+Enter">
              {saving ? t("inLesson.saving") : t("inLesson.save")}
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}
