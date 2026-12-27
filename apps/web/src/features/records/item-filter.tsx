"use client";

import { useState } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { ItemPicker } from "@/features/items/item-picker";
import { usePreferences } from "@/features/preferences/preferences-provider";

/** Lọc danh sách theo mục học. itemId lấy từ địa chỉ trang. */
export function ItemFilter({
  itemId,
  describe,
  onChange,
}: {
  itemId: string | null;
  describe: (itemName: string) => string;
  onChange: (itemId: string | null) => void;
}) {
  const { t } = usePreferences();
  const [picking, setPicking] = useState(false);
  if (itemId) return <ActiveFilter key={itemId} itemId={itemId} describe={describe} onClear={() => onChange(null)} />;
  return (
    <>
      <button type="button" className="text-link" onClick={() => setPicking(true)}>
        {t("notes.filterByItem")}
      </button>
      {picking && (
        <ItemPicker
          title={t("notes.filterByItem")}
          submitLabel={t("notes.filter")}
          onPick={(item) => {
            setPicking(false);
            onChange(item.id);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

function ActiveFilter({
  itemId,
  describe,
  onClear,
}: {
  itemId: string;
  describe: (itemName: string) => string;
  onClear: () => void;
}) {
  const { t } = usePreferences();
  const { data, problem } = useApiData<{ title: string }>(`items/${encodeURIComponent(itemId)}`);
  return (
    <p>
      {problem ? t("notes.itemGone") : data && describe(data.title)}{" "}
      <button type="button" className="text-link" onClick={onClear}>
        {t("notes.clearFilter")}
      </button>
    </p>
  );
}
