"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/features/api/api-client";
import { postAuth, problemKey, problemParams } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./account-lifecycle.module.css";

export function DeleteAccountPanel({ email }: { email: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const drafts = useDrafts();
  const [confirmEmail, setConfirmEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (needsReauth) dialogRef.current?.showModal();
  }, [needsReauth]);

  function closeReauth() {
    setNeedsReauth(false);
    setReauthPassword("");
    setError(null);
  }

  async function submitDeletion() {
    setBusy(true);
    setError(null);
    const res = await callApi<{ status: string; deletionDueAt: string }>("POST", "me/delete", locale, {
      email: confirmEmail.trim(),
    });
    if (!res.ok) {
      if (res.problem.code === "reauth_required") {
        setNeedsReauth(true);
        setBusy(false);
        return;
      }
      setError(
        res.problem.errors.email?.[0] ?? t(problemKey(res.problem), problemParams(res.problem, locale, t("error.later"))),
      );
      setBusy(false);
      return;
    }

    await postAuth("logout", {}, locale);
    await drafts.discardAll();
    router.replace("/login");
  }

  async function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    if (confirmEmail.trim().toLowerCase() !== email.toLowerCase()) {
      setError(t("settings.deleteEmailMismatch"));
      return;
    }
    await submitDeletion();
  }

  async function handleReauthSubmit(event: FormEvent) {
    event.preventDefault();
    if (!reauthPassword) {
      setError(t("error.passwordRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    const reauth = await callApi<Record<string, never>>("POST", "auth/reauthenticate", locale, {
      password: reauthPassword,
    });
    if (!reauth.ok) {
      setError(t(problemKey(reauth.problem), problemParams(reauth.problem, locale, t("error.later"))));
      setBusy(false);
      return;
    }
    setReauthPassword("");
    setNeedsReauth(false);
    await submitDeletion();
  }

  return (
    <div className={styles.section}>
      <p className={styles.muted}>{t("settings.deleteWarning")}</p>
      <form onSubmit={(e) => void handleFormSubmit(e)} className={styles.form}>
        <label htmlFor="delete-confirm-email">{t("settings.deleteConfirmLabel", { email })}</label>
        <input
          id="delete-confirm-email"
          type="email"
          autoComplete="off"
          value={confirmEmail}
          onChange={(e) => setConfirmEmail(e.target.value)}
          placeholder={email}
        />
        <div>
          <button
            type="submit"
            className={styles.dangerButton}
            disabled={busy || confirmEmail.trim().toLowerCase() !== email.toLowerCase()}
          >
            {t("settings.deleteButton")}
          </button>
        </div>
      </form>

      {needsReauth && (
        <dialog ref={dialogRef} className="dialog" aria-labelledby="reauth-dialog-title" onCancel={closeReauth}>
          <h2 id="reauth-dialog-title">{t("settings.reauthTitle")}</h2>
          <p className={styles.muted}>{t("settings.reauthBody")}</p>
          <form onSubmit={(e) => void handleReauthSubmit(e)} className={styles.form}>
            <label htmlFor="reauth-password">{t("settings.currentPassword")}</label>
            <input
              id="reauth-password"
              type="password"
              autoComplete="current-password"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
            />
            <div className={styles.actions}>
              <button type="submit" className={styles.dangerButton} disabled={busy}>
                {t("settings.reauthConfirm")}
              </button>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={closeReauth}
              >
                {t("roadmap.cancel")}
              </button>
            </div>
          </form>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
        </dialog>
      )}

      {error && !needsReauth && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
