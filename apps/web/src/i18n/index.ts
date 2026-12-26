import { en } from "./en";
import { vi, type MessageKey } from "./vi";

export type { MessageKey };
export type Locale = "vi" | "en";
export type MessageParams = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: MessageParams) => string;

export const LOCALE_COOKIE = "lang";
export const MESSAGES: Record<Locale, Partial<Record<MessageKey, string>>> = { vi, en };

export function isLocale(value: unknown): value is Locale {
  return value === "vi" || value === "en";
}

export function translate(locale: Locale, key: MessageKey, params: MessageParams = {}): string {
  // Chuỗi chưa dịch thì hiện tiếng Việt (FR-11, TC-54).
  const text = MESSAGES[locale][key] || vi[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/** Lần đầu vào app: ngôn ngữ ưu tiên nhất của trình duyệt là tiếng Việt thì hiện tiếng Việt, còn lại tiếng Anh (FR-11). */
export function localeFromBrowser(acceptLanguage: string | null | undefined): Locale {
  let best = "";
  let bestWeight = 0;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const [tag = "", ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const weight = q ? Number.parseFloat(q.slice(2)) : 1;
    if (tag && weight > bestWeight) {
      best = tag.split("-")[0]!;
      bestWeight = weight;
    }
  }
  return best === "vi" ? "vi" : "en";
}

export function resolveLocale(
  cookie: string | null | undefined,
  acceptLanguage: string | null | undefined,
): Locale {
  return isLocale(cookie) ? cookie : localeFromBrowser(acceptLanguage);
}
