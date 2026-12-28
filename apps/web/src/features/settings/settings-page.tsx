"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem, SignedInUser } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { saveToAccount } from "@/features/preferences/save-to-account";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { ChangePassword } from "./change-password";
import { DataExportCard } from "./data-export-card";
import { DeleteAccountPanel } from "./delete-account-panel";
import { DisplayNameForm } from "./display-name-form";
import { SessionsPanel } from "./sessions-panel";

export function SettingsPage() {
  const { t, locale, isDark, setLocale, setTheme } = usePreferences();
  const localeRef = useRef(locale);
  const [me, setMe] = useState<SignedInUser | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = useCallback(async () => {
    const result = await callApi<SignedInUser>("GET", "me", localeRef.current);
    if (result.ok) setMe(result.data);
    setProblem(result.ok ? null : result.problem);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  function chooseLanguage(uiLanguage: "vi" | "en") {
    setLocale(uiLanguage);
    saveToAccount({ uiLanguage });
  }
  function chooseTheme(uiTheme: "light" | "dark") {
    setTheme(uiTheme);
    saveToAccount({ uiTheme });
  }

  return (
    <div className="settings">
      <title>{t("settings.pageTitle")}</title>
      <h1>{t("settings.heading")}</h1>
      <section aria-labelledby="settings-display">
        <h2 id="settings-display">{t("settings.display")}</h2>
        <div className="tags" role="group" aria-label={t("settings.language")}>
          {(["vi", "en"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              lang={choice}
              aria-pressed={locale === choice}
              onClick={() => chooseLanguage(choice)}
            >
              {choice === "vi" ? "Tiếng Việt" : "English"}
            </button>
          ))}
        </div>
        <div className="tags" role="group" aria-label={t("settings.theme")}>
          {(["light", "dark"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={isDark === (choice === "dark")}
              onClick={() => chooseTheme(choice)}
            >
              {t(choice === "light" ? "common.themeLight" : "common.themeDark")}
            </button>
          ))}
        </div>
      </section>
      {problem && <ProblemMessage problem={problem} onReload={() => void load()} />}
      {!me && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("settings.loading")}</span>
        </div>
      )}
      {me && (
        <>
          <section aria-labelledby="settings-account">
            <h2 id="settings-account">{t("settings.account")}</h2>
            <p className="settings-email">{t("settings.signedInAs", { email: me.email })}</p>
            <DisplayNameForm saved={me.displayName} onSaved={(displayName) => setMe({ ...me, displayName })} />
          </section>
          <section aria-labelledby="settings-password">
            <h2 id="settings-password">{t("settings.password")}</h2>
            <p>{t("settings.passwordNote")}</p>
            <ChangePassword email={me.email} />
          </section>
          <SessionsPanel />
          <DataExportCard />
          <DeleteAccountPanel email={me.email} />
        </>
      )}
    </div>
  );
}
