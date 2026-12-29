"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CommandPalette } from "@/features/search/command-palette";
import { NavIcon } from "./nav-icon";
import { DisplayControls } from "./site-header";
import { useLogout } from "./use-logout";

export function AppHeader() {
  const { t } = usePreferences();
  const pathname = usePathname();
  // Mục học và bài tập mở ra từ lộ trình, nên menu vẫn sáng ở Khóa học.
  const section = /^\/(items|homeworks)\//.test(pathname) ? "roadmaps" : pathname.split("/")[1];
  const [askThenLogout, logoutNotice] = useLogout();

  return (
    <header className="app-header">
      <a className="skip" href="#main">
        {t("common.skip")}
      </a>
      <Link className="brand" href="/dashboard">
        LearnOps
      </Link>
      <nav aria-label={t("nav.main")}>
        {(["dashboard", "roadmaps", "notes", "error-logs"] as const).map((page) => (
          <Link key={page} href={`/${page}`} aria-current={section === page ? "page" : undefined}>
            <NavIcon page={page} />
            {t(`nav.${page}`)}
          </Link>
        ))}
      </nav>
      <div className="site-tools">
        <CommandPalette />
        <ActionsMenu id="menu-account" label={t("nav.account")} text={t("nav.account")}>
          <Link href="/profile" aria-current={section === "profile" ? "page" : undefined}>
            {t("profile.heading")}
          </Link>
          <Link href="/settings" aria-current={section === "settings" ? "page" : undefined}>
            {t("settings.heading")}
          </Link>
          <Link href="/trash" aria-current={section === "trash" ? "page" : undefined}>
            {t("trash.heading")}
          </Link>
          <DisplayControls signedIn />
          <button type="button" className="menu-logout" onClick={askThenLogout}>
            <NavIcon page="logout" />
            {t("dashboard.logout")}
          </button>
        </ActionsMenu>
      </div>
      {logoutNotice}
    </header>
  );
}
