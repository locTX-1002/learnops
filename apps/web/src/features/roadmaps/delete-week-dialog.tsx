"use client";

import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapWeek } from "./roadmap-data";
import { useWeekTitle } from "./use-week-title";

/** Chỉ hỏi khi tuần còn mục: người dùng phải chọn mục đi đâu. targetWeekId null nghĩa là vào thùng rác cùng tuần. */
export function DeleteWeekDialog({
  week,
  otherWeeks,
  onConfirm,
  onClose,
}: {
  week: RoadmapWeek;
  otherWeeks: RoadmapWeek[];
  onConfirm: (targetWeekId: string | null) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const suggested = otherWeeks.findLast((other) => other.position < week.position) ?? otherWeeks[0];
  const [target, setTarget] = useState(suggested?.id ?? "");
  const [moves, setMoves] = useState(suggested !== undefined);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="delete-week-title" onCancel={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(moves ? target : null);
        }}
      >
        <h2 id="delete-week-title">{t("roadmap.deleteWeekTitle", { week: weekTitle(week) })}</h2>
        <fieldset>
          <legend>{t("roadmap.deleteWeekItems", { count: week.items.length })}</legend>
          {suggested && (
            <div className="option">
              <label>
                <input type="radio" name="items" checked={moves} onChange={() => setMoves(true)} />
                {t("roadmap.moveItemsTo")}
              </label>
              <select
                aria-label={t("roadmap.targetWeek")}
                value={target}
                onChange={(event) => {
                  setTarget(event.target.value);
                  setMoves(true);
                }}
              >
                {otherWeeks.map((other) => (
                  <option key={other.id} value={other.id}>
                    {weekTitle(other)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="option">
            <label>
              <input type="radio" name="items" checked={!moves} onChange={() => setMoves(false)} />
              {t("roadmap.trashItemsToo")}
            </label>
          </div>
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onClose}>
            {t("roadmap.cancel")}
          </button>
          <button className="button">{t("roadmap.deleteWeek")}</button>
        </div>
      </form>
    </dialog>
  );
}
