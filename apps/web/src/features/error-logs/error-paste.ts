import type { Locale } from "@/i18n";

export const PASTE_TEXTS = {
  vi: {
    paste: "Dán lỗi vừa chép",
    masked: "Đã che mật khẩu hoặc khóa bí mật có trong lỗi. Bạn xem lại trước khi viết tiếp nhé.",
    failed: "Trình duyệt không cho đọc phần vừa chép. Bạn bấm vào ô Hiện tượng rồi dán như bình thường nhé.",
    empty: "Bạn chưa chép chữ nào.",
    tagsLabel: "Tag gợi ý",
  },
  en: {
    paste: "Paste copied error",
    masked: "A password or secret key in the error was hidden. Please check it before you go on.",
    failed: "The browser did not allow reading what you copied. Click the Symptom box and paste as usual.",
    empty: "You have not copied any text yet.",
    tagsLabel: "Suggested tags",
  },
} as const satisfies Record<Locale, Record<string, string>>;

const HIDDEN = "***";
const MAX_PASTE = 4000;
const MAX_CHIPS = 5;

const SECRETS: readonly [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN],
  [/\b(?:gh[pousr]_|github_pat_|sk-|re_|AKIA|xox[abp]-)[\w-]{12,}/g, HIDDEN],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s/]+@/gi, `$1${HIDDEN}@`],
  [
    /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)["']?\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s;,&"']+)/gi,
    `$1${HIDDEN}`,
  ],
];

/** Lỗi chép từ terminal hay kèm chuỗi kết nối và token: che trước khi chữ vào ô, vì ô này tự lưu lên máy chủ. */
export function cleanPastedError(raw: string): { text: string; masked: boolean } {
  const plain = raw.replace(/\r\n?/g, "\n").trim();
  const safe = SECRETS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), plain);
  return { text: safe.slice(0, MAX_PASTE).trimEnd(), masked: safe !== plain };
}

const TAG_SIGNS: readonly [string, RegExp][] = [
  ["sql", /\b(?:npgsql|postgres(?:ql)?|foreign key|sqlstate|duplicate key|syntax error at or near)\b/i],
  ["ef-core", /\b(?:entityframeworkcore|dbcontext|dbupdate\w*exception)\b/i],
  ["docker", /\b(?:docker|dockerfile|container)\b/i],
  ["git", /\b(?:fatal: |merge conflict|non-fast-forward|git (?:push|pull|merge|rebase))/i],
  ["cors", /\bcors\b|access-control-allow-origin/i],
  ["auth", /\b(?:401|403|unauthorized|forbidden)\b/i],
  ["react", /\b(?:react|hydration|jsx)\b/i],
  ["typescript", /\bTS\d{4}\b|\.tsx?\b/],
  ["csharp", /\bCS\d{4}\b|\bSystem\.\w+Exception\b|\.cs\b/],
  ["python", /\bTraceback \(most recent call last\)|\.py\b/],
];

/** Tag đọc được từ chính lỗi đứng trước, rồi tới tag người này hay dùng. Không đoán khi lỗi không có dấu hiệu nào. */
export function suggestTags(symptom: string, used: readonly string[], selected: readonly string[]): string[] {
  const found = TAG_SIGNS.filter(([, sign]) => sign.test(symptom)).map(([tag]) => tag);
  return [...new Set([...found, ...used])].filter((tag) => !selected.includes(tag)).slice(0, MAX_CHIPS);
}
