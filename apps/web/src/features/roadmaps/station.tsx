"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { YardStage } from "@/features/journey/yard-stage";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { canAffordRopes } from "@/features/ropes/rope-budget";
import { firstLessonNumber, roadmapOf, studyHref, weekStates } from "./course-data";
import { Departures } from "./departures";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

const TRACKS = 5;
const TRAIN_KINDS = 6;
/** Từ khóa thứ tư thì nhắc nhẹ, không chặn (BR-59). */
const MANY_COURSES = 3;

const WEEK_STATE = { done: "templates.weekDone", current: "templates.weekCurrent" } as const;

const isMotionOff = () =>
  document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sân ga: chọn khóa là chọn một đoàn tàu. Ga chỉ có năm đường ray, khóa khác gọi vào từ bảng giờ. */
export function Station({
  templates,
  roadmaps,
  actions,
  children,
}: {
  templates: RoadmapTemplate[];
  roadmaps: RoadmapSummary[];
  actions: ReturnType<typeof useCourseActions>;
  /** Phần nằm giữa sân ga và bảng giờ. */
  children?: ReactNode;
}) {
  const { t } = usePreferences();
  const statusOf = useCourseStatus();
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** Khóa gọi từ bảng giờ, vào đường ray cuối. */
  const [calledId, setCalledId] = useState<string | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [week, setWeek] = useState(-1);
  const [drawn, setDrawn] = useState(() => typeof window !== "undefined" && canAffordRopes());
  const stageRef = useRef<HTMLElement>(null);

  const parked = templates.slice(0, TRACKS);
  const called = templates.find((template) => template.id === calledId);
  if (called && !parked.includes(called)) parked[TRACKS - 1] = called;
  const chosen = parked.find((template) => template.id === chosenId) ?? parked[0];
  if (!chosen) return children;

  const size = ({ weekCount, itemCount }: RoadmapTemplate) =>
    t("templates.size", { weeks: weekCount, items: itemCount });
  const roadmap = roadmapOf(roadmaps, chosen.id);
  const studyingCount = roadmaps.filter(({ status }) => status === "studying").length;

  function choose(id: string) {
    setChosenId(id);
    setIsFocused(true);
    if (id !== chosen?.id) setWeek(-1);
    // Đưa trọn luồng đèn vào màn hình; đang ở đúng chỗ thì lệnh này không làm gì.
    stageRef.current?.scrollIntoView({ block: "start", behavior: isMotionOff() ? "instant" : "smooth" });
  }

  function call(id: string) {
    setCalledId(id);
    choose(id);
  }

  return (
    <>
      <section className="station" ref={stageRef} aria-labelledby="station-title">
        <div className="section-head">
          <h2 id="station-title">{t("templates.heading")}</h2>
          <p>
            {t("templates.intro")}
            {templates.length > TRACKS && (
              <>
                {" "}
                <a href="#departures-title">{t("templates.more", { count: templates.length - TRACKS })}</a>
              </>
            )}
          </p>
        </div>
        <YardStage
          courses={parked.map((template) => {
            const own = roadmapOf(roadmaps, template.id);
            return {
              id: template.id,
              title: template.title,
              note: own ? statusOf(own) : size(template),
              color: templates.indexOf(template) % TRAIN_KINDS,
              weeks: weekStates(template, own),
            };
          })}
          selectedId={chosen.id}
          week={week}
          isFocused={isFocused}
          departing={actions.boarding}
          drawn={drawn}
          onSelect={choose}
          onWeek={setWeek}
          onLeave={() => setIsFocused(false)}
          onUnavailable={() => setDrawn(false)}
        >
          <div className="ticket" key={chosen.id}>
            <p className="note">
              {size(chosen)}
              {roadmap && `. ${statusOf(roadmap)}`}
            </p>
            <h3 id="ticket-title">{chosen.title}</h3>
            <p>{chosen.description}</p>
            {!roadmap && studyingCount >= MANY_COURSES && (
              <p className="ticket-nudge">{t("courses.many", { count: studyingCount })}</p>
            )}
            <MainAction template={chosen} roadmap={roadmap} actions={actions} />
            <h4>{t("templates.route", { weeks: chosen.weekCount })}</h4>
            {drawn ? (
              <WeekPicker template={chosen} roadmap={roadmap} week={week} onWeek={setWeek} />
            ) : (
              <ol className="ticket-route">
                {weekStates(chosen, roadmap).map(({ name, state }, index) => (
                  <li key={name} data-state={state}>
                    <details>
                      <summary>
                        {name}
                        {state !== "todo" && <span className="note"> ({t(WEEK_STATE[state])})</span>}
                      </summary>
                      <WeekLessons template={chosen} week={index} />
                    </details>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </YardStage>
      </section>
      {children}
      <Departures templates={templates} roadmaps={roadmaps} size={size} onCall={call} />
    </>
  );
}

export const previewHref = (templateId: string, number: number) => `/roadmaps/preview/${templateId}/${number}`;

/** Lộ trình đã nằm trên sàn ga, nên vé chỉ còn số tuần và các bài của tuần đang mở. */
function WeekPicker({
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
    <>
      <div className="ticket-weeks" role="group" aria-label={t("templates.route", { weeks: weeks.length })}>
        {weeks.map(({ name, state }, index) => (
          <button
            key={name}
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
            <h5>{t("courses.next", { position: week + 1, name: open.name })}</h5>
            <WeekLessons template={template} week={week} />
          </>
        ) : (
          <p className="note">{t("templates.routeHint")}</p>
        )}
      </div>
    </>
  );
}

function WeekLessons({ template, week }: { template: RoadmapTemplate; week: number }) {
  return (
    <ul>
      {template.weeks[week]!.items.map((item, index) => (
        <li key={item.title}>
          <Link href={previewHref(template.id, firstLessonNumber(template, week) + index)}>{item.title}</Link>
        </li>
      ))}
    </ul>
  );
}

/** Nút lớn trên vé: chưa học thì lên tàu, đã có thì học tiếp đúng chỗ, không tạo thêm lộ trình (BR-56). */
function MainAction({
  template,
  roadmap,
  actions,
}: {
  template: RoadmapTemplate;
  roadmap: RoadmapSummary | undefined;
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t } = usePreferences();
  const shared = { className: "button journey-continue", "aria-describedby": "ticket-title" };
  if (!roadmap) {
    return (
      <>
        <button
          type="button"
          {...shared}
          aria-busy={actions.boarding}
          aria-disabled={actions.busy}
          onClick={() => void actions.board(template.id)}
        >
          {t("templates.use")}
        </button>
        <p className="ticket-other">
          <Link href={previewHref(template.id, 1)}>{t("courses.preview")}</Link>
        </p>
      </>
    );
  }
  if (roadmap.status === "paused") {
    return (
      <button type="button" {...shared} aria-disabled={actions.busy} onClick={() => void actions.resume(roadmap)}>
        {t("journey.continue")}
      </button>
    );
  }
  return (
    <>
      <Link {...shared} href={studyHref(roadmap)}>
        {t(roadmap.nextStep ? "journey.continue" : "courses.openRoadmap")}
      </Link>
      <p className="ticket-other">
        <button
          type="button"
          className="text-link"
          aria-disabled={actions.busy}
          onClick={() => void actions.restart(roadmap)}
        >
          {t("courses.restart")}
        </button>
        <span>{t("courses.restartHint")}</span>
      </p>
    </>
  );
}
