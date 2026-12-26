"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { Autosave, type SaveStatus, type Versioned } from "@/features/drafts/autosave";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { useLeaveWarning } from "@/features/drafts/use-leave-warning";
import { ItemPicker } from "@/features/items/item-picker";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import type { MessageKey } from "@/i18n";
import { MAX_NOTE_TITLE, noteDraftKey, noteName, sameNote, sendNote, type NoteContent, type OpenedNote } from "./note-data";

const STATUS_TEXT: Record<SaveStatus, MessageKey> = {
  saved: "note.saved",
  unsaved: "note.unsaved",
  saving: "note.saving",
  retrying: "note.retrying",
  conflict: "note.notSaved",
  rejected: "note.notSaved",
  gone: "note.notSaved",
};

export function NoteEditor({ id, opened }: { id: string; opened: OpenedNote }) {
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
  const { content, status, server, problem } = useSyncExternalStore(autosave.subscribe, autosave.getState, autosave.getState);
  const [picking, setPicking] = useState(false);
  const [view, setView] = useState<"write" | "preview">("write");
  const [deleteProblem, setDeleteProblem] = useState<Problem | null>(null);
  const [startEmpty] = useState(noteName(opened.content) === "");
  const name = noteName(content) || t("notes.blank");
  const inConflict = status === "conflict" || server !== null;

  useLeaveWarning(() => autosave.hasUnsaved);
  useEffect(() => {
    autosave.start();
    const wake = () => autosave.wake();
    window.addEventListener("online", wake);
    const leave = drafts.register(draftKey, autosave);
    return () => {
      window.removeEventListener("online", wake);
      leave();
    };
  }, [autosave, drafts, draftKey]);

  async function trash() {
    // Lưu nốt trước khi xóa, để Hoàn tác trả lại đúng những chữ vừa gõ.
    const allSaved = await autosave.flush();
    const result = await callApi<TrashedBatch>("DELETE", `notes/${id}`, locale);
    if (!result.ok) return setDeleteProblem(result.problem);
    autosave.stop();
    if (allSaved) void drafts.remove(draftKey);
    offerUndo(name, result.data);
    router.push("/notes");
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
        <p role="status" className="note" data-tone={["saved", "saving", "unsaved"].includes(status) ? undefined : "bad"}>
          {t(STATUS_TEXT[status])}
        </p>
        <ActionsMenu id="menu-note" label={t("roadmap.actionsFor", { name })}>
          <button type="button" onClick={() => setPicking(true)}>
            {t(content.itemId ? "note.changeItem" : "note.attach")}
          </button>
          {content.itemId && (
            <button type="button" onClick={() => autosave.edit({ itemId: null, itemTitle: null })}>
              {t("note.detach")}
            </button>
          )}
          <button type="button" onClick={() => void trash()}>
            {t("roadmap.delete")}
          </button>
        </ActionsMenu>
      </div>
      <p className="note-item">
        {content.itemId ? (
          <>
            {t("note.attachedTo")} <Link href={`/items/${content.itemId}`}>{content.itemTitle ?? t("note.thisItem")}</Link>
          </>
        ) : (
          <button type="button" className="text-link" onClick={() => setPicking(true)}>
            {t("note.attach")}
          </button>
        )}
      </p>
      {picking && (
        <ItemPicker
          title={t("note.attach")}
          submitLabel={t("note.attachSubmit")}
          onPick={(item) => {
            setPicking(false);
            autosave.edit({ itemId: item.id, itemTitle: item.title });
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {deleteProblem && <ProblemMessage problem={deleteProblem} />}
      {status === "gone" && (
        <div role="alert" className="form-message">
          <p>{t("note.gone")}</p>
          <button type="button" className="text-link" onClick={() => void discardGone()}>
            {t("note.discard")}
          </button>
        </div>
      )}
      {status === "rejected" && problem && (
        <div role="alert" className="form-message">
          <p>{t(problem.code === "payload_too_large" ? "note.tooLarge" : "note.refused")}</p>
        </div>
      )}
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
      <div className="note-panes" data-view={inConflict ? "both" : view}>
        <div className="note-write">
          {inConflict && <h2>{t("note.mine")}</h2>}
          <textarea
            aria-label={t("note.content")}
            autoFocus={startEmpty}
            value={content.contentMd}
            onChange={(event) => autosave.edit({ contentMd: event.target.value })}
          />
        </div>
        {inConflict && server ? <ServerVersion server={server} /> : <Preview source={content.contentMd} />}
      </div>
    </>
  );
}

const PREVIEW_AFTER_MS = 200;
/** Đo trên máy thật: ghi chú 150 KB nhiều tiêu đề mất khoảng 5 giây để vẽ, gõ chữ nào cũng khựng. */
const MAX_LIVE_PREVIEW = 30_000;

/** Vẽ khi ngừng gõ một nhịp. Ghi chú dài thì chỉ vẽ khi người dùng bấm, để ô soạn không bị đơ. */
const Preview = memo(function Preview({ source }: { source: string }) {
  const { t } = usePreferences();
  const long = source.length > MAX_LIVE_PREVIEW;
  const [shown, setShown] = useState(long ? "" : source);
  useEffect(() => {
    if (long) return;
    const timer = setTimeout(() => setShown(source), PREVIEW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [source, long]);
  return (
    <section className="note-preview" aria-label={t("note.preview")}>
      {long && shown !== source && (
        <p className="note">
          {t("note.previewLong")}{" "}
          <button type="button" className="text-link" onClick={() => setShown(source)}>
            {t("note.previewRefresh")}
          </button>
        </p>
      )}
      {shown.trim() ? <Rendered source={shown} /> : !long && <p className="note">{t("note.previewEmpty")}</p>}
    </section>
  );
});
const Rendered = memo(Markdown);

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
