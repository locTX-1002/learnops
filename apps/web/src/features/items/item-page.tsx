"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopilotDrawer } from "@/features/ai/copilot-drawer";
import { callApi } from "@/features/api/api-client";
import { useEditable } from "@/features/api/use-editable";
import { toResourceUrl } from "@/features/markdown/links";
import { Markdown } from "@/features/markdown/markdown";
import { NEW_PATH } from "@/features/error-logs/error-log-data";
import { LockedNotice } from "@/features/homeworks/week-homework";
import { useCreateNote } from "@/features/notes/use-create-note";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { InlineEdit } from "@/features/roadmaps/inline-edit";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { MAX_TITLE_LENGTH } from "@/features/roadmaps/roadmap-data";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { LessonScene } from "@/features/journey/lesson-scene";
import { DescriptionEditor } from "./description-editor";
import type { ItemDetail } from "./item-detail";
import { splitGoal } from "./lesson-guide";
import { useLessonPlace, type LessonPlace } from "./use-lesson-place";

const STATUSES = [
  ["todo", "item.todo"],
  ["in_progress", "item.inProgress"],
  ["done", "item.done"],
] as const;

function finishLabel(isDone: boolean, locked: boolean, { next, homeworkId }: LessonPlace) {
  if (homeworkId && !locked) return isDone ? "homework.doNow" : "item.finishHomework";
  if (!next) return "item.finishLast";
  return isDone || locked ? "item.next" : "item.finishNext";
}

