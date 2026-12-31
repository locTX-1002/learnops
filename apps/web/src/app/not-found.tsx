"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";

export default function NotFound() {
  const { t } = usePreferences();
  return (
    <main className="in-app">
      <title>{`${t("error.notFoundTitle")}, LearnOps`}</title>
      <SceneHead scene="lost">
        <h1>{t("error.notFoundTitle")}</h1>
        <p>{t("error.notFoundBody")}</p>
        <Link className="button" href="/">
          {t("error.goHome")}
        </Link>
        <Link className="quiet" href="/dashboard">
          {t("nav.dashboard")}
        </Link>
      </SceneHead>
    </main>
  );
}
