import type { Locale } from "@/i18n";
import { emptyErrorLog, type ErrorLogContent } from "./error-log-data";

export const QUICK_TAGS = ["api", "auth", "sql", "docker", "async", "typescript", "css", "git"] as const;

export type ErrorLogPresetId = "api" | "auth" | "db" | "build" | "ui";

export interface ErrorLogPreset {
  id: ErrorLogPresetId;
  label: Record<Locale, string>;
  tags: readonly string[];
  rootCauseMd: Record<Locale, string>;
  fixMd: Record<Locale, string>;
}

export const ERROR_LOG_PRESET_TEXTS = {
  vi: {
    stripLabel: "Ghi nhanh theo loại lỗi",
    quickTagsLabel: "Gợi ý tag 1 chạm",
  },
  en: {
    stripLabel: "Quick log by error type",
    quickTagsLabel: "One-tap tag suggestions",
  },
} as const satisfies Record<Locale, { stripLabel: string; quickTagsLabel: string }>;

export const ERROR_LOG_PRESETS: readonly ErrorLogPreset[] = [
  {
    id: "api",
    label: { vi: "API / 500", en: "API / 500" },
    tags: ["api"],
    rootCauseMd: {
      vi: "- Endpoint: \n- Status / code: \n- Nguyên nhân gốc: ",
      en: "- Endpoint: \n- Status / code: \n- Root cause: ",
    },
    fixMd: {
      vi: "- Cách sửa: \n- Test kiểm chứng: ",
      en: "- Fix applied: \n- Verification test: ",
    },
  },
  {
    id: "auth",
    label: { vi: "Auth / 401-403", en: "Auth / 401-403" },
    tags: ["auth"],
    rootCauseMd: {
      vi: "- Token / cookie / quyền: \n- Nguyên nhân bị từ chối: ",
      en: "- Token / cookie / permission: \n- Why it was rejected: ",
    },
    fixMd: {
      vi: "- Cách sửa: \n- Đã kiểm tra lại luồng hết phiên: ",
      en: "- Fix applied: \n- Re-checked expiry/auth flow: ",
    },
  },
  {
    id: "db",
    label: { vi: "DB / SQL", en: "DB / SQL" },
    tags: ["sql"],
    rootCauseMd: {
      vi: "- Bảng / truy vấn: \n- Lỗi ràng buộc hoặc hiệu năng: ",
      en: "- Table / query: \n- Constraint or performance issue: ",
    },
    fixMd: {
      vi: "- Truy vấn / migration đã sửa: \n- Cách kiểm chứng: ",
      en: "- Updated query / migration: \n- Verification: ",
    },
  },
  {
    id: "build",
    label: { vi: "Build / Deploy", en: "Build / Deploy" },
    tags: ["docker"],
    rootCauseMd: {
      vi: "- Bước lỗi (build / lint / CI / deploy): \n- Dòng log chính: ",
      en: "- Failing step (build / lint / CI / deploy): \n- Key log line: ",
    },
    fixMd: {
      vi: "- Thay đổi cấu hình / phụ thuộc: \n- Lệnh chạy lại đã pass: ",
      en: "- Config / dependency fix: \n- Passing command: ",
    },
  },
  {
    id: "ui",
    label: { vi: "UI / CSS", en: "UI / CSS" },
    tags: ["css"],
    rootCauseMd: {
      vi: "- Màn hình / viewport / theme: \n- Vấn đề hiển thị hoặc tương phản: ",
      en: "- Page / viewport / theme: \n- Layout or contrast issue: ",
    },
    fixMd: {
      vi: "- CSS / component đã sửa: \n- Đã kiểm 360px, 1280px, sáng/tối: ",
      en: "- Updated CSS / component: \n- Checked 360px, 1280px, light/dark: ",
    },
  },
];

export function getErrorLogPreset(id: string | null): ErrorLogPreset | null {
  if (!id) return null;
  return ERROR_LOG_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Giữ symptom rỗng để không tự gọi API lưu bản ghi lỗi trước khi người dùng gõ hiện tượng thật. */
export function buildPresetErrorLog(
  presetId: string | null,
  itemId: string | null,
  itemTitle: string | null,
  locale: Locale,
): ErrorLogContent {
  const base = emptyErrorLog(itemId, itemTitle);
  const preset = getErrorLogPreset(presetId);
  if (!preset) return base;
  return {
    ...base,
    rootCauseMd: preset.rootCauseMd[locale],
    fixMd: preset.fixMd[locale],
    tags: [...preset.tags],
  };
}

/** Gộp tag đã dùng gần đây với danh sách tag nhanh, loại trùng và loại tag đã chọn. */
export function computeQuickTagChips(selectedTags: string[], recentTags: string[], limit = 8): string[] {
  const selected = new Set(selectedTags);
  const result: string[] = [];
  for (const raw of [...recentTags, ...QUICK_TAGS]) {
    const tag = raw.trim().toLowerCase();
    if (!tag || selected.has(tag) || result.includes(tag)) continue;
    result.push(tag);
    if (result.length >= limit) break;
  }
  return result;
}
