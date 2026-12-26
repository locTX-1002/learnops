"use client";

import { memo, useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { Markdown } from "./markdown";

const PREVIEW_AFTER_MS = 200;
/** Đo trên máy thật: nội dung 150 KB nhiều tiêu đề mất khoảng 5 giây để vẽ, gõ chữ nào cũng khựng. */
const MAX_LIVE_PREVIEW = 30_000;

/** Vẽ khi ngừng gõ một nhịp. Nội dung dài thì chỉ vẽ khi người dùng bấm, để ô soạn không bị đơ. */
export const LivePreview = memo(function LivePreview({ source, empty }: { source: string; empty: string }) {
  const { t } = usePreferences();
  const long = source.length > MAX_LIVE_PREVIEW;
  const [shown, setShown] = useState(long ? "" : source);
  useEffect(() => {
    if (long) return;
    const timer = setTimeout(() => setShown(source), PREVIEW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [source, long]);
  return (
    <>
      {long && shown !== source && (
        <p className="note">
          {t("note.previewLong")}{" "}
          <button type="button" className="text-link" onClick={() => setShown(source)}>
            {t("note.previewRefresh")}
          </button>
        </p>
      )}
      {shown.trim() ? <Rendered source={shown} /> : !long && <p className="note">{empty}</p>}
    </>
  );
});
const Rendered = memo(Markdown);
