"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApiData } from "@/features/api/use-api-data";
import { RoadmapRope } from "@/features/dashboard/roadmap-rope";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useUndo } from "@/features/undo/undo-provider";
import { CreateRoadmap } from "./create-roadmap";
import { ProblemMessage } from "./problem-message";
import { ropeColor, type RoadmapSummary } from "./roadmap-data";

export function RoadmapList() {
  const { t } = usePreferences();
  const router = useRouter();
  const { undoneCount } = useUndo();
  const { data, problem, load } = useApiData<{ items: RoadmapSummary[] }>("roadmaps", undoneCount);
  const roadmaps = data?.items;

  const ids = roadmaps?.map((roadmap) => roadmap.id) ?? [];
  return (
    <div className="roadmap-list">
      <title>{t("roadmaps.pageTitle")}</title>
      <div className="dashboard-head">
        <h1>{t("roadmaps.heading")}</h1>
        <p>
          <Link href="/roadmaps/templates">{t("roadmaps.chooseTemplate")}</Link>
        </p>
      </div>
      {problem && <ProblemMessage problem={problem} onReload={load} />}
      {!roadmaps && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("roadmap.loading")}</span>
        </div>
      )}
      {roadmaps && roadmaps.length > 0 && (
        <ul>
          {roadmaps.map((roadmap) => (
            <li key={roadmap.id}>
              <div className="roadmap-title">
                <h2>
                  <Link href={`/roadmaps/${roadmap.id}`}>{roadmap.title}</Link>
                </h2>
                <p>
                  {roadmap.percent === null ? (
                    t("dashboard.weekEmpty")
                  ) : (
                    <>
                      <strong>{roadmap.percent}%</strong>{" "}
                      {t("dashboard.itemsDone", { done: roadmap.doneCount, total: roadmap.totalCount })}
                    </>
                  )}
                </p>
              </div>
              <RoadmapRope
                weeks={[wholeRope(roadmap)]}
                currentWeekId={roadmap.id}
                color={ropeColor(ids, roadmap.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {roadmaps && (
        <section aria-labelledby="new-roadmap-title">
          <h2 id="new-roadmap-title">{t("roadmaps.newTitle")}</h2>
          <CreateRoadmap submitLabel={t("roadmaps.create")} onCreated={(id) => router.push(`/roadmaps/${id}`)} />
        </section>
      )}
    </div>
  );
}

/** Danh sách không kèm từng tuần, nên cả lộ trình là một đoạn dây. */
function wholeRope({ id, percent, doneCount, totalCount }: RoadmapSummary) {
  const state = totalCount === 0 ? "empty" : doneCount === totalCount ? "done" : "current";
  return { id, position: 1, name: null, percent, doneCount, totalCount, state } as const;
}
