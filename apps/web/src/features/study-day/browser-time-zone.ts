export const FALLBACK_TIMEZONE = "Asia/Ho_Chi_Minh";

/** Ngày học đổi lúc 4 giờ sáng theo múi giờ này (BR-71). */
export function detectBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim();
    return resolved && resolved.length > 0 && resolved.length <= 64 ? resolved : FALLBACK_TIMEZONE;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}
