"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { DraftBox } from "./draft-box";

const DraftsContext = createContext<DraftBox | null>(null);

export function useDrafts(): DraftBox {
  const value = useContext(DraftsContext);
  if (!value) throw new Error("useDrafts phải nằm trong DraftsProvider");
  return value;
}

/** Nằm ở khung chung: nháp của ghi chú đã đóng vẫn tự lưu khi có mạng lại, ở bất kỳ trang nào. */
export function DraftsProvider({ children }: { children: ReactNode }) {
  const { locale } = usePreferences();
  const [box] = useState(() => new DraftBox());
  useEffect(() => {
    box.speak(locale);
  }, [box, locale]);
  useEffect(() => {
    void box.open();
    const sync = () => void box.sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [box]);
  return <DraftsContext value={box}>{children}</DraftsContext>;
}
