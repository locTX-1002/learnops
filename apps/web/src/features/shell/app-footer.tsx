"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { MotionToggle } from "./site-header";
import styles from "./app-footer.module.css";

/** Chân trang gọn trong ứng dụng: giữ lối vào Quyền riêng tư và nút tắt chuyển động mà không che thanh tab đáy. */
export function AppFooter() {
  const { t } = usePreferences();
  return (
    <footer className={styles.footer}>
      <Link href="/privacy" className={styles.link}>
        {t("privacy.navLabel")}
      </Link>
      <div className={styles.motion}>
        <MotionToggle />
      </div>
    </footer>
  );
}
