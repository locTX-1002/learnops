import type { ReactNode } from "react";
import styles from "./scene-head.module.css";

export type StationScene = "notebook" | "review" | "practice" | "account" | "lost";

/** Đầu trang có cảnh: mỗi khu là một góc của cùng nhà ga ở trang Hôm nay. Trang làm bài dùng bản thấp để nhường chỗ. */
export function SceneHead({ scene, low, children }: { scene: StationScene; low?: boolean; children: ReactNode }) {
  return (
    <header className={styles.head} data-scene={scene} data-low={low}>
      {children}
    </header>
  );
}
