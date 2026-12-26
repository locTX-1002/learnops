"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";

export function RecordTime({ iso }: { iso: string }) {
  const { locale } = usePreferences();
  const text = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  return <time dateTime={iso}>{text}</time>;
}
