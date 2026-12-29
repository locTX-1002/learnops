"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SLOW_READS_EVENT } from "./api-client";
import styles from "./slow-server-note.module.css";

/** Máy chủ miễn phí ngủ khi vắng khách: nói rõ đang chờ gì để người dùng không tưởng trang hỏng. */
export function SlowServerNote() {
  const { t } = usePreferences();
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const update = (event: Event) => setIsSlow((event as CustomEvent<number>).detail > 0);
    window.addEventListener(SLOW_READS_EVENT, update);
    return () => window.removeEventListener(SLOW_READS_EVENT, update);
  }, []);
  return (
    <div role="status" className={styles.place}>
      {isSlow && <p className={styles.note}>{t("error.serverWaking")}</p>}
    </div>
  );
}
