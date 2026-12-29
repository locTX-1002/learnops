"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CopilotDrawer } from "@/features/ai/copilot-drawer";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { Autosave } from "@/features/drafts/autosave";
import { useDrafts } from "@/features/drafts/drafts-provider";
import type { Opened } from "@/features/drafts/open-saved";
import { SaveBlocked, SaveStatus } from "@/features/drafts/save-status";
import { useAutosave } from "@/features/drafts/use-autosave";
import { useLeaveWarning } from "@/features/drafts/use-leave-warning";
import { AttachedItem } from "@/features/items/attached-item";
import { EditorToolbar, handleMarkdownShortcut } from "@/features/markdown/editor-toolbar";
import { LivePreview } from "@/features/markdown/live-preview";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import {
  createErrorLog,
  errorLogDraftKey,
  hasSymptom,
  NEW_PATH,
  sameErrorLog,
  saveErrorLog,
  toVersioned,
  type ErrorLogContent,
  type ErrorLogDetail,
} from "./error-log-data";
import { PasteErrorButton } from "./paste-error-button";
import { TagInput } from "./tag-input";

/** openedId là null khi đang viết bản mới. */
export function ErrorLogEditor({
  openedId,
  draftKey,
  opened,
}: {
  openedId: string | null;
  draftKey: string;
  opened: Opened<ErrorLogContent>;
}) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { offerUndo } = useUndo();
  const drafts = useDrafts();
  const [id, setId] = useState(openedId);
  const [autosave] = useState(() => {
    let savedId = openedId;
    const currentKey = () => (savedId === null ? draftKey : errorLogDraftKey(savedId));
    return new Autosave<ErrorLogContent>({
      ...opened,
      same: sameErrorLog,
      ready: hasSymptom,
      send: async (content, version) => {
        if (savedId !== null) return saveErrorLog(savedId, content, version, drafts.locale);
        const created = await createErrorLog(content, drafts.locale);
        if (created.id !== null) {
          savedId = created.id;
          void drafts.remove(draftKey);
          setId(created.id);
          // Đổi địa chỉ tại chỗ để tải lại mở đúng bản vừa tạo mà không mất con trỏ. Đã sang trang khác thì thôi.
          if (location.pathname === NEW_PATH) history.replaceState(null, "", `/error-logs/${created.id}`);
        }
        return created.outcome;
      },
      keepDraft: (content, version) => void drafts.put(currentKey(), content, version),
      dropDraft: () => void drafts.remove(currentKey()),
    });
  });
  const createdKey = openedId === null && id !== null ? errorLogDraftKey(id) : null;
  const { content, status, problem } = useAutosave(autosave, draftKey, createdKey);
  const [view, setView] = useState<"write" | "preview">("write");
  const [actionProblem, setActionProblem] = useState<Problem | null>(null);
  /** Phần đang nhập lúc xung đột, giữ lại trên màn hình để chép sau khi tải bản máy chủ (BR-42). */
  const [mine, setMine] = useState<ErrorLogContent | null>(null);
  const [startEmpty] = useState(!hasSymptom(opened.content));
  const symptomRef = useRef<HTMLTextAreaElement>(null);
  const rootCauseRef = useRef<HTMLTextAreaElement>(null);
  const fixRef = useRef<HTMLTextAreaElement>(null);
  const deletingRef = useRef(false);
  useLeaveWarning(() => mine !== null);

  const name = content.symptom.trim().split("\n")[0]!.slice(0, 80) || t("errorLog.new");
  const waiting = !hasSymptom(content);

  async function trash() {
    if (deletingRef.current || id === null) return;
    deletingRef.current = true;
    try {
      const allSaved = await autosave.flush();
      const result = await callApi<TrashedBatch>("DELETE", `error-logs/${id}`, locale);
      if (!result.ok) {
        deletingRef.current = false;
        return setActionProblem(result.problem);
      }
      autosave.stop();
      if (allSaved) void drafts.remove(errorLogDraftKey(id));
      offerUndo(name, result.data);
      router.push("/error-logs");
    } catch (error) {
      deletingRef.current = false;
      throw error;
    }
  }

  async function discardGone() {
    autosave.stop();
    await drafts.remove(errorLogDraftKey(id!));
    router.push("/error-logs");
  }

  async function loadServerVersion() {
    const result = await callApi<ErrorLogDetail>("GET", `error-logs/${id}`, locale);
    setActionProblem(result.ok ? null : result.problem);
    if (!result.ok) return;
    setMine(autosave.getState().content);
    autosave.useServer(toVersioned(result.data));
  }

  return (
    <>
      <title>{t("note.pageTitle", { name })}</title>
      <div className="note-bar">
        <h1>{t(id === null ? "errorLog.new" : "errorLog.heading")}</h1>
        <SaveStatus
          status={status}
          text={waiting ? (status === "saved" ? "" : t("errorLog.needSymptom")) : undefined}
        />
        {id !== null && (
          <ActionsMenu id="menu-error-log" label={t("roadmap.actionsFor", { name })}>
            <button type="button" onClick={() => void trash()}>
              {t("roadmap.delete")}
            </button>
          </ActionsMenu>
        )}
      </div>
      <AttachedItem itemId={content.itemId} itemTitle={content.itemTitle} onChange={(change) => autosave.edit(change)} />
      <CopilotDrawer
        mode="debug"
        contextText={`${content.symptom}\n\n${content.rootCauseMd}\n\n${content.fixMd}`}
      />
      {actionProblem && <ProblemMessage problem={actionProblem} />}
      <SaveBlocked
        status={status}
        problem={problem}
        goneText={t("errorLog.gone")}
        tooLargeText={t("errorLog.tooLarge")}
        onDiscard={() => void discardGone()}
      />
      {status === "conflict" && (
        <div className="note-conflict" role="alert">
          <p>{t("errorLog.conflict")}</p>
          <div>
            <button type="button" className="button" onClick={() => void loadServerVersion()}>
              {t("dashboard.retry")}
            </button>
          </div>
        </div>
      )}
      {mine && <TypedBefore content={mine} onDone={() => setMine(null)} />}
      <div className="note-views" role="group" aria-label={t("note.view")}>
        {(["write", "preview"] as const).map((choice) => (
          <button key={choice} type="button" aria-pressed={view === choice} onClick={() => setView(choice)}>
            {t(`note.${choice}`)}
          </button>
        ))}
      </div>
      <div className="note-panes" data-view={view}>
        <div className="note-write error-fields">
          <PasteErrorButton
            empty={waiting}
            onPaste={(symptom) => {
              // Đọc phần vừa chép mất một nhịp; trong lúc đó người dùng có thể đã tự gõ.
              if (hasSymptom(autosave.getState().content)) return;
              autosave.edit({ symptom });
              symptomRef.current?.focus();
            }}
          />
          <label>
            {t("errorLog.symptom")}
            <textarea
              ref={symptomRef}
              className="symptom"
              rows={2}
              autoFocus={startEmpty}
              value={content.symptom}
              onChange={(event) => autosave.edit({ symptom: event.target.value })}
            />
          </label>
          <div>
            <label htmlFor="error-root-cause">{t("errorLog.rootCause")}</label>
            <EditorToolbar
              compact
              textareaRef={rootCauseRef}
              value={content.rootCauseMd}
              onChange={(rootCauseMd) => autosave.edit({ rootCauseMd })}
            />
            <textarea
              id="error-root-cause"
              ref={rootCauseRef}
              rows={7}
              value={content.rootCauseMd}
              onKeyDown={(event) =>
                handleMarkdownShortcut(event, content.rootCauseMd, locale, (rootCauseMd) =>
                  autosave.edit({ rootCauseMd }),
                )
              }
              onChange={(event) => autosave.edit({ rootCauseMd: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="error-fix">{t("errorLog.fix")}</label>
            <EditorToolbar
              compact
              textareaRef={fixRef}
              value={content.fixMd}
              onChange={(fixMd) => autosave.edit({ fixMd })}
            />
            <textarea
              id="error-fix"
              ref={fixRef}
              rows={7}
              value={content.fixMd}
              onKeyDown={(event) =>
                handleMarkdownShortcut(event, content.fixMd, locale, (fixMd) => autosave.edit({ fixMd }))
              }
              onChange={(event) => autosave.edit({ fixMd: event.target.value })}
            />
          </div>
          <TagInput symptom={content.symptom} tags={content.tags} onChange={(tags) => autosave.edit({ tags })} />
        </div>
        <section className="note-preview error-preview" aria-label={t("note.preview")}>
          <p className="error-symptom">{content.symptom.trim() || t("errorLog.symptomEmpty")}</p>
          <h2>{t("errorLog.rootCauseTitle")}</h2>
          <LivePreview source={content.rootCauseMd} empty={t("errorLog.blank")} />
          <h2>{t("errorLog.fixTitle")}</h2>
          <LivePreview source={content.fixMd} empty={t("errorLog.blank")} />
        </section>
      </div>
    </>
  );
}

function TypedBefore({ content, onDone }: { content: ErrorLogContent; onDone: () => void }) {
  const { t } = usePreferences();
  const text = [content.symptom, content.rootCauseMd, content.fixMd, content.tags.join(", ")]
    .filter((part) => part.trim())
    .join("\n\n");
  return (
    <section className="note-conflict typed-before" aria-labelledby="typed-title">
      <h2 id="typed-title">{t("errorLog.typedBefore")}</h2>
      <textarea readOnly rows={8} aria-labelledby="typed-title" value={text} />
      <button type="button" className="text-link" onClick={onDone}>
        {t("errorLog.typedDone")}
      </button>
    </section>
  );
}
