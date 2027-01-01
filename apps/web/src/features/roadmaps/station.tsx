"use client";

import { useRef, useState } from "react";
import { YardStage } from "@/features/journey/yard-stage";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { canAffordScene } from "@/features/journey/scene-budget";
import { roadmapOf, weekStates } from "./course-data";
import styles from "./courses-hero.module.css";
import { PrimaryCourseTicket } from "./primary-course-ticket";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

const TRACKS = 5;
const TRAIN_KINDS = 6;

const isMotionOff = () =>
  document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sắp xếp 5 đường ray: khóa đang học chính ở ray đầu, rồi tới các khóa đã học khác, phần còn lại lấp cho đủ 5. */
function pickTracks(
  templates: RoadmapTemplate[],
  roadmaps: RoadmapSummary[],
  primary: RoadmapSummary | undefined,
  calledId: string | null,
): RoadmapTemplate[] {
  const byId = new Map(templates.map((tpl) => [tpl.id, tpl]));
  const ordered: RoadmapTemplate[] = [];
  const push = (tpl: RoadmapTemplate | undefined) => {
    if (tpl && !ordered.includes(tpl) && ordered.length < TRACKS) ordered.push(tpl);
  };
  if (primary?.templateId) push(byId.get(primary.templateId));
  for (const rm of roadmaps) {
    if (rm.status === "studying" && rm.templateId) push(byId.get(rm.templateId));
  }
  for (const rm of roadmaps) {
    if (rm.templateId) push(byId.get(rm.templateId));
  }
  for (const tpl of templates) push(tpl);

  const called = calledId ? byId.get(calledId) : undefined;
  if (called && !ordered.includes(called) && ordered.length > 0) {
    ordered[Math.min(TRACKS, ordered.length) - 1] = called;
  }
  return ordered;
}

/** Sân ga 3D đầu trang Khóa học: chọn tàu là đổi tờ vé và chiếu đèn xuống lộ trình từng tuần. */
export function Station({
  templates,
  roadmaps,
  primary,
  chosenId,
  calledId,
  onChoose,
  actions,
}: {
  templates: RoadmapTemplate[];
  roadmaps: RoadmapSummary[];
  primary: RoadmapSummary | undefined;
  chosenId: string | null;
  calledId: string | null;
  onChoose: (templateId: string) => void;
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t, motionOff } = usePreferences();
  const statusOf = useCourseStatus();
  const [isFocused, setIsFocused] = useState(false);
  const [week, setWeek] = useState(-1);
  const [canDraw, setCanDraw] = useState(() => typeof window !== "undefined" && canAffordScene());
  const stageRef = useRef<HTMLElement>(null);

  const drawn = canDraw && !motionOff;
  const parked = pickTracks(templates, roadmaps, primary, calledId);
  const chosen = parked.find((tpl) => tpl.id === chosenId) ?? parked[0];
  if (!chosen) return null;

  const size = ({ weekCount, itemCount }: RoadmapTemplate) =>
    t("templates.size", { weeks: weekCount, items: itemCount });
  const roadmap = roadmapOf(roadmaps, chosen.id);
  const studyingCount = roadmaps.filter(({ status }) => status === "studying").length;

  function choose(id: string) {
    if (id !== chosen?.id) setWeek(-1);
    onChoose(id);
    setIsFocused(true);
    // Chỉ cuộn khi người dùng đang đứng sâu phía dưới trang để không cắt mất thanh header.
    const top = stageRef.current?.getBoundingClientRect().top ?? 0;
    if (top < -24 || top > 140) {
      stageRef.current?.scrollIntoView({ block: "start", behavior: isMotionOff() ? "instant" : "smooth" });
    }
  }

  return (
    <section className="station" ref={stageRef} aria-labelledby="courses-heading">
      <header className={styles.stationHead}>
        <h1 id="courses-heading" className={styles.heroTitle}>
          {t("roadmaps.heading")}
        </h1>
      </header>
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
        departing={Boolean(actions.boardingTemplateId)}
        drawn={drawn}
        onSelect={choose}
        onWeek={(next) => {
          setWeek(next);
          if (next >= 0 && drawn) setIsFocused(true);
        }}
        onLeave={() => setIsFocused(false)}
        onUnavailable={() => setCanDraw(false)}
      >
        <PrimaryCourseTicket
          roadmap={roadmap}
          template={chosen}
          studyingCount={studyingCount}
          week={week}
          onWeek={(next) => {
            setWeek(next);
            if (next >= 0 && drawn) setIsFocused(true);
          }}
          actions={actions}
        />
      </YardStage>
    </section>
  );
}
