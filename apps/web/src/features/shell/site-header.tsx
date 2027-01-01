"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DraftBox } from "@/features/drafts/draft-box";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { saveToAccount } from "@/features/preferences/save-to-account";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { NavIcon } from "./nav-icon";
import { SceneLink } from "./scene-link";
import { useLogout } from "./use-logout";

/** Trang giới thiệu lúc nào cũng sáng theo phim, nên ở đó không có nút đổi nền. */
export function DisplayControls({ signedIn, hasTheme = true }: { signedIn: boolean; hasTheme?: boolean }) {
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
      {hasTheme && (
        <button type="button" className="quiet" onClick={changeTheme}>
          {t(isDark ? "common.themeLight" : "common.themeDark")}
        </button>
      )}
    </div>
  );
}

/** Trang công khai nằm ngoài DraftsProvider nên tự mở hộp nháp: đăng xuất ở đây cũng phải lưu nốt rồi xóa nháp (BR-43). */
function PublicAccountMenu() {
  const { t, locale } = usePreferences();
  const [drafts] = useState(() => new DraftBox());
  const [logout, logoutNotice] = useLogout(drafts);
  useEffect(() => {
    drafts.speak(locale);
  }, [drafts, locale]);

  return (
    <>
      <ActionsMenu id="menu-public-account" label={t("nav.account")} text={t("nav.account")}>
        <SceneLink href="/dashboard">{t("landing.continue")}</SceneLink>
        <Link href="/profile">{t("profile.heading")}</Link>
        <button type="button" className="menu-logout" onClick={logout}>
          <NavIcon page="logout" />
          {t("dashboard.logout")}
        </button>
      </ActionsMenu>
      {logoutNotice}
    </>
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
        <DisplayControls signedIn={signedIn} hasTheme={pathname !== "/"} />
        {pathname === "/" && (signedIn ? <PublicAccountMenu /> : <SceneLink href="/login">{t("nav.login")}</SceneLink>)}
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
