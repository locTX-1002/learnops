"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Field, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { MAX_TITLE_LENGTH } from "./roadmap-data";

export function CreateRoadmap({
  submitLabel,
  initialTitle = "",
  onCreated,
}: {
  submitLabel: string;
  initialTitle?: string;
  onCreated: (id: string) => void | Promise<void>;
}) {
  const { t, locale } = usePreferences();
  // Trang Khóa học có thể hiện hai ô này cùng lúc: tự tạo, và tìm không thấy khóa.
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(initialTitle);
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
    const result = await callApi<{ id: string }>("POST", "roadmaps", locale, { title: trimmed });
    if (result.ok) await onCreated(result.data.id);
    else setProblem(result.problem);
    setBusy(false);
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <Field
        id={id}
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
        error={wrong ? t("roadmap.titleWrong") : null}
      />
      {problem && <FormMessage>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</FormMessage>}
      <SubmitButton busy={busy}>{submitLabel}</SubmitButton>
    </form>
  );
}
