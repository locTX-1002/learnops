"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { usePreferences } from "@/features/preferences/preferences-provider";

/** Ghi chú và lỗi đã gặp là hai ngăn của Sổ tay. */
export function NotebookTabs({ current }: { current: "notes" | "error-logs" }) {
  const { t } = usePreferences();
  // Đổi trang vẫn xem đúng khóa đang chọn.
  const course = useSearchParams().get("course");
  return (
    <nav className="notebook-tabs" aria-label={t("nav.notebook")}>
      {(["notes", "error-logs"] as const).map((page) => (
        <Link key={page} href={course ? `/${page}?course=${encodeURIComponent(course)}` : `/${page}`} aria-current={page === current ? "page" : undefined}>
          {t(page === "notes" ? "notes.heading" : "errorLogs.heading")}
        </Link>
      ))}
    </nav>
  );
}
