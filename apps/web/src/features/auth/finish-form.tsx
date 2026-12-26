"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { MessageKey } from "@/i18n";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { OPEN_GAP, ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type Problem, type SignedInUser } from "./auth-client";
import { Field, FormMessage, RevealButton, SubmitButton } from "./form-parts";
import {
  compareRepeat,
  isRepetitive,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  meetsRule,
  MIN_PASSWORD_LENGTH,
  missingSuggestions,
  PASSWORD_RULES,
  passwordLevel,
  type RepeatCheck,
} from "./password";
import { clearPending } from "./pending-signup";
import { HOME_AFTER_LOGIN } from "./return-to";

const LEVEL_KEYS: readonly MessageKey[] = [
  "password.none",
  "password.level1",
  "password.level2",
  "password.level3",
  "password.level4",
];
const LEVEL_STRENGTH = [0, 0, 0.5, 0.78, 1] as const;

function ropeStrength(password: string): number {
  const level = passwordLevel(password);
  return level === 1
    ? Math.min(0.3, (password.length / MIN_PASSWORD_LENGTH) * 0.3)
    : LEVEL_STRENGTH[level];
}

/** Hai đầu dây xích lại theo số ký tự khớp, chỉ nối liền khi giống hoàn toàn. */
function ropeGap(password: string, repeat: string, check: RepeatCheck): number {
  if (check.state === "same") return 0;
  if (check.state !== "remaining") return OPEN_GAP;
  return OPEN_GAP + (0.035 - OPEN_GAP) * (repeat.length / password.length);
}

export type SignupCredential = { linkToken: string } | { completionToken: string };

/** Bước cuối của đăng ký, dùng chung cho link trong email và mã 6 số. */
export function FinishForm({
  credential,
  email,
  onRestart,
}: {
  credential: SignupCredential;
  email: string;
  onRestart: () => void;
}) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [leaked, setLeaked] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useRopeScene("braid");

  const trimmedName = name.trim();
  const nameLength = trimmedName.length;
  const passwordOk = password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;
  const repeatCheck = compareRepeat(password, repeat);

  const nameError =
    nameLength > MAX_DISPLAY_NAME_LENGTH
      ? t("error.nameLong", { length: nameLength })
      : checked && nameLength === 0
        ? t("error.nameRequired")
        : null;
  const passwordError = leaked
    ? t("error.password_pwned")
    : checked && password === ""
      ? t("error.passwordShort")
      : null;
  const repeatError = checked && repeat === "" ? t("error.passwordAgain") : null;

  function updatePasswords(nextPassword: string, nextRepeat: string) {
    setPassword(nextPassword);
    setRepeat(nextRepeat);
    const check = compareRepeat(nextPassword, nextRepeat);
    ropeBus.set({ strength: ropeStrength(nextPassword), gap: ropeGap(nextPassword, nextRepeat, check) });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setProblem(null);
    const firstWrong =
      nameLength === 0 || nameLength > MAX_DISPLAY_NAME_LENGTH
        ? nameRef
        : !passwordOk || leaked
          ? passwordRef
          : repeatCheck.state !== "same"
            ? repeatRef
            : null;
    if (firstWrong) {
      ropeBus.mistake();
      firstWrong.current?.focus();
      return;
    }

    setBusy(true);
    const result = await postAuth<{ user: SignedInUser }>(
      "signup/complete",
      { ...credential, displayName: trimmedName, password },
      locale,
    );
    if (result.ok) {
      clearPending();
      router.replace(HOME_AFTER_LOGIN);
      return;
    }
    setBusy(false);
    ropeBus.mistake();
    if (result.problem.code === "password_pwned") {
      setLeaked(true);
      ropeBus.set({ strength: 0.15 });
      passwordRef.current?.focus();
      return;
    }
    setProblem(result.problem);
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <h1 className="enter">{t("signup.finishTitle")}</h1>
      <p className="enter">{t("signup.finishBody", { email })}</p>
      {/* Để trình quản lý mật khẩu lưu đúng email; email từ link đã bị che nên không dùng. */}
      {"completionToken" in credential && (
        <input type="text" autoComplete="username" value={email} readOnly hidden />
      )}
      <div className="enter">
        <Field
          id="display-name"
          label={t("field.displayName")}
          autoComplete="nickname"
          required
          inputRef={nameRef}
          value={name}
          onValue={(value) => setName(value)}
          error={nameError}
        />
      </div>
      <div className="enter">
        <Field
          id="new-password"
          label={t("field.password")}
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          required
          inputRef={passwordRef}
          value={password}
          onValue={(value) => {
            setLeaked(false);
            updatePasswords(value, repeat);
          }}
          error={passwordError}
          hintId="password-advice"
          hint={<PasswordAdvice password={password} leaked={leaked} />}
          action={
            <RevealButton controls="new-password repeat-password" shown={shown} onToggle={() => setShown(!shown)} />
          }
        />
      </div>
      <div className="enter">
        <Field
          id="repeat-password"
          label={t("field.passwordAgain")}
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          required
          inputRef={repeatRef}
          value={repeat}
          onValue={(value) => updatePasswords(password, value)}
          error={repeatError}
          hintId="repeat-advice"
          hint={<RepeatAdvice check={repeatCheck} />}
        />
      </div>
      <div className="enter">
        {problem && (
          <FormMessage>
            <p>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</p>
            {problem.code === "link_expired" && (
              <button type="button" className="text-link" onClick={onRestart}>
                {t("signup.startAgain")}
              </button>
            )}
            {problem.code === "already_registered" && (
              <SceneLink href="/login">{t("nav.login")}</SceneLink>
            )}
          </FormMessage>
        )}
        <SubmitButton busy={busy} disabled={!passwordOk}>
          {t("signup.finishSubmit")}
        </SubmitButton>
      </div>
    </form>
  );
}

