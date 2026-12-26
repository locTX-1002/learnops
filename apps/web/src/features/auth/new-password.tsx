"use client";

import { useRef, useState } from "react";
import type { MessageKey } from "@/i18n";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { OPEN_GAP, ropeBus } from "@/features/ropes/rope-bus";
import { Field, RevealButton } from "./form-parts";
import {
  compareRepeat,
  isRepetitive,
  MAX_PASSWORD_LENGTH,
  meetsRule,
  MIN_PASSWORD_LENGTH,
  missingSuggestions,
  PASSWORD_RULES,
  passwordLevel,
  type RepeatCheck,
} from "./password";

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

/** Trạng thái của cặp ô đặt mật khẩu mới, dùng cho đăng ký và đặt lại mật khẩu. */
export function useNewPassword() {
  const passwordRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [leaked, setLeaked] = useState(false);
  const longEnough = password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;
  const repeatCheck = compareRepeat(password, repeat);

  function update(nextPassword: string, nextRepeat: string) {
    if (nextPassword !== password) setLeaked(false);
    setPassword(nextPassword);
    setRepeat(nextRepeat);
    const check = compareRepeat(nextPassword, nextRepeat);
    ropeBus.set({ strength: ropeStrength(nextPassword), gap: ropeGap(nextPassword, nextRepeat, check) });
  }

  return {
    password,
    repeat,
    leaked,
    longEnough,
    repeatCheck,
    passwordRef,
    repeatRef,
    update,
    /** Ô đầu tiên còn sai, null là đã gửi được. */
    firstWrong: !longEnough || leaked ? passwordRef : repeatCheck.state !== "same" ? repeatRef : null,
    markLeaked() {
      setLeaked(true);
      ropeBus.set({ strength: 0.15 });
      passwordRef.current?.focus();
    },
  };
}

export function NewPasswordFields({
  state,
  checked,
  label,
}: {
  state: ReturnType<typeof useNewPassword>;
  /** Đã bấm gửi ít nhất một lần, lúc đó mới báo ô còn trống. */
  checked: boolean;
  label?: string;
}) {
  const { t } = usePreferences();
  const [shown, setShown] = useState(false);
  const { password, repeat, leaked } = state;
  const passwordError = leaked
    ? t("error.password_pwned")
    : checked && password === ""
      ? t("error.passwordShort")
      : null;
  return (
    <>
      <div className="enter">
        <Field
          id="new-password"
          label={label ?? t("field.password")}
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          required
          inputRef={state.passwordRef}
          value={password}
          onValue={(value) => state.update(value, repeat)}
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
          inputRef={state.repeatRef}
          value={repeat}
          onValue={(value) => state.update(password, value)}
          error={checked && repeat === "" ? t("error.passwordAgain") : null}
          hintId="repeat-advice"
          hint={<RepeatAdvice check={state.repeatCheck} />}
        />
      </div>
    </>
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
