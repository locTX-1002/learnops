"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useApiData } from "@/features/api/use-api-data";
import type { Problem } from "@/features/auth/auth-client";
import { YardStage } from "@/features/journey/yard-stage";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { canAffordRopes } from "@/features/ropes/rope-budget";
import { CreateRoadmap } from "./create-roadmap";
import { ProblemMessage } from "./problem-message";
import type { RoadmapTemplate } from "./roadmap-data";
import { plainText } from "./search-text";

const TRACKS = 5;
const TRAIN_KINDS = 6;

/** Sân ga: chọn khóa là chọn một đoàn tàu. Ga chỉ có năm đường ray, khóa khác gọi vào từ bảng giờ. */
export function TemplateList() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { data, problem: loadProblem, load } = useApiData<{ items: RoadmapTemplate[] }>("roadmap-templates");
  const [createProblem, setCreateProblem] = useState<Problem | null>(null);
  const [creating, setCreating] = useState(false);
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** Khóa gọi từ bảng giờ, vào đường ray cuối. */
  const [calledId, setCalledId] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(() => typeof window !== "undefined" && canAffordRopes());
  // Bấm đúp tới trước khi React vẽ lại, nên state chưa kịp chặn lần bấm thứ hai (TC-158).
  const busy = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const templates = data?.items ?? [];
  const problem = createProblem ?? loadProblem;
  const parked = templates.slice(0, TRACKS);
  const called = templates.find((template) => template.id === calledId);
  if (called && !parked.includes(called)) parked[TRACKS - 1] = called;
  const chosen = parked.find((template) => template.id === chosenId) ?? parked[0];
  const size = ({ weekCount, itemCount }: RoadmapTemplate) =>
    t("templates.size", { weeks: weekCount, items: itemCount });

  async function board(templateId: string) {
    if (busy.current) return;
    busy.current = true;
    setCreating(true);
    setCreateProblem(null);
    const result = await callApi<{ id: string }>("POST", "roadmaps/from-template", locale, { templateId });
    if (result.ok) {
      router.push(`/roadmaps/${result.data.id}`);
      return;
    }
    busy.current = false;
    setCreating(false);
    setCreateProblem(result.problem);
  }

  function call(id: string) {
    setCalledId(id);
    setChosenId(id);
    stageRef.current?.scrollIntoView({ block: "start" });
  }

  return (
    <div className="templates" ref={stageRef}>
      <title>{t("templates.pageTitle")}</title>
      <div className="dashboard-head">
        <h1>{t("templates.heading")}</h1>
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
      {problem && <ProblemMessage problem={problem} onReload={data ? undefined : load} />}
      {!data && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("roadmap.loading")}</span>
        </div>
      )}
      {chosen && (
        <YardStage
          courses={parked.map((template) => ({
            id: template.id,
            title: template.title,
            note: size(template),
            color: templates.indexOf(template) % TRAIN_KINDS,
          }))}
          selectedId={chosen.id}
          departing={creating}
          drawn={drawn}
          onSelect={setChosenId}
          onUnavailable={() => setDrawn(false)}
        >
          <div className="ticket" key={chosen.id}>
            <p className="note">{size(chosen)}</p>
            <h2 id="ticket-title">{chosen.title}</h2>
            <p>{chosen.description}</p>
            <button
              type="button"
              className="button journey-continue"
              aria-describedby="ticket-title"
              aria-busy={creating}
              aria-disabled={creating}
              onClick={() => void board(chosen.id)}
            >
              {t("templates.use")}
            </button>
            <h3>{t("templates.route", { weeks: chosen.weekCount })}</h3>
            <ol className="ticket-route">
              {chosen.weeks.map((week) => (
                <li key={week.name}>
                  <details>
                    <summary>{week.name}</summary>
                    <ul>
                      {week.items.map((item) => (
                        <li key={item.title}>{item.title}</li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </YardStage>
      )}
      {data && <Departures templates={templates} size={size} onCall={call} />}
      <p>
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </p>
    </div>
  );
}

function Departures({
  templates,
  size,
  onCall,
}: {
  templates: RoadmapTemplate[];
  size: (template: RoadmapTemplate) => string;
  onCall: (id: string) => void;
}) {
  const { t } = usePreferences();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const words = plainText(search);
  const found = templates.filter(({ title, description }) => plainText(`${title} ${description}`).includes(words));
  return (
    <section className="departures" aria-labelledby="departures-title">
      <div className="section-head">
        <h2 id="departures-title">{t("templates.board")}</h2>
        <p role="status">{t("templates.found", { count: found.length })}</p>
      </div>
      <label htmlFor="course-search">{t("templates.search")}</label>
      <input
        id="course-search"
        type="search"
        autoComplete="off"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {found.length > 0 ? (
        <ul>
          {found.map((template) => (
            <li key={template.id}>
              <button type="button" onClick={() => onCall(template.id)}>
                <strong>{template.title}</strong>
                <span>{template.description}</span>
                <span>{size(template)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p>{t("templates.notFound")}</p>
          <CreateRoadmap
            key={search}
            initialTitle={search.trim()}
            submitLabel={t("roadmaps.create")}
            onCreated={(id) => router.push(`/roadmaps/${id}`)}
          />
        </>
      )}
    </section>
  );
}
