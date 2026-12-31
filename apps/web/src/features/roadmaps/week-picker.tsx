"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { firstLessonNumber, previewHref, weekStates } from "./course-data";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";

const WEEK_STATE = { done: "templates.weekDone", current: "templates.weekCurrent" } as const;

/** Số tuần trong cuống vé: phân biệt xong, đang học và chưa học bằng cả ký hiệu và viền. */
export function WeekPicker({
  template,
  roadmap,
  week,
  onWeek,
}: {
  template: RoadmapTemplate;
  roadmap: RoadmapSummary | undefined;
  week: number;
  onWeek: (week: number) => void;
}) {
  const { t } = usePreferences();
  const weeks = weekStates(template, roadmap);
  const open = weeks[week];
  return (
    <div className="week-picker">
      <div className="ticket-weeks" role="group" aria-label={t("templates.route", { weeks: weeks.length })}>
        {weeks.map(({ name, state }, index) => (
          <button
            key={`${index}-${name}`}
            type="button"
            data-state={state}
            aria-pressed={index === week}
            aria-label={[t("courses.next", { position: index + 1, name }), state !== "todo" && t(WEEK_STATE[state])]
              .filter(Boolean)
              .join(", ")}
            onClick={() => onWeek(index === week ? -1 : index)}
          >
            {index + 1}
          </button>
        ))}
      </div>
      <div className="ticket-week" role="status">
        {open ? (
          <>
            <h3>{t("courses.next", { position: week + 1, name: open.name })}</h3>
            <WeekLessons template={template} week={week} />
          </>
        ) : (
          <p className="note">{t("templates.routeHint")}</p>
        )}
      </div>
    </div>
  );
}

export function WeekLessons({ template, week }: { template: RoadmapTemplate; week: number }) {
  const entry = template.weeks[week];
  if (!entry) return null;
  return (
    <ul>
      {entry.items.map((item, index) => (
        <li key={`${index}-${item.title}`}>
          <Link href={previewHref(template.id, firstLessonNumber(template, week) + index)}>{item.title}</Link>
        </li>
      ))}
    </ul>
  );
}
