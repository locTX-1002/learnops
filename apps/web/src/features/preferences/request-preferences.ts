import "server-only";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, resolveLocale, translate, type Translate } from "@/i18n";
import { MOTION_COOKIE, parseTheme, THEME_COOKIE, type Preferences } from "./preferences";

export async function readPreferences(): Promise<Preferences> {
  const jar = await cookies();
  const requestHeaders = await headers();
  return {
    locale: resolveLocale(jar.get(LOCALE_COOKIE)?.value, requestHeaders.get("accept-language")),
    theme: parseTheme(jar.get(THEME_COOKIE)?.value),
    motionOff: jar.get(MOTION_COOKIE)?.value === "off",
  };
}

export async function getTranslate(): Promise<Translate> {
  const { locale } = await readPreferences();
  return (key, params) => translate(locale, key, params);
}
