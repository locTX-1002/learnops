import { createErrorLog, hasSymptom, readErrorLogDraft, saveErrorLog } from "@/features/error-logs/error-log-data";
import { isNoteContent, noteIdOfDraft, sendNote } from "@/features/notes/note-data";
import type { Locale } from "@/i18n";
import type { SaveOutcome } from "./autosave";
import type { Draft } from "./draft-store";

/** Gửi một nháp theo đúng loại của nó. Loại lạ, dữ liệu hỏng hoặc chưa đủ để lưu thì bỏ qua. */
export async function sendDraft(draft: Draft, locale: Locale): Promise<SaveOutcome<unknown> | null> {
  const noteId = noteIdOfDraft(draft.key);
  if (noteId && isNoteContent(draft.content)) {
    return (await sendNote(noteId, draft.content, draft.version, false, locale)) as SaveOutcome<unknown>;
  }
  const log = readErrorLogDraft(draft);
  if (!log || !hasSymptom(log.content)) return null;
  const outcome =
    log.id === null
      ? (await createErrorLog(log.content, locale)).outcome
      : await saveErrorLog(log.id, log.content, draft.version, locale);
  return outcome as SaveOutcome<unknown>;
}
