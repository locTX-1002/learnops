"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./public-footer.module.css";

export function PublicFooter() {
  const { t } = usePreferences();
  return (
    <footer className={styles.footer}>
      <Link href="/privacy" className={styles.link}>
        {t("privacy.navLabel")}
      </Link>
    </footer>
  );
}
