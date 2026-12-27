"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ItemPicker } from "./item-picker";

export interface Attachment {
  itemId: string | null;
  itemTitle: string | null;
}

/** Mục học đang gắn với ghi chú hoặc bản ghi lỗi: mở, đổi, bỏ gắn (BR-06). */
export function AttachedItem({ itemId, itemTitle, onChange }: Attachment & { onChange: (change: Attachment) => void }) {
  const { t } = usePreferences();
  const [picking, setPicking] = useState(false);
  return (
    <div className="attached-item">
      {itemId && (
        <span>
          {t("note.attachedTo")} <Link href={`/items/${itemId}`}>{itemTitle ?? t("note.thisItem")}</Link>
        </span>
      )}
      <button type="button" className="text-link" onClick={() => setPicking(true)}>
        {t(itemId ? "note.changeItem" : "note.attach")}
      </button>
      {itemId && (
        <button type="button" className="text-link" onClick={() => onChange({ itemId: null, itemTitle: null })}>
          {t("note.detach")}
        </button>
      )}
      {picking && (
        <ItemPicker
          title={t("note.attach")}
          submitLabel={t("note.attachSubmit")}
          onPick={(item) => {
            setPicking(false);
            onChange({ itemId: item.id, itemTitle: item.title });
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
