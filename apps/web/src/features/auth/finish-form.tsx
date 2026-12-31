"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type Problem, type SignedInUser } from "./auth-client";
import { Field, FormMessage, SubmitButton } from "./form-parts";
import { NewPasswordFields, useNewPassword } from "./new-password";
import { MAX_DISPLAY_NAME_LENGTH } from "./password";
import { clearPending } from "./pending-signup";
import { HOME_AFTER_LOGIN } from "./return-to";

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
  const { t, locale, adoptAccount } = usePreferences();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const secret = useNewPassword();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useRopeScene("braid");

  const trimmedName = name.trim();
  const nameLength = trimmedName.length;

  const nameError =
    nameLength > MAX_DISPLAY_NAME_LENGTH
      ? t("error.nameLong", { length: nameLength })
      : checked && nameLength === 0
        ? t("error.nameRequired")
        : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setProblem(null);
    const firstWrong =
      nameLength === 0 || nameLength > MAX_DISPLAY_NAME_LENGTH ? nameRef : secret.firstWrong;
    if (firstWrong) {
      ropeBus.mistake();
      firstWrong.current?.focus();
      return;
    }

    setBusy(true);
    const result = await postAuth<{ user: SignedInUser }>(
      "signup/complete",
      { ...credential, displayName: trimmedName, password: secret.password },
      locale,
    );
    if (result.ok) {
      clearPending();
      adoptAccount(result.data.user);
      router.replace(HOME_AFTER_LOGIN);
      return;
    }
    setBusy(false);
    ropeBus.mistake();
    if (result.problem.code === "password_pwned") {
      secret.markLeaked();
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
      <NewPasswordFields state={secret} checked={checked} />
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
        <SubmitButton busy={busy} disabled={!secret.longEnough}>
          {t("signup.finishSubmit")}
        </SubmitButton>
      </div>
    </form>
  );
}
