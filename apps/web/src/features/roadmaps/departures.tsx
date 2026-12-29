"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { LENGTHS, matchesFilter, NO_FILTER, roadmapOf } from "./course-data";
import { CreateRoadmap } from "./create-roadmap";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import { plainText } from "./search-text";
import { useCourseStatus } from "./use-course-status";

const FILTERS = [
  ["category", ["programming", "languages"]],
  ["level", ["beginner", "intermediate", "advanced"]],
  ["length", LENGTHS],
] as const;

/** Bảng giờ: mọi khóa, tìm không dấu và lọc. Bấm một khóa thì tàu của khóa đó vào sân ga. */
export function Departures({
  templates,
  roadmaps,
  size,
  onCall,
}: {
  templates: RoadmapTemplate[];
  roadmaps: RoadmapSummary[];
  size: (template: RoadmapTemplate) => string;
  onCall: (id: string) => void;
}) {
  const { t } = usePreferences();
  const router = useRouter();
  const statusOf = useCourseStatus();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(NO_FILTER);
  const words = plainText(search);
  const filtering = Object.values(filter).some(Boolean);
  const found = templates.filter(
    (template) =>
      matchesFilter(template, filter) && plainText(`${template.title} ${template.description}`).includes(words),
  );
  return (
    <section className="departures" aria-labelledby="departures-title">
      <div className="section-head">
        <h2 id="departures-title">{t("templates.board")}</h2>
        <p role="status">{t("templates.found", { count: found.length })}</p>
      </div>
      <div className="course-filters">
        <div>
          <label htmlFor="course-search">{t("templates.search")}</label>
          <input
            id="course-search"
            type="search"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {FILTERS.map(([name, options]) => (
          <div key={name}>
            <label htmlFor={`filter-${name}`}>{t(`courses.${name}`)}</label>
            <select
              id={`filter-${name}`}
              value={filter[name]}
              onChange={(event) => setFilter({ ...filter, [name]: event.target.value })}
            >
              <option value="">{t("courses.any")}</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {t(`courses.${option}`)}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {found.length > 0 ? (
        <ul>
          {found.map((template) => {
            const roadmap = roadmapOf(roadmaps, template.id);
            return (
              <li key={template.id}>
                <button type="button" onClick={() => onCall(template.id)}>
                  <strong>{template.title}</strong>
                  <span>{template.description}</span>
                  <span className="course-facts">
                    <span>{size(template)}</span>
                    <span data-status={roadmap?.status}>{statusOf(roadmap)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="no-course">
          <p>{t(filtering ? "courses.noMatch" : "templates.notFound")}</p>
          {filtering ? (
            <button type="button" className="button" onClick={() => setFilter(NO_FILTER)}>
              {t("courses.clearFilter")}
            </button>
          ) : (
            <CreateRoadmap
              key={search}
              initialTitle={search.trim()}
              submitLabel={t("roadmaps.create")}
              onCreated={(id) => router.push(`/roadmaps/${id}`)}
            />
          )}
        </div>
      )}
    </section>
  );
}