function PasswordAdvice({ password, leaked }: { password: string; leaked: boolean }) {
  const { t } = usePreferences();
  const level = leaked ? 1 : passwordLevel(password);
  const short = password.length < MIN_PASSWORD_LENGTH;
  const missing = missingSuggestions(password)
    .map((part) => t(`password.missing.${part}`))
    .join(", ");

  let advice = "";
  if (password && !leaked) {
    if (short) {
      const count = MIN_PASSWORD_LENGTH - password.length;
      advice = t("password.stillNeeds", { missing: t("password.missing.length", { count }) });
      if (missing) advice += ` ${t("password.shouldAdd", { missing })}`;
    } else if (password.length > MAX_PASSWORD_LENGTH) advice = t("password.tooLong");
    else if (isRepetitive(password)) advice = t("password.repetitive");
    else if (missing && level < 4) advice = t("password.usable", { missing });
    else advice = t("password.strong");
  }
  const usable = !short && password.length <= MAX_PASSWORD_LENGTH;

  return (
    <div className="advice">
      <p className="strength" data-level={level}>
        <span className="bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>{t("password.strength", { level: t(LEVEL_KEYS[level]!) })}</span>
      </p>
      <p className="note" id="password-advice" aria-live="polite" data-tone={advice ? (usable ? "good" : "bad") : undefined}>
        {advice}
      </p>
      {[true, false].map((required) => (
        <div className="rules" key={String(required)}>
          <p>{t(required ? "password.required" : "password.suggested")}</p>
          <ul>
            {PASSWORD_RULES.filter((rule) => rule.required === required).map((rule) => {
              const met = meetsRule(rule.id, password);
              return (
                <li key={rule.id} data-met={met}>
                  {t(`password.rule.${rule.id}`)}
                  <span className="visually-hidden">: {t(met ? "password.met" : "password.unmet")}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function RepeatAdvice({ check }: { check: RepeatCheck }) {
  const { t } = usePreferences();
  let text = "";
  if (check.state === "same") text = t("password.same");
  else if (check.state === "remaining" || check.state === "extra") {
    text = t(`password.${check.state}`, { count: check.count });
  } else if (check.state === "differs") text = t("password.differs", { position: check.position });
  const tone = check.state === "same" ? "good" : ["extra", "differs"].includes(check.state) ? "bad" : undefined;
  return (
    <p className="note" id="repeat-advice" aria-live="polite" data-tone={tone}>
      {text}
    </p>
  );
}
