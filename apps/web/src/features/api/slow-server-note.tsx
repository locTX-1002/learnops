"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SLOW_READS_EVENT } from "./api-client";
import styles from "./slow-server-note.module.css";

/** Máy chủ miễn phí ngủ khi vắng khách hoặc máy mất mạng: nói rõ tình trạng để người dùng không tưởng trang hỏng. */
export function SlowServerNote() {
  const { t } = usePreferences();
  const [isSlow, setIsSlow] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  useEffect(() => {
    const updateSlow = (event: Event) => setIsSlow((event as CustomEvent<number>).detail > 0);
    const updateOnline = () => setIsOffline(!navigator.onLine);
    updateOnline();
    window.addEventListener(SLOW_READS_EVENT, updateSlow);
    window.addEventListener("offline", updateOnline);
    window.addEventListener("online", updateOnline);
    return () => {
      window.removeEventListener(SLOW_READS_EVENT, updateSlow);
      window.removeEventListener("offline", updateOnline);
      window.removeEventListener("online", updateOnline);
    };
  }, []);
  const message = isOffline ? t("error.offline") : isSlow ? t("error.serverWaking") : null;
  return (
    <div role="status" className={styles.place}>
      {message && <p className={styles.note}>{message}</p>}
    </div>
  );
}
