export type SlipKind = "note" | "error";

export interface LessonRecord {
  id: string;
  kind: SlipKind;
  title: string;
  preview: string;
  quote: string;
  blockId: string | null;
}

export interface LessonSlipDraft {
  kind: SlipKind;
  noteText: string;
  symptom: string;
  fix: string;
  quote: string;
  blockId: string | null;
}

export const EMPTY_SLIP_DRAFT: LessonSlipDraft = {
  kind: "note",
  noteText: "",
  symptom: "",
  fix: "",
  quote: "",
  blockId: null,
};

const LESSON_SLIP_PREFIX = "lesson-slip:";

/** Khóa nháp riêng cho phiếu trong bài; dùng chung draft-store.ts nên đăng xuất tự cảnh báo và xóa nháp. */
export const lessonSlipDraftKey = (itemId: string) => `${LESSON_SLIP_PREFIX}${itemId}`;

export function isLessonSlipDraft(value: unknown): value is LessonSlipDraft {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Partial<LessonSlipDraft>;
  return (
    (d.kind === "note" || d.kind === "error") &&
    typeof d.noteText === "string" &&
    typeof d.symptom === "string" &&
    typeof d.fix === "string" &&
    typeof d.quote === "string" &&
    (d.blockId === null || typeof d.blockId === "string")
  );
}

export function hasSlipDraftContent(draft: LessonSlipDraft): boolean {
  return (
    draft.noteText.trim() !== "" ||
    draft.symptom.trim() !== "" ||
    draft.fix.trim() !== "" ||
    draft.quote.trim() !== ""
  );
}

export function recordKey(kind: SlipKind, id: string): string {
  return `${kind}:${id}`;
}
