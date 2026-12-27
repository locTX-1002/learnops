"use client";

import { useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Field, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { DashboardWeek } from "./dashboard-data";
import { RoadmapRope } from "./roadmap-rope";

const MAX_TITLE_LENGTH = 200;
/** Chưa có gì được gỡ: cả sợi dây còn rối. */
const UNTOUCHED: DashboardWeek[] = [1, 2, 3].map((position) => ({
  id: `trong-${position}`,
  position,
  name: null,
  state: "todo",
  percent: 0,
  doneCount: 0,
  totalCount: 1,
}));

export function FirstRoadmap({ onCreated }: { onCreated: () => Promise<void> }) {
  const { t, locale } = usePreferences();
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = title.trim();
    if (trimmed === "" || trimmed.length > MAX_TITLE_LENGTH) {
      setWrong(true);
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const result = await callApi("POST", "roadmaps", locale, { title: trimmed });
    if (result.ok) await onCreated();
    else setProblem(result.problem);
    setBusy(false);
  }

  return (
    <section className="roadmap">
      <h2>{t("dashboard.emptyTitle")}</h2>
      <p>{t("dashboard.emptyBody")}</p>
      <RoadmapRope weeks={UNTOUCHED} currentWeekId="trong-1" color={1} />
      <form className="auth-form" noValidate onSubmit={submit}>
        <Field
          id="roadmap-title"
          label={t("dashboard.roadmapTitle")}
          type="text"
          autoComplete="off"
          required
          inputRef={inputRef}
          value={title}
          onValue={(value) => {
            setTitle(value);
            setWrong(false);
          }}
          error={wrong ? t("dashboard.roadmapTitleWrong") : null}
        />
        {problem && <FormMessage>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</FormMessage>}
        <SubmitButton busy={busy}>{t("dashboard.createFirst")}</SubmitButton>
      </form>
    </section>
  );
}
