"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { NoteQuizPanel } from "@/features/ai/note-quiz-panel";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Autosave, type Versioned } from "@/features/drafts/autosave";
import { useDrafts } from "@/features/drafts/drafts-provider";
import type { Opened } from "@/features/drafts/open-saved";
import { SaveBlocked, SaveStatus } from "@/features/drafts/save-status";
import { useAutosave } from "@/features/drafts/use-autosave";
import { AttachedItem } from "@/features/items/attached-item";
import { EditorToolbar, handleMarkdownShortcut } from "@/features/markdown/editor-toolbar";
import { LivePreview } from "@/features/markdown/live-preview";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { MAX_NOTE_TITLE, noteDraftKey, noteName, sameNote, sendNote, type NoteContent } from "./note-data";
import { useWritingMark, wasWriting } from "./writing-note";

export function NoteEditor({ id, opened }: { id: string; opened: Opened<NoteContent> }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { offerUndo } = useUndo();
  const drafts = useDrafts();
  const draftKey = noteDraftKey(id);

  const [autosave] = useState(
    () =>
      new Autosave<NoteContent>({
        ...opened,
        same: sameNote,
        send: (content, version, overwrite) => sendNote(id, content, version, overwrite, drafts.locale),
        keepDraft: (content, version) => void drafts.put(draftKey, content, version),
        dropDraft: () => void drafts.remove(draftKey),
      }),
  );
  const { content, status, server, problem } = useAutosave(autosave, draftKey);
  // Màn hẹp chỉ hiện một bên: ghi chú đã lưu thì mở ra để đọc lại, đang soạn dở thì về đúng chỗ soạn.
  const [view, setView] = useState<"write" | "preview">(() => {
    const isSaved = opened.saved === opened.content && !wasWriting(id);
    return isSaved && opened.content.contentMd.trim() ? "preview" : "write";
  });
  useWritingMark(id, content !== opened.content);
  const [zen, setZen] = useState(false);
  const [deleteProblem, setDeleteProblem] = useState<Problem | null>(null);
  const [startEmpty] = useState(noteName(opened.content) === "");
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const deletingRef = useRef(false);
  const name = noteName(content) || t("notes.blank");
  const inConflict = status === "conflict" || server !== null;
  const wordCount = content.contentMd.trim() ? content.contentMd.trim().split(/\s+/).length : 0;
  const byteSize = new TextEncoder().encode(content.contentMd).length;

  async function trash() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      // Lưu nốt trước khi xóa, để Hoàn tác trả lại đúng những chữ vừa gõ.
      const allSaved = await autosave.flush();
      const result = await callApi<TrashedBatch>("DELETE", `notes/${id}`, locale);
      if (!result.ok) {
        deletingRef.current = false;
        return setDeleteProblem(result.problem);
      }
      autosave.stop();
      if (allSaved) void drafts.remove(draftKey);
      offerUndo(name, result.data);
      router.push("/notes");
    } catch (error) {
      deletingRef.current = false;
      throw error;
    }
  }

  async function discardGone() {
    autosave.stop();
    await drafts.remove(draftKey);
    router.push("/notes");
  }

  return (
    <>
      <title>{t("note.pageTitle", { name })}</title>
      <h1 className="visually-hidden">{t("note.heading")}</h1>
      <div className="note-bar">
        <input
          type="text"
          className="note-title"
          aria-label={t("note.title")}
          placeholder={t("note.title")}
          autoComplete="off"
          maxLength={MAX_NOTE_TITLE}
          value={content.title}
          onChange={(event) => autosave.edit({ title: event.target.value })}
        />
        <SaveStatus status={status} />
        {!inConflict && (
          <button
            type="button"
            className="quiet note-zen-toggle"
            aria-pressed={zen}
            onClick={() => setZen((value) => !value)}
          >
            {t("note.focus")}
          </button>
        )}
        <ActionsMenu id="menu-note" label={t("roadmap.actionsFor", { name })}>
          <button type="button" onClick={() => void trash()}>
            {t("roadmap.delete")}
          </button>
        </ActionsMenu>
      </div>
      <AttachedItem itemId={content.itemId} itemTitle={content.itemTitle} onChange={(change) => autosave.edit(change)} />
      {deleteProblem && <ProblemMessage problem={deleteProblem} />}
      <SaveBlocked
        status={status}
        problem={problem}
        goneText={t("note.gone")}
        tooLargeText={t("note.tooLarge")}
        onDiscard={() => void discardGone()}
      />
      {inConflict && server && (
        <ConflictNotice
          problem={problem}
          busy={status === "saving"}
          onKeepMine={() => void autosave.keepMine()}
          onUseServer={() => autosave.useServer()}
        />
      )}
      {!inConflict && (
        <div className="note-views" role="group" aria-label={t("note.view")}>
          {(["write", "preview"] as const).map((choice) => (
            <button key={choice} type="button" aria-pressed={view === choice} onClick={() => setView(choice)}>
              {t(`note.${choice}`)}
            </button>
          ))}
        </div>
      )}
      <div className="note-panes" data-view={inConflict ? "both" : view} data-zen={!inConflict && zen ? "true" : undefined}>
        <div className="note-write">
          {inConflict && <h2>{t("note.mine")}</h2>}
          {!inConflict && (
            <EditorToolbar
              textareaRef={contentRef}
              value={content.contentMd}
              onChange={(contentMd) => autosave.edit({ contentMd })}
            />
          )}
          <textarea
            ref={contentRef}
            aria-label={t("note.content")}
            autoFocus={startEmpty}
            value={content.contentMd}
            onKeyDown={(event) =>
              handleMarkdownShortcut(event, content.contentMd, locale, (contentMd) => autosave.edit({ contentMd }))
            }
            onChange={(event) => autosave.edit({ contentMd: event.target.value })}
          />
        </div>
        {inConflict && server ? <ServerVersion server={server} /> : (
          <section className="note-preview" aria-label={t("note.preview")}>
            <LivePreview source={content.contentMd} empty={t("note.previewEmpty")} />
          </section>
        )}
      </div>
      <NoteQuizPanel noteId={id} />
      <p className="note-meta">
        <span>{t("note.words", { count: wordCount })}</span>
        <span>{(byteSize / 1024).toFixed(1)} / 200 KB</span>
      </p>
    </>
  );
}

