"use client";

import { useEffect, useRef, useState } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import type { RoadmapDetail, RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { useWeekTitle } from "@/features/roadmaps/use-week-title";

export interface PickedItem {
  id: string;
  title: string;
}

/** Chọn một mục học: chọn lộ trình rồi chọn mục. Dùng để gắn ghi chú, gắn lỗi và lọc danh sách. */
export function ItemPicker({
  title,
  submitLabel,
  onPick,
  onClose,
}: {
  title: string;
  submitLabel: string;
  onPick: (item: PickedItem) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { data, problem, load } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const withItems = data?.items.filter((roadmap) => roadmap.totalCount > 0);
  const [chosen, setChosen] = useState<string | null>(null);
  const roadmapId = chosen ?? withItems?.[0]?.id;

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="picker-title" onCancel={onClose}>
      <h2 id="picker-title">{title}</h2>
      {problem && <ProblemMessage problem={problem} onReload={load} />}
      {withItems?.length === 0 && <p>{t("picker.empty")}</p>}
      {withItems && roadmapId && (
        <label className="option">
          {t("picker.roadmap")}
          <select value={roadmapId} onChange={(event) => setChosen(event.target.value)}>
            {withItems.map((roadmap) => (
              <option key={roadmap.id} value={roadmap.id}>
                {roadmap.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {roadmapId ? (
        <ItemChoice key={roadmapId} roadmapId={roadmapId} submitLabel={submitLabel} onPick={onPick} onClose={onClose} />
      ) : (
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onClose}>
            {t("roadmap.cancel")}
          </button>
        </div>
      )}
    </dialog>
  );
}

function ItemChoice({
  roadmapId,
  submitLabel,
  onPick,
  onClose,
}: {
  roadmapId: string;
  submitLabel: string;
  onPick: (item: PickedItem) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const { data: roadmap, problem, load } = useApiData<RoadmapDetail>(`roadmaps/${roadmapId}`);
  const [itemId, setItemId] = useState("");
  const picked = roadmap?.weeks.flatMap((week) => week.items).find((item) => item.id === itemId);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (picked) onPick({ id: picked.id, title: picked.title });
      }}
    >
      {problem && <ProblemMessage problem={problem} onReload={load} />}
      <label className="option">
        {t("picker.item")}
        <select required value={itemId} aria-busy={!roadmap} onChange={(event) => setItemId(event.target.value)}>
          <option value="" disabled>
            {t(roadmap ? "picker.choose" : "picker.loading")}
          </option>
          {roadmap?.weeks
            .filter((week) => week.items.length > 0)
            .map((week) => (
              <optgroup key={week.id} label={weekTitle(week)}>
                {week.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </label>
      <div className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          {t("roadmap.cancel")}
        </button>
        <button className="button" aria-disabled={!picked}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
