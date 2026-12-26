"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { DisplayControls } from "./site-header";

/** Chỗ đứng tạm sau khi đăng nhập, chờ trang Tổng quan (FR-03). */
export function Welcome({ name }: { name: string | null }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  async function logout() {
    const result = await postAuth("logout", {}, locale);
    if (result.ok) router.replace("/login");
    else setFailed(true);
  }

  return (
    <>
      <title>{t("dashboard.pageTitle")}</title>
      <header className="site-header">
        <span className="brand">LearnOps</span>
        <div className="site-tools">
          <DisplayControls signedIn />
          <button type="button" className="quiet" onClick={logout}>
            {t("dashboard.logout")}
          </button>
        </div>
      </header>
      <main className="plain">
        <h1>{name === null ? t("dashboard.unavailable") : t("dashboard.title", { name })}</h1>
        <p role={failed ? "alert" : undefined}>
          {t(failed || name === null ? "error.api_unavailable" : "dashboard.body")}
        </p>
      </main>
    </>
  );
}
