"use client";

import { useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { AiStatus } from "./ai-data";
import styles from "./ai.module.css";

export function AiSettingsCard() {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    callApi<AiStatus>("GET", "ai/status", localeRef.current).then((res) => {
      if (!active || !res.ok) return;
      if (typeof res.data?.enabled === "boolean" && typeof res.data?.usedPercent === "number") {
        setStatus(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (!status?.configured) return null;

  async function toggleEnabled() {
    if (!status) return;
    setBusy(true);
    const next = !status.enabled;
    const res = await callApi<Record<string, never>>("PATCH", "ai/settings", locale, { enabled: next });
    if (res.ok) setStatus({ ...status, enabled: next });
    setBusy(false);
  }

  return (
    <section aria-labelledby="settings-ai" className={styles.card}>
      <div className={styles.row}>
        <h2 id="settings-ai">{t("ai.settingsTitle")}</h2>
        <button type="button" className="quiet" aria-pressed={status.enabled} disabled={busy} onClick={() => void toggleEnabled()}>
          {t(status.enabled ? "ai.disable" : "ai.enable")}
        </button>
      </div>
      <p className={styles.muted}>{t("ai.settingsIntro")}</p>
      {status.regionBlocked ? (
        <p className={styles.muted}>{t("error.ai_region_blocked")}</p>
      ) : (
        <>
          <label htmlFor="ai-quota-meter">
            {t("ai.quotaLabel", { percent: status.usedPercent })}
          </label>
          <progress id="ai-quota-meter" className={styles.progress} value={status.usedPercent} max={100}>
            {status.usedPercent}%
          </progress>
          <p className={styles.muted}>
            {t("ai.quotaDetail", { used: status.tokensUsedToday, limit: status.dailyLimitTokens })}
          </p>
        </>
      )}
    </section>
  );
}
