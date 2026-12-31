"use client";

import Link from "next/link";
import { useState } from "react";
import {
  blockingWeek,
  type HomeworkDraft,
} from "@/features/homeworks/homework-data";
import { HomeworkForm } from "@/features/homeworks/homework-form";
import {
  LockedNotice,
  WeekHomeworkRow,
} from "@/features/homeworks/week-homework";
import { useItemDetails } from "@/features/items/use-item-details";
import { isPlayable } from "@/features/play/play-keys";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { InlineEdit } from "./inline-edit";
import {
  MAX_TITLE_LENGTH,
  MAX_WEEK_NAME_LENGTH,
  type RoadmapItem,
  type RoadmapWeek,
} from "./roadmap-data";
import { useWeekTitle } from "./use-week-title";
import { WeekFlashcardsTrigger } from "./week-flashcards";

export interface WeekActions {
  renameWeek: (week: RoadmapWeek, name: string) => Promise<boolean>;
  moveWeek: (week: RoadmapWeek, step: -1 | 1) => void;
  deleteWeek: (week: RoadmapWeek) => void;
  addItem: (week: RoadmapWeek, title: string) => Promise<boolean>;
  renameItem: (item: RoadmapItem, title: string) => Promise<boolean>;
  setStatus: (item: RoadmapItem, status: RoadmapItem["status"]) => void;
  moveItem: (item: RoadmapItem, target: RoadmapWeek, position: number) => void;
  deleteItem: (item: RoadmapItem, week: RoadmapWeek) => void;
  addHomework: (week: RoadmapWeek, draft: HomeworkDraft) => Promise<boolean>;
}

