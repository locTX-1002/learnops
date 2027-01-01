"use client";

import { useEffect, useRef } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonRecord } from "./in-lesson-types";
import { CloseIcon, FoldedStubCard } from "./lesson-margin-stub";
import drawerStyles from "./lesson-notebook-drawer.module.css";
import slipStyles from "./lesson-slip.module.css";

export function LessonNotebookDrawer({
  open,
  records,
  onClose,
  onStartWrite,
}: {
  open: boolean;
  records: readonly LessonRecord[];
  onClose: () => void;
  onStartWrite: (trigger: HTMLButtonElement) => void;
}) {
  const { t } = usePreferences();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;

  return (
    <aside
      id="lesson-notebook-drawer"
      className={drawerStyles.drawer}
      role="dialog"
      aria-modal="false"
      aria-label={t("inLesson.notebookTitle", { count: records.length })}
    >
      <div className={drawerStyles.drawerHead}>
        <h2>{t("inLesson.notebookTitle", { count: records.length })}</h2>
        <button ref={closeRef} type="button" className={slipStyles.closeBtn} aria-label={t("inLesson.closeNotebook")} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className={drawerStyles.drawerBody}>
        {records.length === 0 ? (
          <div className={drawerStyles.drawerEmpty}>
            <p>{t("inLesson.notebookEmpty")}</p>
            <button type="button" className="button" onClick={(event) => onStartWrite(event.currentTarget)}>
              {t("inLesson.notebookStart")}
            </button>
          </div>
        ) : (
          records.map((rec) => <FoldedStubCard key={`${rec.kind}:${rec.id}`} record={rec} />)
        )}
      </div>
    </aside>
  );
}
