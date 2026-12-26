import type { Locale } from "@/i18n";

export const THEME_COOKIE = "theme";
export const MOTION_COOKIE = "motion";
export const PREFERENCE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** "system" nghĩa là chưa chọn, theo hệ điều hành. */
export type ThemeChoice = "light" | "dark" | "system";

export interface Preferences {
  locale: Locale;
  theme: ThemeChoice;
  motionOff: boolean;
}

export function parseTheme(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}
