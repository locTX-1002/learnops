"use client";

import { useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Field, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import { MAX_DISPLAY_NAME_LENGTH } from "@/features/auth/password";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { emitUserDisplayName } from "@/features/shell/user-avatar-event";

export function DisplayNameForm({ saved, onSaved }: { saved: string; onSaved: (name: string) => void }) {
  const { t, locale } = usePreferences();
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(saved);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const length = name.trim().length;
  const error =
    length > MAX_DISPLAY_NAME_LENGTH
      ? t("error.nameLong", { length })
      : checked && length === 0
        ? t("error.nameRequired")
        : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setProblem(null);
    if (length === 0 || length > MAX_DISPLAY_NAME_LENGTH) return inputRef.current?.focus();
    const displayName = name.trim();
    setBusy(true);
    const result = await callApi("PATCH", "me/preferences", locale, { displayName });
    setBusy(false);
    if (!result.ok) return setProblem(result.problem);
    setDone(true);
    emitUserDisplayName(displayName);
    onSaved(displayName);
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <Field
        id="display-name"
        label={t("field.displayName")}
        autoComplete="nickname"
        required
        inputRef={inputRef}
        value={name}
        onValue={(value) => {
          setName(value);
          setDone(false);
        }}
        error={error}
      />
      {problem && (
        <FormMessage>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</FormMessage>
      )}
      <SubmitButton busy={busy}>{t("settings.saveName")}</SubmitButton>
      <p className="note" role="status" data-tone="good">
        {done && t("settings.nameSaved")}
      </p>
    </form>
  );
}
