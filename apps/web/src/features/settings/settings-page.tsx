"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem, SignedInUser } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";
import { saveToAccount } from "@/features/preferences/save-to-account";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { AiSettingsCard } from "@/features/ai/ai-settings-card";
import { ChangePassword } from "./change-password";
import { DataExportCard } from "./data-export-card";
import { DeleteAccountPanel } from "./delete-account-panel";
import { DisplayNameForm } from "./display-name-form";
import { SessionsPanel } from "./sessions-panel";
import { SettingsFold } from "./settings-fold";

export function SettingsPage() {
  const { t, locale, isDark, setLocale, setTheme } = usePreferences();
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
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
    saveToAccount({ uiLanguage }, uiLanguage);
  }
  function chooseTheme(uiTheme: "light" | "dark") {
    setTheme(uiTheme);
    saveToAccount({ uiTheme }, locale);
  }

  return (
    <div className="settings">
      <title>{t("settings.pageTitle")}</title>
      <SceneHead scene="account">
        <h1>{t("settings.heading")}</h1>
      </SceneHead>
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
            <SettingsFold title={t("settings.changeName")} value={me.displayName}>
              <DisplayNameForm saved={me.displayName} onSaved={(displayName) => setMe({ ...me, displayName })} />
            </SettingsFold>
          </section>
          <section aria-labelledby="settings-security">
            <h2 id="settings-security">{t("settings.security")}</h2>
            <SettingsFold title={t("settings.password")}>
              <p>{t("settings.passwordNote")}</p>
              <ChangePassword email={me.email} />
            </SettingsFold>
            <SessionsPanel />
          </section>
          <section aria-labelledby="settings-privacy">
            <h2 id="settings-privacy">{t("settings.privacyTitle")}</h2>
            <DataExportCard />
            <SettingsFold title={t("settings.deleteTitle")}>
              <DeleteAccountPanel email={me.email} />
            </SettingsFold>
          </section>
          <AiSettingsCard />
        </>
      )}
    </div>
  );
}
