"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { DisplayControls } from "./site-header";

export function AppHeader() {
  const { t, locale } = usePreferences();
  const router = useRouter();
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
