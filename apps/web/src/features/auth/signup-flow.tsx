"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type Problem } from "./auth-client";
import { FinishForm } from "./finish-form";
import { EMAIL_PATTERN, Field, FormMessage, SubmitButton } from "./form-parts";
import { clearPending, createPending, loadPending, savePending, type PendingSignup } from "./pending-signup";
import { useTurnstile } from "./turnstile";

const CODE_PATTERN = /^\d{6}$/;
const subscribeNever = () => () => {};
let restored: PendingSignup | null | undefined;

/** Đọc localStorage một lần sau khi hydrate, để HTML từ máy chủ khớp với lần vẽ đầu. */
function useRestoredPending(): PendingSignup | null {
  useEffect(
    () => () => {
      restored = undefined;
    },
    [],
  );
  return useSyncExternalStore(
    subscribeNever,
    () => (restored === undefined ? (restored = loadPending()) : restored),
    () => null,
  );
}

type RequestCode = (email: string) => Promise<Problem | null>;

export function SignupFlow({ turnstileSiteKey }: { turnstileSiteKey: string }) {
  const { t } = usePreferences();
  const pending = useRestoredPending();
  return (
    <div data-page>
      <title>{t("signup.pageTitle")}</title>
      <SignupSteps key={pending ? "resume" : "fresh"} initial={pending} turnstileSiteKey={turnstileSiteKey} />
    </div>
  );
}

function SignupSteps({ initial, turnstileSiteKey }: { initial: PendingSignup | null; turnstileSiteKey: string }) {
  const { locale } = usePreferences();
  const [pending, setPending] = useState(initial);
  const [ticket, setTicket] = useState<{ token: string; email: string } | null>(null);
  const [challengeRef, takeToken] = useTurnstile(turnstileSiteKey, ticket === null);

  const requestCode: RequestCode = async (email) => {
    const turnstileToken = await takeToken();
    const result = await postAuth<{ codeExpiresAt: string; resendAvailableAt: string }>(
      "signup",
      { email, turnstileToken, language: locale },
      locale,
    );
    if (!result.ok) return result.problem;
    const next = createPending(email, result.data, result.clockOffsetMs, Date.now());
    savePending(next);
    setPending(next);
    return null;
  };

  function restart() {
    clearPending();
    setTicket(null);
    setPending(null);
  }

  if (ticket) {
    return <FinishForm credential={{ completionToken: ticket.token }} email={ticket.email} onRestart={restart} />;
  }
  return (
    <>
      {pending ? (
        <CodeStep
          pending={pending}
          requestCode={requestCode}
          onVerified={(token, email) => setTicket({ token, email })}
          onChangeEmail={restart}
        />
      ) : (
        <EmailStep requestCode={requestCode} />
      )}
      {/* Đặt ngoài hai bước để widget sống tiếp khi chuyển bước và khi gửi lại. */}
      <div className="challenge" ref={challengeRef} />
    </>
  );
}

function EmailStep({ requestCode }: { requestCode: RequestCode }) {
  const { t, locale } = usePreferences();
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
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
    const failure = await requestCode(email.trim());
    if (failure) {
      setBusy(false);
      setProblem(failure);
      ropeBus.mistake();
    }
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <h1 className="enter">{t("signup.title")}</h1>
      <p className="enter">{t("signup.intro")}</p>
      <div className="enter">
        <Field
          id="email"
          label={t("field.email")}
          type="email"
          autoComplete="email"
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
          <FormMessage>
            {t(problemKey(problem), problemParams(problem, locale, t("error.later")))}
          </FormMessage>
        )}
        <SubmitButton busy={busy}>{t("signup.submitEmail")}</SubmitButton>
        <p className="form-links">
          <span>{t("signup.haveAccount")}</span>
          <SceneLink href="/login">{t("nav.login")}</SceneLink>
        </p>
      </div>
    </form>
  );
}

