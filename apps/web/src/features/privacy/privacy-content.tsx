"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./privacy.module.css";

export function PrivacyContent() {
  const { t } = usePreferences();

  return (
    <article className={styles.page}>
      <title>{t("privacy.pageTitle")}</title>
      <h1>{t("privacy.heading")}</h1>
      <p className={styles.lead}>{t("privacy.intro")}</p>

      <section aria-labelledby="privacy-retention">
        <h2 id="privacy-retention">{t("privacy.retentionTitle")}</h2>
        <ul className={styles.list}>
          <li>{t("privacy.retentionTrash")}</li>
          <li>{t("privacy.retentionAccount")}</li>
          <li>{t("privacy.retentionBackup")}</li>
          <li>{t("privacy.retentionSignup")}</li>
          <li>{t("privacy.retentionEmail")}</li>
        </ul>
      </section>

      <section aria-labelledby="privacy-browser">
        <h2 id="privacy-browser">{t("privacy.browserTitle")}</h2>
        <p>{t("privacy.browserDrafts")}</p>
        <p>{t("privacy.browserShared")}</p>
      </section>

      <section aria-labelledby="privacy-turnstile">
        <h2 id="privacy-turnstile">{t("privacy.turnstileTitle")}</h2>
        <p>{t("privacy.turnstileBody")}</p>
      </section>

      <section aria-labelledby="privacy-ai">
        <h2 id="privacy-ai">{t("privacy.aiTitle")}</h2>
        <p>{t("privacy.aiBody")}</p>
        <p>{t("privacy.aiWarning")}</p>
      </section>
    </article>
  );
}
