"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useItemDetails } from "@/features/items/use-item-details";
import { isHomeworkDue } from "@/features/homeworks/homework-data";
import { WeekHomeworkRow } from "@/features/homeworks/week-homework";
import { useWeekTitle } from "@/features/roadmaps/use-week-title";
import { weekFact } from "@/features/roadmaps/week-fact";
import { JourneyMap } from "@/features/journey/journey-map";
import { canAffordScene } from "@/features/journey/scene-budget";
import type { DashboardItem, DashboardRoadmap, DashboardWeek } from "./dashboard-data";
import { TrackLine } from "./track-line";

export function RoadmapProgress({
  roadmap,
  color,
  templateId,
  saving,
  onToggle,
  onNextWeek,
}: {
  roadmap: DashboardRoadmap;
  color: number;
  templateId: string | null;
  saving: ReadonlySet<string>;
  onToggle: (item: DashboardItem) => Promise<void>;
  onNextWeek: () => void;
}) {
  const { t } = usePreferences();
  const { currentWeek, weeks } = roadmap;
  const weekTitle = useWeekTitle();
  const homework = currentWeek?.homework;
  // Đủ mục mà còn bài tập chưa nộp ở tuần nào đó thì chưa phải đã xong cả lộ trình.
  const finished =
    roadmap.totalCount > 0 &&
    roadmap.doneCount === roadmap.totalCount &&
    weeks.every((week) => week.state === "done" || week.state === "empty");
  const weekDone = currentWeek !== null && weeks.find((week) => week.id === currentWeek.id)?.state === "done";

  // Trang chỉ vẽ phần này sau khi có dữ liệu ở trình duyệt, nên hỏi máy ngay lần đầu mà không lệch với bản máy chủ.
  const [drawn, setDrawn] = useState(() => weeks.length > 0 && canAffordScene());
  const [hasRetried, setHasRetried] = useState(false);
  // Cùng thứ tự với API (BR-57): mục đang làm trước, rồi mục chưa làm.
  const next =
    currentWeek?.items.find((item) => item.status === "in_progress") ??
    currentWeek?.items.find((item) => item.status === "todo");
  const homeworkNext = !next && homework && isHomeworkDue({ homework }) ? homework : null;

  const weekHref = (week: DashboardWeek) => `/roadmaps/${roadmap.id}#week-${week.id}`;

  const title = (
    <div className="roadmap-title">
      <h2 id={`roadmap-${roadmap.id}`}>
        <Link href={`/roadmaps/${roadmap.id}`}>{roadmap.title}</Link>
      </h2>
      {roadmap.percent !== null && (
        <p>
          <strong>{roadmap.percent}%</strong>{" "}
          {t("dashboard.itemsDone", { done: roadmap.doneCount, total: roadmap.totalCount })}
        </p>
      )}
    </div>
  );
  const continueLink = (
    <>
      {next && (
        <Link className="button secondary journey-continue" href={`/items/${next.id}`}>
          {t("journey.continue")}: {next.title}
        </Link>
      )}
      {homeworkNext && (
        <Link className="button secondary journey-continue" href={`/homeworks/${homeworkNext.id}`}>
          {t("homework.doNow")}
        </Link>
      )}
    </>
  );
  const body = (
    <div className="roadmap-body">
      <div>
        {currentWeek && (
          <>
            <h3>{weekTitle(currentWeek)}</h3>
            <ul className="checklist">
              {currentWeek.items.map((item) => (
                <WeekItem key={item.id} item={item} saving={saving.has(item.id)} onToggle={onToggle} />
              ))}
            </ul>
            {homework && <WeekHomeworkRow homework={homework} />}
          </>
        )}
        <p role="status">{finished ? t("dashboard.roadmapDone") : weekDone ? t("dashboard.weekDone") : homeworkNext ? t("homework.onlyHomeworkLeft") : ""}</p>
        {weekDone && !finished && (
          <button type="button" className="button" onClick={onNextWeek}>
            {t("dashboard.nextWeek")}
          </button>
        )}
      </div>
      {weeks.length > 0 && (
        <ol className="weeks" aria-label={t("dashboard.weeks")}>
          {weeks.map((week) => (
            <li key={week.id} data-state={week.state} aria-current={week.id === currentWeek?.id ? "step" : undefined}>
              <Link href={weekHref(week)}>{weekTitle(week)}</Link>
              <span>
                {weekFact(week, week.id === currentWeek?.id ? currentWeek : {}, t)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  if (drawn && weeks.length > 0) {
    return (
      <section className="roadmap" aria-labelledby={`roadmap-${roadmap.id}`}>
        <JourneyMap
          key={hasRetried ? "retry" : "first"}
          alwaysNight
          weeks={weeks}
          currentWeekId={currentWeek?.id ?? null}
          color={color}
          templateId={templateId}
          items={currentWeek?.items ?? []}
          onToggle={onToggle}
          weekHref={weekHref}
          // Card đồ họa đôi khi hụt ở lần đầu: thử lại một lần rồi mới về đường ray phẳng.
          onUnavailable={() => (hasRetried ? setDrawn(false) : setHasRetried(true))}
        >
          <p className="note">
            {currentWeek ? t("journey.at", { position: currentWeek.position }) : t("journey.arrived")}
          </p>
          {title}
          {continueLink}
          {body}
        </JourneyMap>
      </section>
    );
  }
  return (
    <section className="roadmap" aria-labelledby={`roadmap-${roadmap.id}`}>
      {title}
      {weeks.length === 0 ? (
        <p className="note">{t("dashboard.noWeeks")}</p>
      ) : (
        <TrackLine weeks={weeks} currentWeekId={currentWeek?.id ?? null} color={color} weekHref={weekHref} />
      )}
      {continueLink}
      {body}
    </section>
  );
}

function WeekItem({
  item,
  saving,
  onToggle,
}: {
  item: DashboardItem;
  saving: boolean;
  onToggle: (item: DashboardItem) => void;
}) {
  const { toggle, panel } = useItemDetails(item);
  return (
    <li>
      <label>
        <input type="checkbox" checked={item.status === "done"} aria-disabled={saving} onChange={() => onToggle(item)} />
        <span>{item.title}</span>
      </label>
      <ItemFacts item={item} />
      {toggle}
      {panel}
    </li>
  );
}

function ItemFacts({ item }: { item: DashboardItem }) {
  const { t } = usePreferences();
  const facts = [
    item.status === "in_progress" && t("dashboard.inProgress"),
    item.noteCount > 0 && t("dashboard.notes", { count: item.noteCount }),
    item.errorLogCount > 0 && t("dashboard.errors", { count: item.errorLogCount }),
  ].filter(Boolean);
  return facts.length > 0 && <span className="note">{facts.join(", ")}</span>;
}
