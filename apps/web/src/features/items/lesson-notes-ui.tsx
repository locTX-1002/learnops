"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonRecord, LessonSlipDraft } from "./in-lesson-types";
import { PaperclipIcon } from "./lesson-margin-stub";
import { LessonNotebookDrawer } from "./lesson-notebook-drawer";
import styles from "./lesson-notes.module.css";
import { LessonSlip } from "./lesson-slip";
import type { QuoteSelection } from "./use-text-quote";

interface LessonNotesUiProps {
  draft: LessonSlipDraft;
  slipOpen: boolean;
  folding: boolean;
  drawerOpen: boolean;
  saving: boolean;
  validationError: string | null;
  saveError: string | null;
  statusMessage: string | null;
  records: readonly LessonRecord[];
  quote: QuoteSelection | null;
  quotePopRef: RefObject<HTMLButtonElement | null>;
  onClearQuote: () => void;
  onOpenSlip: (options: { kind?: "note" | "error"; blockId?: string | null; quote?: string; trigger?: HTMLElement | null }) => void;
  onChangeDraft: (patch: Partial<LessonSlipDraft>) => void;
  onCloseSlip: () => void;
  onSave: () => void;
  onCloseDrawer: () => void;
}

const subscribeEmpty = () => () => {};

/** Màn chơi đang trên màn hình thì cất nút nổi đi, vì nút từng che mất cần điều khiển của trò chơi. */
function useGameInView() {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const game = document.querySelector("[data-lesson-play]");
    if (!game) return;
    const seeing = new IntersectionObserver(([entry]) => setInView(entry!.isIntersecting));
    seeing.observe(game);
    return () => seeing.disconnect();
  }, []);
  return inView;
}

export function LessonNotesUi({
  draft,
  slipOpen,
  folding,
  drawerOpen,
  saving,
  validationError,
  saveError,
  statusMessage,
  records,
  quote,
  quotePopRef,
  onClearQuote,
  onOpenSlip,
  onChangeDraft,
  onCloseSlip,
  onSave,
  onCloseDrawer,
}: LessonNotesUiProps) {
  const { t } = usePreferences();
  const isClient = useSyncExternalStore(subscribeEmpty, () => true, () => false);
  const gameInView = useGameInView();
  if (!isClient) return null;

  return createPortal(
    <>
      {quote && !slipOpen && (
        <button
          ref={quotePopRef}
          type="button"
          className={styles.quotePop}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const text = quote.text;
            const blockId = quote.blockId;
            onClearQuote();
            onOpenSlip({ blockId, quote: text, trigger: event.currentTarget });
          }}
        >
          {t("inLesson.quoteSelection")}
        </button>
      )}

      {!slipOpen && !drawerOpen && !gameInView && (
        <div className={styles.mobileBar} role="region" aria-label={t("inLesson.mobileBarLabel")}>
          <button
            type="button"
            className={styles.mobileWriteBtn}
            onClick={(event) => {
              const blocks = Array.from(document.querySelectorAll<HTMLElement>("[data-lesson-block]"));
              const active = blocks.find((el) => {
                const rect = el.getBoundingClientRect();
                return rect.top < window.innerHeight && rect.bottom > 100;
              });
              onOpenSlip({ blockId: active?.dataset.lessonBlock ?? null, trigger: event.currentTarget });
            }}
          >
            <PaperclipIcon />
            <span>{t("inLesson.mobileWrite")}</span>
          </button>
        </div>
      )}

      <LessonSlip
        open={slipOpen}
        folding={folding}
        draft={draft}
        saving={saving}
        validationError={validationError}
        saveError={saveError}
        onChange={onChangeDraft}
        onClose={onCloseSlip}
        onSave={onSave}
      />

      <LessonNotebookDrawer
        open={drawerOpen}
        records={records}
        onClose={onCloseDrawer}
        onStartWrite={(trigger) => onOpenSlip({ kind: "note", trigger })}
      />

      {statusMessage && (
        <p className={styles.statusToast} role="status">
          {statusMessage}
        </p>
      )}
    </>,
    document.querySelector(".in-app") ?? document.body,
  );
}
