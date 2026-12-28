"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApiData } from "@/features/api/use-api-data";
import { TrackProgress } from "@/features/journey/track-progress";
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
          <Link className="button" href="/roadmaps/templates">{t("roadmaps.chooseTemplate")}</Link>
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
              <TrackProgress percent={roadmap.percent ?? 0} color={ropeColor(ids, roadmap.id)} />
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
