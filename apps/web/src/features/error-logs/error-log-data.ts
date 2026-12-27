import { callApi, type ApiResult } from "@/features/api/api-client";
import { failedOutcome, type SaveOutcome, type Versioned } from "@/features/drafts/autosave";
import type { Draft } from "@/features/drafts/draft-store";
import type { Locale } from "@/i18n";

export const NEW_PATH = "/error-logs/new";
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

export interface ErrorLogSummary {
  id: string;
  symptom: string;
  tags: string[];
  itemTitle: string | null;
  updatedAt: string;
}

export interface ErrorLogDetail {
  id: string;
  symptom: string;
  rootCauseMd: string | null;
  fixMd: string | null;
  tags: string[];
  itemId: string | null;
  itemTitle: string | null;
  version: number;
}

/** Phần người dùng sửa được. itemTitle chỉ để hiện, không gửi lên. */
export interface ErrorLogContent {
  symptom: string;
  rootCauseMd: string;
  fixMd: string;
  tags: string[];
  itemId: string | null;
  itemTitle: string | null;
}

const SAVED_PREFIX = "error:";
const NEW_PREFIX = "error-new:";
export const errorLogDraftKey = (id: string) => SAVED_PREFIX + id;
/** Bản mới chưa có mã. Mỗi mục học giữ một bản đang viết dở, để bấm "Ghi lỗi" ở mục khác không mở nhầm. */
export const newErrorLogDraftKey = (itemId: string | null) => NEW_PREFIX + (itemId ?? "");

/** null khi không phải nháp nhật ký lỗi. */
export function readErrorLogDraft({ key, content }: Pick<Draft, "key" | "content">) {
  if (!isErrorLogContent(content)) return null;
  if (key.startsWith(NEW_PREFIX)) return { id: null, itemId: key.slice(NEW_PREFIX.length) || null, content };
  if (key.startsWith(SAVED_PREFIX)) return { id: key.slice(SAVED_PREFIX.length), itemId: null, content };
  return null;
}

export function isErrorLogContent(value: unknown): value is ErrorLogContent {
  const log = value as Partial<ErrorLogContent> | null;
  return (
    typeof log === "object" &&
    [log?.symptom, log?.rootCauseMd, log?.fixMd].every((text) => typeof text === "string") &&
    Array.isArray(log?.tags) &&
    log.tags.every((tag) => typeof tag === "string")
  );
}

export const emptyErrorLog = (itemId: string | null, itemTitle: string | null): ErrorLogContent => ({
  symptom: "",
  rootCauseMd: "",
  fixMd: "",
  tags: [],
  itemId,
  itemTitle,
});

export const toVersioned = (log: ErrorLogDetail): Versioned<ErrorLogContent> => ({
  content: {
    symptom: log.symptom,
    rootCauseMd: log.rootCauseMd ?? "",
    fixMd: log.fixMd ?? "",
    tags: log.tags,
    itemId: log.itemId,
    itemTitle: log.itemTitle,
  },
  version: log.version,
});

export const sameErrorLog = (a: ErrorLogContent, b: ErrorLogContent) =>
  a.symptom.trim() === b.symptom.trim() &&
  a.rootCauseMd === b.rootCauseMd &&
  a.fixMd === b.fixMd &&
  a.itemId === b.itemId &&
  a.tags.toSorted().join("\n") === b.tags.toSorted().join("\n");

/** Hiện tượng là phần bắt buộc: chưa có thì chỉ giữ nháp trong trình duyệt (FR-04, TC-122). */
export const hasSymptom = ({ symptom }: ErrorLogContent) => symptom.trim() !== "";

/** Thêm một hoặc nhiều tag cách nhau bằng dấu phẩy, theo đúng cách API chuẩn hóa (BR-31). */
export function addTags(tags: string[], typed: string): string[] {
  const added = typed
    .split(",")
    .map((tag) => tag.trim().toLowerCase().slice(0, MAX_TAG_LENGTH).trim())
    .filter(Boolean);
  return [...new Set([...tags, ...added])].slice(0, MAX_TAGS);
}

const toBody = (log: ErrorLogContent) => ({
  symptom: log.symptom.trim(),
  rootCauseMd: log.rootCauseMd || null,
  fixMd: log.fixMd || null,
  tags: log.tags,
  itemId: log.itemId,
});

/** Mục đã bị xóa ở nơi khác thì bỏ liên kết. Vừa chọn mục khác thì giữ mục mới. */
const withoutItem = (sentItemId: string | null) => (log: ErrorLogContent) =>
  log.itemId === sentItemId ? { ...log, itemId: null, itemTitle: null } : log;

export async function saveErrorLog(
  id: string,
  content: ErrorLogContent,
  version: number,
  locale: Locale,
): Promise<SaveOutcome<ErrorLogContent>> {
  const result = await callApi<{ itemId: string | null; version: number }>("PUT", `error-logs/${id}`, locale, {
    ...toBody(content),
    version,
  });
  if (result.ok) {
    const saved = { kind: "saved", version: result.data.version } as const;
    return result.data.itemId === content.itemId ? saved : { ...saved, correct: withoutItem(content.itemId) };
  }
  // Nhật ký lỗi không cho ghi đè (BR-42), nên API không gửi kèm bản đang có.
  if (result.problem.status === 409) return { kind: "conflict", server: null };
  return failedOutcome(result);
}

export async function createErrorLog(
  content: ErrorLogContent,
  locale: Locale,
): Promise<{ id: string | null; outcome: SaveOutcome<ErrorLogContent> }> {
  const post = (body: object) => callApi<{ id: string; version: number }>("POST", "error-logs", locale, body);
  let result: ApiResult<{ id: string; version: number }> = await post(toBody(content));
  const itemGone = !result.ok && content.itemId !== null && "itemId" in result.problem.errors;
  // Khác PUT, POST từ chối mục không còn. Chữ người dùng quan trọng hơn liên kết nên lưu lại không kèm mục.
  if (itemGone) result = await post({ ...toBody(content), itemId: null });
  if (!result.ok) return { id: null, outcome: failedOutcome(result) };
  const { id, version } = result.data;
  return { id, outcome: { kind: "saved", version, ...(itemGone && { correct: withoutItem(content.itemId) }) } };
}
