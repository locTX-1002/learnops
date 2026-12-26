"use client";

import { useRef, useState, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type Problem } from "./auth-client";
import { carriedEmail } from "./carried-email";
import { EMAIL_PATTERN, Field, FormMessage, SubmitButton } from "./form-parts";
import { useTurnstile } from "./turnstile";

export function ForgotPassword({ turnstileSiteKey }: { turnstileSiteKey: string }) {
  const { t, locale } = usePreferences();
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState(carriedEmail.get);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [challengeRef, takeToken] = useTurnstile(turnstileSiteKey, true);
  useRopeScene("coil");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    if (!EMAIL_PATTERN.test(email.trim())) {
      setWrong(true);
      ropeBus.mistake();
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    const turnstileToken = await takeToken();
    const result = await postAuth("password-reset", { email: email.trim(), turnstileToken }, locale);
    setBusy(false);
    if (result.ok) {
      setSent(true);
      return;
    }
    setProblem(result.problem);
    ropeBus.mistake();
  }

  return (
    <div data-page>
      <title>{t("forgot.pageTitle")}</title>
      {sent ? (
        <div className="auth-form" role="status">
          <h1 className="enter">{t("forgot.sentTitle")}</h1>
          <p className="enter">{t("forgot.sentBody", { email: email.trim() })}</p>
          <p className="form-links enter">
            <button type="button" className="text-link" onClick={() => setSent(false)}>
              {t("forgot.again")}
            </button>
            <SceneLink href="/login">{t("nav.login")}</SceneLink>
          </p>
        </div>
      ) : (
        <form className="auth-form" noValidate onSubmit={submit}>
          <h1 className="enter">{t("forgot.title")}</h1>
          <p className="enter">{t("forgot.intro")}</p>
          <div className="enter">
            <Field
              id="email"
              label={t("field.email")}
              type="email"
              autoComplete="username"
              required
              inputRef={inputRef}
              value={email}
              onValue={(value) => {
                setEmail(value);
                setWrong(false);
                ropeBus.typed();
              }}
              error={wrong ? t("error.emailInvalid") : null}
            />
          </div>
          <div className="enter">
            {problem && (
              <FormMessage>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</FormMessage>
            )}
            <SubmitButton busy={busy}>{t("forgot.submit")}</SubmitButton>
            <p className="form-links">
              <SceneLink href="/login">{t("nav.login")}</SceneLink>
            </p>
          </div>
        </form>
      )}
      <div className="challenge" ref={challengeRef} />
    </div>
  );
}
