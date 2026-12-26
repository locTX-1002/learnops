export const HOME_AFTER_LOGIN = "/dashboard";
const PLACEHOLDER_ORIGIN = "https://internal.invalid";

/** Chỉ nhận đường dẫn nội bộ (UC-02, TC-115); mọi giá trị khác về Tổng quan. */
export function safeReturnTo(value: string | string[] | null | undefined): string {
  // Trình duyệt coi "\" như "/" và bỏ tab, xuống dòng, nên các ký tự này có thể biến đường dẫn thành trang ngoài.
  if (typeof value !== "string" || !/^\/(?![/\\])/.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) {
    return HOME_AFTER_LOGIN;
  }
  const url = new URL(value, PLACEHOLDER_ORIGIN);
  if (url.origin !== PLACEHOLDER_ORIGIN || url.pathname.startsWith("//") || /^\/bff(\/|$)/.test(url.pathname)) {
    return HOME_AFTER_LOGIN;
  }
  return url.pathname + url.search + url.hash;
}
