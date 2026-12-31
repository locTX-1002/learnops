"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./public-footer.module.css";
import { MotionToggle } from "./site-header";

export function PublicFooter() {
  const { t } = usePreferences();
  return (
    <footer className={styles.footer}>
      <Link href="/privacy" className={styles.link}>
        {t("privacy.navLabel")}
      </Link>
      <MotionToggle />
    </footer>
  );
}
