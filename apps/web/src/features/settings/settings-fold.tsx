import type { ReactNode } from "react";
import styles from "./account-lifecycle.module.css";

/** Mục ít dùng thu thành một dòng. Đóng lại vẫn giữ chữ đang gõ vì phần bên trong không bị gỡ khỏi trang. */
export function SettingsFold({ title, value, children }: { title: string; value?: string; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>
        <span className={styles.foldTitle}>{title}</span>
        {value && <span className={styles.foldValue}>{value}</span>}
      </summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );
}
