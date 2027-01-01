"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "./scene-head";

/** Nội dung không còn: cùng cảnh với trang 404, kèm một lối đi tiếp thay cho dòng báo lỗi trơ trọi. */
export function GonePage({ href, back }: { href: string; back: string }) {
  const { t } = usePreferences();
  return (
    <SceneHead scene="lost" low>
      <h1>{t("error.goneTitle")}</h1>
      <p role="alert">{t("roadmap.gone")}</p>
      <Link className="button" href={href}>
        {back}
      </Link>
      <Link className="quiet" href="/trash">
        {t("error.goneTrash")}
      </Link>
    </SceneHead>
  );
}
