import { isNoteContent, noteIdOfDraft, sendNote } from "@/features/notes/note-data";
import type { Locale } from "@/i18n";
import type { SaveOutcome } from "./autosave";
import type { Draft } from "./draft-store";

/** Gửi một nháp theo đúng loại của nó. Loại lạ hoặc dữ liệu hỏng thì bỏ qua. */
export async function sendDraft(draft: Draft, locale: Locale): Promise<SaveOutcome<unknown> | null> {
  const noteId = noteIdOfDraft(draft.key);
  if (!noteId || !isNoteContent(draft.content)) return null;
  const outcome = await sendNote(noteId, draft.content, draft.version, false, locale);
  return outcome as SaveOutcome<unknown>;
}
