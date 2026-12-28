"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./error-boundary.module.css";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = usePreferences();
  return (
    <main className="plain" role="alert">
      <h1>{t("error.unknown")}</h1>
      <div className={styles.actions}>
        <button type="button" className="button" onClick={reset}>
          {t("dashboard.retry")}
        </button>
        <Link className="quiet" href="/">
          {t("error.goHome")}
        </Link>
      </div>
    </main>
  );
}
