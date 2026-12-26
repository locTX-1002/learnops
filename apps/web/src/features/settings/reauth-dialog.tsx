"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { Field, SubmitButton } from "@/features/auth/form-parts";
import { MAX_PASSWORD_LENGTH } from "@/features/auth/password";
import { usePreferences } from "@/features/preferences/preferences-provider";

/** Hỏi lại mật khẩu trước thao tác nhạy cảm khi lần xác thực gần nhất quá 10 phút (FR-12). */
export function ReauthDialog({
  email,
  onDone,
  onClose,
}: {
  email: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t, locale } = usePreferences();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    inputRef.current?.focus();
    return () => dialog.close();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password === "") {
      setError(t("error.passwordRequired"));
      return inputRef.current?.focus();
    }
    setBusy(true);
    const result = await callApi("POST", "auth/reauthenticate", locale, { password });
    // Đã bấm Hủy trong lúc chờ thì không được làm tiếp thao tác.
    if (!dialogRef.current) return;
    setBusy(false);
    if (result.ok) return onDone();
    const { problem } = result;
    setError(
      problem.code === "invalid_credentials"
        ? t("settings.currentWrong")
        : t(problemKey(problem), problemParams(problem, locale, t("error.later"))),
    );
    inputRef.current?.focus();
  }

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="reauth-title" onCancel={onClose}>
      <h2 id="reauth-title">{t("reauth.title")}</h2>
      <p>{t("reauth.body")}</p>
      <form noValidate onSubmit={submit}>
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <Field
          id="reauth-password"
          label={t("field.password")}
          type="password"
          autoComplete="current-password"
          required
          maxLength={MAX_PASSWORD_LENGTH}
          inputRef={inputRef}
          value={password}
          onValue={(value) => {
            setPassword(value);
            setError(null);
          }}
          error={error}
        />
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onClose}>
            {t("reauth.cancel")}
          </button>
          <SubmitButton busy={busy}>{t("reauth.submit")}</SubmitButton>
        </div>
      </form>
    </dialog>
  );
}
