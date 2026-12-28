"use client";

import { useState } from "react";
import { callApi } from "@/features/api/api-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./ai.module.css";

export function AiConsentDialog({
  onAccepted,
  onCancel,
}: {
  onAccepted: () => void;
  onCancel: () => void;
}) {
  const { t, locale } = usePreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    const res = await callApi<Record<string, never>>("PATCH", "ai/settings", locale, {
      acceptConsent: true,
    });
    if (!res.ok) {
      setError(t("error.api_unavailable"));
      setBusy(false);
      return;
    }
    setBusy(false);
    onAccepted();
  }

  return (
    <div className={styles.dialogBackdrop}>
      <div role="dialog" aria-modal="true" aria-labelledby="ai-consent-title" className={styles.dialog}>
        <h2 id="ai-consent-title">{t("ai.consentTitle")}</h2>
        <p className={styles.muted}>{t("ai.consentBody")}</p>
        <p className={styles.muted}>{t("ai.consentWarning")}</p>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className="button" disabled={busy} onClick={() => void accept()}>
            {t("ai.consentAccept")}
          </button>
          <button type="button" className="quiet" disabled={busy} onClick={onCancel}>
            {t("roadmap.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
