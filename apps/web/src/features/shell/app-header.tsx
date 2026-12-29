"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CommandPalette } from "@/features/search/command-palette";
import { ConfirmDialog } from "./confirm-dialog";
import { NavIcon } from "./nav-icon";
import { DisplayControls } from "./site-header";

export function AppHeader() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  // Mục học và bài tập mở ra từ lộ trình, nên menu vẫn sáng ở Khóa học.
  const section = /^\/(items|homeworks)\//.test(pathname) ? "roadmaps" : pathname.split("/")[1];
  const [failed, setFailed] = useState(false);
  const drafts = useDrafts();
  const leaving = useRef(false);
  const [unsaved, setUnsaved] = useState(0);

  /** Lưu nốt nháp trước. Còn nháp chưa lưu được thì hỏi, vì đăng xuất xong nháp bị xóa (BR-43). */
  async function askThenLogout() {
    if (leaving.current) return;
    leaving.current = true;
    const left = await drafts.saveAll();
    if (left > 0) setUnsaved(left);
    else await logout();
    leaving.current = false;
  }

  async function logout() {
    setUnsaved(0);
    const result = await postAuth("logout", {}, locale);
    if (!result.ok) return setFailed(true);
    // Chỉ xóa nháp khi đã đăng xuất thật: đăng xuất hỏng thì người dùng còn ở lại và còn cần nháp.
    await drafts.discardAll();
    router.replace("/login");
  }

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
          <DisplayControls signedIn />
          <Link href="/trash" aria-current={section === "trash" ? "page" : undefined}>
            {t("trash.heading")}
          </Link>
          <Link href="/settings" aria-current={section === "settings" ? "page" : undefined}>
            {t("settings.heading")}
          </Link>
          <button type="button" onClick={askThenLogout}>
            {t("dashboard.logout")}
          </button>
        </ActionsMenu>
      </div>
      {unsaved > 0 && (
        <ConfirmDialog
          title={t("logout.unsavedTitle", { count: unsaved })}
          confirmLabel={t("dashboard.logout")}
          stayLabel={t("logout.stay")}
          onConfirm={logout}
          onClose={() => setUnsaved(0)}
        >
          <p>{t("logout.unsavedBody")}</p>
        </ConfirmDialog>
      )}
      {failed && (
        <p role="alert" className="field-error">
          {t("error.api_unavailable")}
        </p>
      )}
    </header>
  );
}
