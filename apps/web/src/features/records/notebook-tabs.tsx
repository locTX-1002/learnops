"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";

/** Ghi chú và lỗi đã gặp là hai ngăn của Sổ tay. */
export function NotebookTabs({ current }: { current: "notes" | "error-logs" }) {
  const { t } = usePreferences();
  return (
    <nav className="notebook-tabs" aria-label={t("nav.notebook")}>
      {(["notes", "error-logs"] as const).map((page) => (
        <Link key={page} href={`/${page}`} aria-current={page === current ? "page" : undefined}>
          {t(page === "notes" ? "notes.heading" : "errorLogs.heading")}
        </Link>
      ))}
    </nav>
  );
}