function ConflictNotice({
  problem,
  busy,
  onKeepMine,
  onUseServer,
}: {
  problem: Problem | null;
  busy: boolean;
  onKeepMine: () => void;
  onUseServer: () => void;
}) {
  const { t, locale } = usePreferences();
  return (
    <div className="note-conflict" role="alert">
      <p>{t("note.conflict")}</p>
      {problem && (
        <p className="field-error">
          {problem.code === "payload_too_large"
            ? t("note.tooLarge")
            : t(problemKey(problem), problemParams(problem, locale, t("error.later")))}
        </p>
      )}
      <div>
        <button type="button" className="button" aria-disabled={busy} onClick={onKeepMine}>
          {t("note.keepMine")}
        </button>
        <button type="button" className="text-link" disabled={busy} onClick={onUseServer}>
          {t("note.useServer")}
        </button>
      </div>
    </div>
  );
}

/** Hiện markdown gốc, không phải bản đã trình bày, để chép được đúng phần cần sang bản của mình. */
function ServerVersion({ server: { content } }: { server: Versioned<NoteContent> }) {
  const { t } = usePreferences();
  return (
    <section className="note-server" aria-labelledby="server-title">
      <h2 id="server-title">{t("note.server")}</h2>
      {content.title && <p>{content.title}</p>}
      <textarea readOnly aria-label={t("note.serverContent")} value={content.contentMd} />
      {content.itemTitle && (
        <p className="note">
          {t("note.attachedTo")} {content.itemTitle}
        </p>
      )}
    </section>
  );
}
