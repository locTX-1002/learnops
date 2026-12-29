"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./play.module.css";

/** Mỗi câu một dòng: đúng ngay hay phải thử lại mấy lần. */
export function ResultList({ rows }: { rows: { key: string; label: string; misses: number }[] }) {
  const { t } = usePreferences();
  return (
    <ul className={styles.results}>
      {rows.map(({ key, label, misses }) => (
        <li key={key}>
          <span>{label}</span>
          <span>{misses > 0 ? t("play.misses", { count: misses }) : t("play.rightAway")}</span>
        </li>
      ))}
    </ul>
  );
}
