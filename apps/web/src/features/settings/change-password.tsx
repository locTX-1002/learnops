"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Field, FormMessage, RevealButton, SubmitButton } from "@/features/auth/form-parts";
import { NewPasswordFields, useNewPassword } from "@/features/auth/new-password";
import { MAX_PASSWORD_LENGTH } from "@/features/auth/password";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ReauthDialog } from "./reauth-dialog";

export function ChangePassword({ email }: { email: string }) {
  const { t, locale } = usePreferences();
  const secret = useNewPassword();
  const currentRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const [current, setCurrent] = useState("");
  const [shown, setShown] = useState(false);
  const [currentError, setCurrentError] = useState<"error.passwordRequired" | "settings.currentWrong" | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  // Ô thông báo trống thì bị ẩn, nên phải đợi vẽ xong chữ mới đưa focus vào được.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setProblem(null);
    setDone(false);
    if (current === "") {
      setCurrentError("error.passwordRequired");
      return currentRef.current?.focus();
    }
    if (secret.firstWrong) return secret.firstWrong.current?.focus();
    void send();
  }

  async function send() {
    setBusy(true);
    const result = await callApi("POST", "auth/password/change", locale, {
      currentPassword: current,
      newPassword: secret.password,
    });
    setBusy(false);
    if (result.ok) {
      setCurrent("");
      secret.update("", "");
      setChecked(false);
      setDone(true);
      return;
    }
    const { code, errors } = result.problem;
    // Giữ nguyên các ô đã nhập, xác thực xong thì gửi lại đúng thao tác này (FR-12).
    if (code === "reauth_required") setAsking(true);
    else if (code === "password_pwned") secret.markLeaked();
    else if (errors.currentPassword) {
      setCurrentError("settings.currentWrong");
      currentRef.current?.focus();
    } else setProblem(result.problem);
  }

  return (
    <>
      <form className="auth-form" noValidate onSubmit={submit}>
        {/* Để trình quản lý mật khẩu cập nhật đúng tài khoản. */}
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <Field
          id="current-password"
          label={t("settings.currentPassword")}
          type={shown ? "text" : "password"}
          autoComplete="current-password"
          required
          maxLength={MAX_PASSWORD_LENGTH}
          inputRef={currentRef}
          value={current}
          onValue={(value) => {
            setCurrent(value);
            setCurrentError(null);
          }}
          error={currentError && t(currentError)}
          action={<RevealButton controls="current-password" shown={shown} onToggle={() => setShown(!shown)} />}
        />
        <NewPasswordFields state={secret} checked={checked} label={t("settings.newPassword")} />
        {problem && (
          <FormMessage>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</FormMessage>
        )}
        <SubmitButton busy={busy} disabled={!secret.longEnough}>
          {t("settings.changePassword")}
        </SubmitButton>
        <p ref={doneRef} className="note" role="status" tabIndex={-1} data-tone="good">
          {done && t("settings.passwordChanged")}
        </p>
      </form>
      {asking && (
        <ReauthDialog
          email={email}
          onDone={() => {
            setAsking(false);
            void send();
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