export function WeekSection({
  week,
  weeks,
  editing,
  open,
  onToggle,
  actions,
}: {
  week: RoadmapWeek;
  weeks: RoadmapWeek[];
  /** Đang sửa lộ trình. Lúc học thì ẩn các nút sửa. */
  editing: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  actions: WeekActions;
}) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const [renaming, setRenaming] = useState(false);
  const [addingHomework, setAddingHomework] = useState(false);
  const title = weekTitle(week);
  const waiting = blockingWeek(weeks, week.position);

  return (
    <section
      className="week"
      id={`week-${week.id}`}
      aria-labelledby={`week-title-${week.id}`}
    >
      <div className="week-head">
        <h2 id={`week-title-${week.id}`} tabIndex={-1}>
          {editing ? (
            title
          ) : (
            <button
              type="button"
              className="week-toggle"
              aria-expanded={open}
              onClick={() => onToggle(!open)}
            >
              {title}
            </button>
          )}
        </h2>
        {week.percent !== null && <span className="note">{week.percent}%</span>}
        {waiting && <span className="note">{t("homework.weekClosed")}</span>}
        {editing && (
          <ActionsMenu
            id={`menu-${week.id}`}
            label={t("roadmap.actionsFor", { name: title })}
          >
            <button type="button" onClick={() => setRenaming(true)}>
              {t("roadmap.rename")}
            </button>
            {!week.homework && (
              <button type="button" onClick={() => setAddingHomework(true)}>
                {t("homework.add")}
              </button>
            )}
            {week.position > 1 && (
              <button type="button" onClick={() => actions.moveWeek(week, -1)}>
                {t("roadmap.up")}
              </button>
            )}
            {week.position < weeks.length && (
              <button type="button" onClick={() => actions.moveWeek(week, 1)}>
                {t("roadmap.down")}
              </button>
            )}
            <button type="button" onClick={() => actions.deleteWeek(week)}>
              {t("roadmap.delete")}
            </button>
          </ActionsMenu>
        )}
      </div>
      {editing && renaming && (
        <InlineEdit
          label={t("roadmap.weekName")}
          initial={week.name ?? ""}
          maxLength={MAX_WEEK_NAME_LENGTH}
          allowEmpty
          wrong={t("roadmap.weekNameWrong")}
          onSave={async (name) => {
            const saved = await actions.renameWeek(week, name);
            if (saved) setRenaming(false);
            return saved;
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
      {open && (
        <>
          {waiting && week.position === waiting.position + 1 && (
            <LockedNotice
              homeworkId={waiting.homework!.id}
              position={waiting.position}
            />
          )}
          {week.items.length === 0 ? (
            <p className="note">{t("roadmap.weekEmpty")}</p>
          ) : (
            <ul className="checklist">
              {week.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  week={week}
                  weeks={weeks}
                  locked={waiting !== null}
                  editing={editing}
                  actions={actions}
                />
              ))}
            </ul>
          )}
          {week.homework && <WeekHomeworkRow homework={week.homework} />}
          {!editing && week.items.length > 0 && <WeekFlashcardsTrigger week={week} />}
          {editing && addingHomework && !week.homework && (
            <HomeworkForm
              items={week.items}
              onSave={async (draft) => {
                const saved = await actions.addHomework(week, draft);
                if (saved) setAddingHomework(false);
                return saved;
              }}
              onCancel={() => setAddingHomework(false)}
            />
          )}
          {editing && (
            <InlineEdit
              label={t("roadmap.addItemTo", { week: title })}
              placeholder={t("roadmap.addItem")}
              maxLength={MAX_TITLE_LENGTH}
              wrong={t("roadmap.titleWrong")}
              onSave={(value) => actions.addItem(week, value)}
            />
          )}
        </>
      )}
    </section>
  );
}

function ItemRow({
  item,
  week,
  weeks,
  locked,
  editing,
  actions,
}: {
  item: RoadmapItem;
  week: RoadmapWeek;
  weeks: RoadmapWeek[];
  /** Tuần chưa mở: xem trước và đánh dấu đang làm được, tích xong thì chưa (BR-51). */
  locked: boolean;
  editing: boolean;
  actions: WeekActions;
}) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const [renaming, setRenaming] = useState(false);
  const { toggle, panel } = useItemDetails(item);
  const facts = [
    item.status === "in_progress" && t("dashboard.inProgress"),
    item.noteCount > 0 && t("dashboard.notes", { count: item.noteCount }),
    item.errorLogCount > 0 &&
      t("dashboard.errors", { count: item.errorLogCount }),
  ].filter(Boolean);

  if (editing && renaming) {
    return (
      <li>
        <InlineEdit
          label={t("roadmap.itemName")}
          initial={item.title}
          maxLength={MAX_TITLE_LENGTH}
          wrong={t("roadmap.titleWrong")}
          onSave={async (title) => {
            const saved = await actions.renameItem(item, title);
            if (saved) setRenaming(false);
            return saved;
          }}
          onCancel={() => setRenaming(false)}
        />
      </li>
    );
  }
  return (
    <li>
      <input
        type="checkbox"
        aria-label={item.title}
        checked={item.status === "done"}
        disabled={locked && item.status !== "done"}
        onChange={() =>
          actions.setStatus(item, item.status === "done" ? "todo" : "done")
        }
      />
      <Link href={`/items/${item.id}`}>{item.title}</Link>
      {isPlayable(item.playKey) && <span className="play-chip">{t("play.hasPlay")}</span>}
      {facts.length > 0 && <span className="note">{facts.join(", ")}</span>}
      {toggle}
      {editing && (
        <ActionsMenu
          id={`menu-${item.id}`}
          label={t("roadmap.actionsFor", { name: item.title })}
        >
          <button type="button" onClick={() => setRenaming(true)}>
            {t("roadmap.rename")}
          </button>
          {item.status !== "done" && (
            <button
              type="button"
              onClick={() =>
                actions.setStatus(
                  item,
                  item.status === "in_progress" ? "todo" : "in_progress",
                )
              }
            >
              {t(
                item.status === "in_progress"
                  ? "roadmap.markTodo"
                  : "roadmap.markInProgress",
              )}
            </button>
          )}
          {item.position > 1 && (
            <button
              type="button"
              onClick={() => actions.moveItem(item, week, item.position - 1)}
            >
              {t("roadmap.up")}
            </button>
          )}
          {item.position < week.items.length && (
            <button
              type="button"
              onClick={() => actions.moveItem(item, week, item.position + 1)}
            >
              {t("roadmap.down")}
            </button>
          )}
          {weeks.length > 1 && (
            <label>
              {t("roadmap.moveToWeek")}
              <select
                value=""
                onChange={(event) => {
                  const target = weeks.find(
                    (other) => other.id === event.target.value,
                  );
                  if (target)
                    actions.moveItem(item, target, target.items.length + 1);
                }}
              >
                <option value="" disabled>
                  {t("roadmap.chooseWeek")}
                </option>
                {weeks
                  .filter((other) => other.id !== week.id)
                  .map((other) => (
                    <option key={other.id} value={other.id}>
                      {weekTitle(other)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <button type="button" onClick={() => actions.deleteItem(item, week)}>
            {t("roadmap.delete")}
          </button>
        </ActionsMenu>
      )}
      {panel}
    </li>
  );
}
