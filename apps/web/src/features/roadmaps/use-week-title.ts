"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";

export function useWeekTitle() {
  const { t } = usePreferences();
  return ({ position, name }: { position: number; name: string | null }) =>
    name ? t("dashboard.weekNamed", { position, name }) : t("dashboard.week", { position });
}
