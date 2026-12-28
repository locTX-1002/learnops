"use client";

import { translate } from "@/i18n";
import styles from "./error-boundary.module.css";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="vi">
      <body className={styles.globalPage}>
        <main className={styles.globalCard} role="alert">
          <h1>{translate("vi", "error.unknown")}</h1>
          <div className={styles.actions}>
            <button type="button" className={styles.retryButton} onClick={reset}>
              {translate("vi", "dashboard.retry")}
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Dùng thẻ <a> thường để thoát hẳn khi RootLayout/router bị lỗi. */}
            <a className={styles.homeLink} href="/">
              {translate("vi", "error.goHome")}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
