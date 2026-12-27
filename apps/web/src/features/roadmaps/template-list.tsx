"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useApiData } from "@/features/api/use-api-data";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "./problem-message";
import type { RoadmapTemplate } from "./roadmap-data";

export function TemplateList() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { data, problem: loadProblem, load } = useApiData<{ items: RoadmapTemplate[] }>("roadmap-templates");
  const [createProblem, setCreateProblem] = useState<Problem | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  // Bấm đúp tới trước khi React vẽ lại, nên state chưa kịp chặn lần bấm thứ hai (TC-158).
  const busy = useRef(false);

  const templates = data?.items;
  const problem = createProblem ?? loadProblem;

  async function createFrom(templateId: string) {
    if (busy.current) return;
    busy.current = true;
    setCreating(templateId);
    setCreateProblem(null);
    const result = await callApi<{ id: string }>("POST", "roadmaps/from-template", locale, { templateId });
    if (result.ok) {
      router.push(`/roadmaps/${result.data.id}`);
      return;
    }
    busy.current = false;
    setCreating(null);
    setCreateProblem(result.problem);
  }

  return (
    <div className="templates">
      <title>{t("templates.pageTitle")}</title>
      <div className="dashboard-head">
        <h1>{t("templates.heading")}</h1>
        <p>{t("templates.intro")}</p>
      </div>
      {problem && <ProblemMessage problem={problem} onReload={templates ? undefined : load} />}
      {!templates && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("roadmap.loading")}</span>
        </div>
      )}
      {templates?.map((template) => (
        <article key={template.id} aria-labelledby={`template-${template.id}`}>
          <h2 id={`template-${template.id}`}>{template.title}</h2>
          <p>{template.description}</p>
          <p className="note">{t("templates.size", { weeks: template.weekCount, items: template.itemCount })}</p>
          <button
            type="button"
            className="button"
            aria-describedby={`template-${template.id}`}
            aria-busy={creating === template.id}
            aria-disabled={creating !== null}
            onClick={() => void createFrom(template.id)}
          >
            {t("templates.use")}
          </button>
          <details>
            <summary>{t("templates.preview", { weeks: template.weekCount })}</summary>
            <ol>
              {template.weeks.map((week) => (
                <li key={week.name}>
                  <strong>{week.name}</strong>
                  <ul>
                    {week.items.map((item) => (
                      <li key={item.title}>{item.title}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </details>
        </article>
      ))}
      <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
    </div>
  );
}
