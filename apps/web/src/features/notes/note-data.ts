import { callApi } from "@/features/api/api-client";
import type { ApiResult } from "@/features/api/api-client";
import { failedOutcome, type SaveOutcome, type Versioned } from "@/features/drafts/autosave";
import type { Draft } from "@/features/drafts/draft-store";
import type { Locale } from "@/i18n";

export const MAX_NOTE_TITLE = 200;

export interface NoteSummary {
  id: string;
  displayTitle: string;
  hasTitle: boolean;
  excerpt: string;
  itemTitle: string | null;
  updatedAt: string;
}

export interface NoteDetail {
  id: string;
  title: string | null;
  contentMd: string;
  itemId: string | null;
  itemTitle: string | null;
  version: number;
  updatedAt: string;
}

/** Phần người dùng sửa được. itemTitle chỉ để hiện, không gửi lên. */
export interface NoteContent {
  title: string;
  contentMd: string;
  itemId: string | null;
  itemTitle: string | null;
}

const DRAFT_PREFIX = "note:";
export const noteDraftKey = (id: string) => DRAFT_PREFIX + id;
export const noteIdOfDraft = (key: string) => (key.startsWith(DRAFT_PREFIX) ? key.slice(DRAFT_PREFIX.length) : null);

export function isNoteContent(value: unknown): value is NoteContent {
  const note = value as Partial<NoteContent> | null;
  return typeof note === "object" && typeof note?.title === "string" && typeof note.contentMd === "string";
}

export const sameNote = (a: NoteContent, b: NoteContent) =>
  a.title.trim() === b.title.trim() && a.contentMd === b.contentMd && a.itemId === b.itemId;

type ServerNote = Pick<NoteDetail, "title" | "contentMd" | "itemId" | "itemTitle" | "version">;

export const toVersioned = (note: ServerNote): Versioned<NoteContent> => ({
  content: { title: note.title ?? "", contentMd: note.contentMd, itemId: note.itemId, itemTitle: note.itemTitle },
  version: note.version,
});

export async function sendNote(
  id: string,
  content: NoteContent,
  version: number,
  overwrite: boolean,
  locale: Locale,
): Promise<SaveOutcome<NoteContent>> {
  const result = await callApi<{ itemId: string | null; version: number }>("PUT", `notes/${id}`, locale, {
    title: content.title.trim() || null,
    contentMd: content.contentMd,
    itemId: content.itemId,
    version,
    overwrite,
  });
  if (result.ok) {
    const { itemId, version: savedVersion } = result.data;
    if (itemId === content.itemId) return { kind: "saved", version: savedVersion };
    // Mục vừa bị xóa ở nơi khác thì API lưu chữ và bỏ liên kết (TC-175). Vừa chọn mục khác thì giữ mục mới.
    const correct = (note: NoteContent) => (note.itemId === content.itemId ? { ...note, itemId, itemTitle: null } : note);
    return { kind: "saved", version: savedVersion, correct };
  }
  const server = (result.body as { server?: ServerNote } | null | undefined)?.server;
  if (result.problem.status === 409 && server) return { kind: "conflict", server: toVersioned(server) };
  return failedOutcome(result);
}

export interface OpenedNote {
  content: NoteContent;
  version: number;
  saved: NoteContent | null;
  status?: "conflict" | "gone";
  server?: Versioned<NoteContent>;
}

/** Ghép bản máy chủ với nháp còn trong trình duyệt. null nghĩa là không có gì để mở. */
export function openNote(result: ApiResult<NoteDetail>, draft: Draft | null): OpenedNote | null {
  const kept = draft && isNoteContent(draft.content) ? { content: draft.content, version: draft.version } : null;
  if (!result.ok) {
    if (!kept) return null;
    return { ...kept, saved: null, ...(result.problem.status === 404 && { status: "gone" as const }) };
  }
  const server = toVersioned(result.data);
  if (!kept || sameNote(kept.content, server.content)) return { ...server, saved: server.content };
  // Nháp dựa trên đúng bản đang có thì mở tiếp luôn, khác bản thì phải hỏi (TC-84, TC-27).
  if (kept.version === server.version) return { ...kept, saved: server.content };
  return { ...kept, saved: server.content, status: "conflict", server };
}

/** Tên để gọi ghi chú trong thông báo: tiêu đề, không có thì dòng đầu có chữ (BR-34). */
export function noteName({ title, contentMd }: Pick<NoteContent, "title" | "contentMd">): string {
  const firstLine = contentMd.split("\n").find((line) => /[\p{L}\p{N}]/u.test(line)) ?? "";
  return title.trim() || firstLine.replace(/^[\s#>*+`-]+/, "").trim().slice(0, 80);
}
