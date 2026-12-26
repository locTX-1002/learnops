const MARKDOWN_SCHEMES = ["http:", "https:", "mailto:"];
const RESOURCE_SCHEMES = ["http:", "https:"];
const MAX_RESOURCE_URL = 2000;

/** Link trong markdown chỉ giữ http, https, mailto (BR-41). Link khác thành chữ thường. */
export function safeMarkdownHref(href: string | undefined): string | null {
  const url = href ? URL.parse(href) : null;
  return url && MARKDOWN_SCHEMES.includes(url.protocol) ? url.href : null;
}

/** Người dùng hay dán thiếu https, nên tự thêm. Trả null khi không phải link web (BR-30). */
export function toResourceUrl(text: string): string | null {
  const trimmed = text.trim();
  const full = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = URL.parse(full);
  const usable = url && RESOURCE_SCHEMES.includes(url.protocol) && !/\s/.test(full) && full.length <= MAX_RESOURCE_URL;
  return usable ? full : null;
}