function CodeStep({
  pending,
  requestCode,
  onVerified,
  onChangeEmail,
}: {
  pending: PendingSignup;
  requestCode: RequestCode;
  onVerified: (token: string, email: string) => void;
  onChangeEmail: () => void;
}) {
  const { t, locale } = usePreferences();
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  // Mã đã quá hạn thì màn hình hỏi lại cả email (FR-01).
  const [askEmail] = useState(pending.email === "");
  const [email, setEmail] = useState(pending.email);
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<"email" | "code" | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useRopeScene("code");
  useEffect(() => (askEmail ? emailRef : codeRef).current?.focus(), [askEmail]);

  function changeCode(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    setWrong(null);
    ropeBus.set({ digits });
  }

  function emailIsFine() {
    if (EMAIL_PATTERN.test(email.trim())) return true;
    setWrong("email");
    ropeBus.mistake();
    emailRef.current?.focus();
    return false;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    setResent(false);
    if (!emailIsFine()) return;
    if (!CODE_PATTERN.test(code)) {
      setWrong("code");
      ropeBus.mistake();
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    const result = await postAuth<{ completionToken: string }>(
      "signup/verify-code",
      { email: email.trim(), code },
      locale,
    );
    if (result.ok) {
      onVerified(result.data.completionToken, email.trim());
      return;
    }
    setBusy(false);
    setProblem(result.problem);
    ropeBus.mistake();
    codeRef.current?.focus();
    codeRef.current?.select();
  }

  async function resend() {
    if (busy || !emailIsFine()) return;
    setBusy(true);
    setProblem(null);
    setResent(false);
    const failure = await requestCode(email.trim());
    setBusy(false);
    if (failure) {
      setProblem(failure);
      return;
    }
    changeCode("");
    setResent(true);
    codeRef.current?.focus();
  }

  const message = problem?.code === "locked" ? "error.lockedCode" : problem && problemKey(problem);
  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <h1 className="enter">{t("signup.checkTitle")}</h1>
      <p className="enter">
        {pending.email ? t("signup.checkBody", { email: pending.email }) : t("signup.expiredBody")}
      </p>
      {askEmail && (
        <div className="enter">
          <Field
            id="email"
            label={t("field.email")}
            type="email"
            autoComplete="email"
            required
            inputRef={emailRef}
            value={email}
            onValue={(value) => {
              setEmail(value);
              setWrong(null);
            }}
            error={wrong === "email" ? t("error.emailInvalid") : null}
          />
        </div>
      )}
      <div className="enter">
        <Field
          id="code"
          label={t("field.code")}
          className="code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          inputRef={codeRef}
          value={code}
          onValue={(value) => changeCode(value)}
          error={wrong === "code" ? t("error.codeFormat") : null}
        />
      </div>
      <div className="enter">
        {problem && message && (
          <FormMessage>{t(message, problemParams(problem, locale, t("error.later")))}</FormMessage>
        )}
        <SubmitButton busy={busy}>{t("signup.submitCode")}</SubmitButton>
        <p className="note" role="status" data-tone="good">
          {resent ? t("signup.resent") : ""}
        </p>
        <p className="form-links">
          <ResendButton key={pending.resendAvailableAt} availableAt={pending.resendAvailableAt} onResend={resend} />
          <button type="button" className="text-link" onClick={onChangeEmail}>
            {t("signup.changeEmail")}
          </button>
        </p>
      </div>
    </form>
  );
}

function ResendButton({ availableAt, onResend }: { availableAt: number; onResend: () => void }) {
  const { t } = usePreferences();
  const secondsLeft = () => Math.max(0, Math.ceil((availableAt - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(secondsLeft);
  const counting = seconds > 0;

  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((availableAt - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [availableAt, counting]);

  return (
    <button type="button" className="text-link" disabled={counting} onClick={onResend}>
      {counting ? t("signup.resendIn", { seconds }) : t("signup.resend")}
    </button>
  );
}
