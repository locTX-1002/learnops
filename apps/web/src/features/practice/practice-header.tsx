"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { PracticeId } from "./practice-data";
import { practiceHint, practiceName, practiceText } from "./practice-texts";
import styles from "./practice.module.css";

/** Đầu trang chung của mọi phần luyện, để tên trong danh sách và tên trên trang luôn là một. */
export function PracticeHeader({ id, children }: { id: PracticeId; children?: ReactNode }) {
  const { locale } = usePreferences();
  return (
    <header className={styles.gameHead}>
      <title>{`${practiceName(locale, id)}, LearnOps`}</title>
      <Link href="/practice">{practiceText(locale, "back")}</Link>
      <h1>{practiceName(locale, id)}</h1>
      <p>{practiceHint(locale, id)}</p>
      {children}
    </header>
  );
}
