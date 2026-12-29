"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";

export default function NotFound() {
  const { t } = usePreferences();
  return (
    <main className="plain in-app">
      <title>{`${t("error.notFoundTitle")}, LearnOps`}</title>
      <h1>{t("error.notFoundTitle")}</h1>
      <p>{t("error.notFoundBody")}</p>
      <Link className="button" href="/">
        {t("error.goHome")}
      </Link>
      <Link className="quiet" href="/dashboard">
        {t("nav.dashboard")}
      </Link>
    </main>
  );
}
