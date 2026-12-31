const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

export function buildContentSecurityPolicy(options: {
  nonce: string;
  isDev: boolean;
  isHttps: boolean;
}): string {
  const { nonce, isDev, isHttps } = options;
  return [
    "default-src 'self'",
    // strict-dynamic: script của Next.js (có nonce) được phép nạp tiếp script Turnstile, không cần mở cả tên miền.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? " ws:" : ""}`,
    `frame-src ${TURNSTILE_ORIGIN} ${YOUTUBE_EMBED_ORIGIN}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Safari nâng cả http://localhost lên https, nên chỉ bật khi web thật sự chạy https.
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
