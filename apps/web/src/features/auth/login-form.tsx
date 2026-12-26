"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type Problem, type SignedInUser } from "./auth-client";
import { carriedEmail } from "./carried-email";
import { EMAIL_PATTERN, Field, FormMessage, RevealButton, SubmitButton } from "./form-parts";
import { MAX_PASSWORD_LENGTH } from "./password";
import { useTurnstile } from "./turnstile";

export function LoginForm({
  returnTo,
  expired,
  turnstileSiteKey,
}: {
  returnTo: string;
  expired: boolean;
  turnstileSiteKey: string;
}) {
  const { t, locale, adoptAccount } = usePreferences();
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailWrong, setEmailWrong] = useState(false);
  const [passwordEmpty, setPasswordEmpty] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [challengeRef, takeToken] = useTurnstile(turnstileSiteKey, needsCheck);
  useRopeScene("coil");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const badEmail = !EMAIL_PATTERN.test(email.trim());
    const noPassword = password === "";
    setEmailWrong(badEmail);
    setPasswordEmpty(noPassword);
    setProblem(null);
    if (badEmail || noPassword) {
      ropeBus.mistake();
      (badEmail ? emailRef : passwordRef).current?.focus();
      return;
    }

    setBusy(true);
    const turnstileToken = needsCheck ? await takeToken() : null;
    const result = await postAuth<{ user: SignedInUser }>(
      "login",
      { email: email.trim(), password, turnstileToken },
      locale,
    );
    if (result.ok) {
      adoptAccount(result.data.user);
      router.replace(returnTo);
      return;
    }
    setBusy(false);
    setProblem(result.problem);
    if (result.problem.turnstileRequired || result.problem.code === "turnstile_required") setNeedsCheck(true);
    ropeBus.mistake();
    passwordRef.current?.focus();
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit} data-page>
      <title>{t("login.pageTitle")}</title>
      <h1 className="enter">{t("login.title")}</h1>
      {expired && <p className="enter">{t("login.expired")}</p>}
      <div className="enter">
        <Field
          id="email"
          label={t("field.email")}
          type="email"
          autoComplete="username"
          required
          inputRef={emailRef}
          value={email}
          onValue={(value) => {
            setEmail(value);
            carriedEmail.set(value);
            setEmailWrong(false);
          }}
          error={emailWrong ? t("error.emailInvalid") : null}
        />
      </div>
      <div className="enter">
        <Field
          id="password"
          label={t("field.password")}
          type={shown ? "text" : "password"}
          autoComplete="current-password"
          required
          maxLength={MAX_PASSWORD_LENGTH}
          inputRef={passwordRef}
          value={password}
          onValue={(value) => {
            setPassword(value);
            setPasswordEmpty(false);
            ropeBus.typed();
          }}
          error={passwordEmpty ? t("error.passwordRequired") : null}
          action={<RevealButton controls="password" shown={shown} onToggle={() => setShown(!shown)} />}
        />
      </div>
      <div className="enter">
        {problem && (
          <FormMessage>
            <p>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</p>
            {problem.code === "locked" && <SceneLink href="/forgot-password">{t("login.resetPassword")}</SceneLink>}
          </FormMessage>
        )}
        <div className="challenge" ref={challengeRef} />
        <SubmitButton busy={busy}>{t("login.submit")}</SubmitButton>
        <p className="form-links">
          <SceneLink href="/forgot-password">{t("login.forgot")}</SceneLink>
          <SceneLink href="/signup">{t("nav.signup")}</SceneLink>
        </p>
      </div>
    </form>
  );
}