export function ItemPage({ id }: { id: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { offerUndo } = useUndo();
  const { create, busy: creating, problem: createProblem } = useCreateNote();
  const { data: item, problem, reload, change } = useEditable<ItemDetail>(`items/${id}`);
  const place = useLessonPlace(id, item?.roadmapId);
  const [editing, setEditing] = useState<"title" | "link" | "description" | null>(null);

  if (!item) {
    return problem ? (
      <>
        <ProblemMessage problem={problem} onReload={problem.code === "not_found" ? undefined : reload} />
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </>
    ) : (
      <div className="roadmap-loading" role="status">
        <span className="visually-hidden">{t("item.loading")}</span>
      </div>
    );
  }

  const roadmapHref = `/roadmaps/${item.roadmapId}`;
  const stopEditing = () => setEditing(null);
  const update = async (fields: object) =>
    (await change((latest) => callApi<object>("PATCH", `items/${id}`, locale, { ...fields, version: latest.version }))) !==
    null;
  const updateAndClose = async (fields: object) => {
    const saved = await update(fields);
    if (saved) stopEditing();
    return saved;
  };

  async function trash(title: string) {
    const result = await callApi<TrashedBatch>("DELETE", `items/${id}`, locale);
    if (!result.ok) return void reload();
    offerUndo(title, result.data);
    router.push(roadmapHref);
  }

  const isDone = item.status === "done";
  /** Tuần chưa mở thì xem trước được, chưa tích xong được (BR-51). */
  const locked = !isDone && !!item.blockingHomeworkId;
  const link = item.resourceUrl && toResourceUrl(item.resourceUrl);
  const guide = splitGoal(item.descriptionMd ?? "");

  async function finish() {
    if (!isDone && !locked && !(await update({ status: "done" }))) return;
    if (place?.homeworkId && !locked) return router.push(`/homeworks/${place.homeworkId}`);
    router.push(place?.next ? `/items/${place.next.id}` : roadmapHref);
  }

  return (
    <LessonScene>
      <article className="item-page">
        <title>{`${item.title}, LearnOps`}</title>
        <p className="lesson-place">
          <Link href={roadmapHref}>{t("item.back")}</Link>
          {place && <span>{t("item.place", { week: place.week, index: place.index, count: place.count })}</span>}
        </p>
        <div className="roadmap-title">
          <h1>{item.title}</h1>
          <ActionsMenu id="menu-item" label={t("roadmap.actionsFor", { name: item.title })}>
            <button type="button" onClick={() => setEditing("title")}>
              {t("roadmap.rename")}
            </button>
            <button type="button" onClick={() => void trash(item.title)}>
              {t("roadmap.delete")}
            </button>
          </ActionsMenu>
        </div>
        {editing === "title" && (
          <InlineEdit
            label={t("roadmap.itemName")}
            initial={item.title}
            maxLength={MAX_TITLE_LENGTH}
            wrong={t("roadmap.titleWrong")}
            onSave={(title) => updateAndClose({ title })}
            onCancel={stopEditing}
          />
        )}
        {problem && (
          <div className="problem-bar">
            <ProblemMessage problem={problem} onReload={reload} />
          </div>
        )}
        <fieldset className="status-choice">
          <legend className="visually-hidden">{t("item.status")}</legend>
          {STATUSES.map(([status, label]) => (
            <label key={status}>
              <input
                type="radio"
                name="status"
                checked={item.status === status}
                disabled={locked && status === "done"}
                aria-describedby={locked && status === "done" ? "week-locked" : undefined}
                onChange={() => void update({ status })}
              />
              {t(label)}
            </label>
          ))}
        </fieldset>
        {locked && <LockedNotice id="week-locked" homeworkId={item.blockingHomeworkId!} />}
        <CopilotDrawer mode="explain" contextText={`${item.title}\n\n${item.descriptionMd ?? ""}`} />
        <section aria-labelledby="link-title">
          <div className="section-head">
            <h2 id="link-title">{t("item.link")}</h2>
            {editing !== "link" && (
              <button type="button" className="text-link" onClick={() => setEditing("link")}>
                {t(item.resourceUrl ? "item.editLink" : "item.addLink")}
              </button>
            )}
          </div>
          {editing === "link" ? (
            <InlineEdit
              label={t("item.linkField")}
              initial={item.resourceUrl ?? ""}
              maxLength={2000}
              allowEmpty
              wrong={t("item.linkWrong")}
              isValid={(text) => text === "" || toResourceUrl(text) !== null}
              onSave={(text) => updateAndClose({ resourceUrl: text === "" ? null : toResourceUrl(text) })}
              onCancel={stopEditing}
            />
          ) : (
            (link && (
              <a className="main-resource" href={link} target="_blank" rel="noopener noreferrer">
                <strong>{new URL(link).hostname.replace(/^www\./, "")}</strong> <span>{link}</span>
              </a>
            )) || (item.resourceUrl && <p>{item.resourceUrl}</p>)
          )}
        </section>
        <section aria-labelledby="description-title">
          <div className="section-head">
            <h2 id="description-title">{t("item.description")}</h2>
            {editing !== "description" && (
              <button type="button" className="text-link" onClick={() => setEditing("description")}>
                {t(item.descriptionMd ? "item.editDescription" : "item.addDescription")}
              </button>
            )}
          </div>
          {editing === "description" ? (
            <DescriptionEditor
              saved={item.descriptionMd ?? ""}
              onSave={(text) => update({ descriptionMd: text === "" ? null : text })}
              onClose={stopEditing}
            />
          ) : (
            item.descriptionMd && (
              <>
                {guide.before && <Markdown source={guide.before} />}
                {guide.goal && (
                  <div className="lesson-goal">
                    <h3>{t("item.goal")}</h3>
                    <Markdown source={guide.goal} />
                  </div>
                )}
                {guide.after && <Markdown source={guide.after} />}
              </>
            )
          )}
        </section>
        <section aria-labelledby="notes-title">
          <div className="section-head">
            <h2 id="notes-title">{t("item.notes")}</h2>
            <button type="button" className="text-link" aria-disabled={creating} onClick={() => create(id)}>
              {t("notes.add")}
            </button>
          </div>
          {createProblem && <ProblemMessage problem={createProblem} />}
          {item.notes.length === 0 ? (
            <p className="note">{t("item.noNotes")}</p>
          ) : (
            <ul className="linked">
              {item.notes.map((note) => (
                <li key={note.id}>
                  <Link href={`/notes/${note.id}`}>{note.displayTitle || t("notes.blank")}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="errors-title">
          <div className="section-head">
            <h2 id="errors-title">{t("item.errors")}</h2>
            <Link href={`${NEW_PATH}?itemId=${id}`}>{t("errorLogs.add")}</Link>
          </div>
          {item.errorLogs.length === 0 ? (
            <p className="note">{t("item.noErrors")}</p>
          ) : (
            <ul className="linked">
              {item.errorLogs.map((log) => (
                <li key={log.id}>
                  <Link href={`/error-logs/${log.id}`}>{log.symptom}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        {place && (place.next || !locked) && (
          <p className="lesson-next">
            <button type="button" className="button" onClick={() => void finish()}>
              {t(finishLabel(isDone, locked, place))}
            </button>
            {place.next && !(place.homeworkId && !locked) && <span>{place.next.title}</span>}
          </p>
        )}
      </article>
    </LessonScene>
  );
}
