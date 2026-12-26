export const HOME_AFTER_LOGIN = "/dashboard";
const PLACEHOLDER_ORIGIN = "https://internal.invalid";

/** Chỉ nhận đường dẫn nội bộ (UC-02, TC-115); mọi giá trị khác về Tổng quan. */
export function safeReturnTo(value: string | string[] | null | undefined): string {
  if (typeof value !== "string" || !value.startsWith("/")) return HOME_AFTER_LOGIN;
  // Trình duyệt coi "\" như "/" và bỏ tab, xuống dòng. URL chuẩn hóa y như vậy, nên phải xét và trả về bản đã chuẩn hóa.
  const url = URL.parse(value, PLACEHOLDER_ORIGIN);
  if (url?.origin !== PLACEHOLDER_ORIGIN || url.pathname.startsWith("//") || /^\/bff(\/|$)/.test(url.pathname)) {
    return HOME_AFTER_LOGIN;
  }
  return url.pathname + url.search + url.hash;
}
