"use client";

import Link from "next/link";
import { useState } from "react";
import { parseProblem, problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./account-lifecycle.module.css";

export function DataExportCard() {
  const { t, locale } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch("/bff/me/export", {
        method: "GET",
        headers: { "accept-language": locale },
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const problem: Problem = parseProblem(response.status, body);
        if (problem.status === 429) {
          setError(t("settings.exportLimit", problemParams(problem, locale, t("error.later"))));
        } else {
          setError(t(problemKey(problem), problemParams(problem, locale, t("error.later"))));
        }
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const fileName = match?.[1] ?? "learnops-export.zip";

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Thu hồi ngay thì Safari có thể chưa kịp đọc file.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage(t("settings.exportDone"));
    } catch {
      setError(t("error.network"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.section}>
      <p className={styles.muted}>{t("settings.exportIntro")}</p>
      <div className={styles.actions}>
        <button type="button" className="button" disabled={busy} onClick={() => void handleExport()}>
          {busy ? t("common.loading") : t("settings.exportButton")}
        </button>
        <Link href="/privacy" className={styles.link}>
          {t("privacy.linkLabel")}
        </Link>
      </div>
      {message && (
        <p role="status" className={styles.notice}>
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
