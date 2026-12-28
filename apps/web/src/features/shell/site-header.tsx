"use client";

import { usePathname } from "next/navigation";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { saveToAccount } from "@/features/preferences/save-to-account";
import { SceneLink } from "./scene-link";

export function DisplayControls({ signedIn }: { signedIn: boolean }) {
  const { t, locale, isDark, setLocale, setTheme } = usePreferences();
  const next = locale === "vi" ? "en" : "vi";

  function changeLanguage() {
    setLocale(next);
    if (signedIn) saveToAccount({ uiLanguage: next });
  }

  function changeTheme() {
    const theme = isDark ? "light" : "dark";
    setTheme(theme);
    if (signedIn) saveToAccount({ uiTheme: theme });
  }

  return (
    <div className="controls" role="group" aria-label={t("common.controls")}>
      <button type="button" className="quiet" aria-label={t("common.languageLabel")} onClick={changeLanguage}>
        {next === "en" ? "English" : "Tiếng Việt"}
      </button>
      <button type="button" className="quiet" onClick={changeTheme}>
        {t(isDark ? "common.themeLight" : "common.themeDark")}
      </button>
    </div>
  );
}

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  const pathname = usePathname();
  return (
    <header className="site-header">
      <a className="skip" href="#main">
        {t("common.skip")}
      </a>
      <SceneLink className="brand" href="/" aria-label={t("common.home")}>
        LearnOps
      </SceneLink>
      <div className="site-tools">
        <DisplayControls signedIn={signedIn} />
        {pathname === "/" && (
          <SceneLink href={signedIn ? "/dashboard" : "/login"}>{t(signedIn ? "landing.continue" : "nav.login")}</SceneLink>
        )}
      </div>
    </header>
  );
}

export function MotionToggle() {
  const { t, motionOff, setMotionOff } = usePreferences();
  return (
    <button type="button" className="quiet motion-toggle" onClick={() => setMotionOff(!motionOff)}>
      {t(motionOff ? "common.motionStart" : "common.motionStop")}
    </button>
  );
}
