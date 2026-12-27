"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { LogoutDialog } from "./logout-dialog";
import { DisplayControls } from "./site-header";

export function AppHeader() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  // Mục học mở ra từ lộ trình, nên menu vẫn sáng ở Lộ trình.
  const section = pathname.startsWith("/items/") ? "roadmaps" : pathname.split("/")[1];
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
            {t(`nav.${page}`)}
          </Link>
        ))}
      </nav>
      <div className="site-tools">
        <DisplayControls signedIn />
        <button type="button" className="quiet" onClick={askThenLogout}>
          {t("dashboard.logout")}
        </button>
      </div>
      {unsaved > 0 && <LogoutDialog count={unsaved} onConfirm={logout} onClose={() => setUnsaved(0)} />}
      {failed && (
        <p role="alert" className="field-error">
          {t("error.api_unavailable")}
        </p>
      )}
    </header>
  );
}
