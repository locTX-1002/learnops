"use client";

import {
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { isLocale, LOCALE_COOKIE, translate, type Locale, type Translate } from "@/i18n";
import {
  MOTION_COOKIE,
  PREFERENCE_MAX_AGE_SECONDS,
  THEME_COOKIE,
  type Preferences,
  type ThemeChoice,
} from "./preferences";

interface PreferencesValue extends Preferences {
  t: Translate;
  isDark: boolean;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Exclude<ThemeChoice, "system">) => void;
  setMotionOff: (off: boolean) => void;
  /** Vừa đăng nhập: lựa chọn lưu trong tài khoản thắng lựa chọn của máy đang dùng (FR-11, TC-53, TC-97). */
  adoptAccount: (user: { uiLanguage: string; uiTheme: string }) => void;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);
const DARK_QUERY = "(prefers-color-scheme: dark)";

function remember(name: string, value: string) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Path=/; Max-Age=${PREFERENCE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

function subscribeSystemTheme(onChange: () => void) {
  const query = matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function PreferencesProvider({
  initial,
  children,
}: {
  initial: Preferences;
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState(initial);
  const systemDark = useSyncExternalStore(
    subscribeSystemTheme,
    () => matchMedia(DARK_QUERY).matches,
    () => false,
  );

  // Ghi thẳng lên <html> để đổi ngay mà không tải lại trang, nhờ vậy chữ đang gõ còn nguyên (FR-11).
  const setLocale = useCallback((locale: Locale) => {
    remember(LOCALE_COOKIE, locale);
    document.documentElement.lang = locale;
    setPreferences((current) => ({ ...current, locale }));
  }, []);
  const setTheme = useCallback((theme: Exclude<ThemeChoice, "system">) => {
    remember(THEME_COOKIE, theme);
    document.documentElement.dataset.theme = theme;
    setPreferences((current) => ({ ...current, theme }));
  }, []);
  const setMotionOff = useCallback((motionOff: boolean) => {
    remember(MOTION_COOKIE, motionOff ? "off" : "on");
    document.documentElement.dataset.motion = motionOff ? "off" : "on";
    setPreferences((current) => ({ ...current, motionOff }));
  }, []);

  const adoptAccount = useCallback<PreferencesValue["adoptAccount"]>(
    ({ uiLanguage, uiTheme }) => {
      if (isLocale(uiLanguage)) setLocale(uiLanguage);
      if (uiTheme === "light" || uiTheme === "dark") setTheme(uiTheme);
    },
    [setLocale, setTheme],
  );

  const value = useMemo<PreferencesValue>(
    () => ({
      ...preferences,
      t: (key, params) => translate(preferences.locale, key, params),
      isDark: preferences.theme === "system" ? systemDark : preferences.theme === "dark",
      setLocale,
      setTheme,
      setMotionOff,
      adoptAccount,
    }),
    [preferences, systemDark, setLocale, setTheme, setMotionOff, adoptAccount],
  );
  return <PreferencesContext value={value}>{children}</PreferencesContext>;
}

export function usePreferences(): PreferencesValue {
  const value = use(PreferencesContext);
  if (!value) throw new Error("usePreferences phải nằm trong PreferencesProvider.");
  return value;
}

export function useOptionalLocale(): Locale {
  return use(PreferencesContext)?.locale ?? "vi";
}
