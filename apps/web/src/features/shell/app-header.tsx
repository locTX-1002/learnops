"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { DisplayControls } from "./site-header";

export function AppHeader() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  // Mục học mở ra từ lộ trình, nên menu vẫn sáng ở Lộ trình.
  const section = pathname.startsWith("/items/") ? "roadmaps" : pathname.split("/")[1];
  const [failed, setFailed] = useState(false);

  async function logout() {
    const result = await postAuth("logout", {}, locale);
    if (result.ok) router.replace("/login");
    else setFailed(true);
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
        {(["dashboard", "roadmaps"] as const).map((page) => (
          <Link key={page} href={`/${page}`} aria-current={section === page ? "page" : undefined}>
            {t(`nav.${page}`)}
          </Link>
        ))}
      </nav>
      <div className="site-tools">
        <DisplayControls signedIn />
        <button type="button" className="quiet" onClick={logout}>
          {t("dashboard.logout")}
        </button>
      </div>
      {failed && (
        <p role="alert" className="field-error">
          {t("error.api_unavailable")}
        </p>
      )}
    </header>
  );
}
