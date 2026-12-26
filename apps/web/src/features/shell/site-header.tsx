"use client";

import { usePathname } from "next/navigation";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneLink } from "./scene-link";

export function DisplayControls() {
  const { t, locale, isDark, setLocale, setTheme } = usePreferences();
  const next = locale === "vi" ? "en" : "vi";
  return (
    <div className="controls" role="group" aria-label={t("common.controls")}>
      <button type="button" className="quiet" aria-label={t("common.languageLabel")} onClick={() => setLocale(next)}>
        {next === "en" ? "English" : "Tiếng Việt"}
      </button>
      <button type="button" className="quiet" onClick={() => setTheme(isDark ? "light" : "dark")}>
        {t(isDark ? "common.themeLight" : "common.themeDark")}
      </button>
    </div>
  );
}

export function SiteHeader() {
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
        <DisplayControls />
        {pathname === "/" && <SceneLink href="/login">{t("nav.login")}</SceneLink>}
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
