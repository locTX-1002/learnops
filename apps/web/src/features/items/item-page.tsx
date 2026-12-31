"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { CopilotDrawer } from "@/features/ai/copilot-drawer";
import { callApi } from "@/features/api/api-client";
import { useEditable } from "@/features/api/use-editable";
import { NEW_PATH } from "@/features/error-logs/error-log-data";
import { LockedNotice } from "@/features/homeworks/week-homework";
import { LessonLoading } from "@/features/journey/lesson-loading";
import { LessonScene } from "@/features/journey/lesson-scene";
import { toResourceUrl } from "@/features/markdown/links";
import { useCreateNote } from "@/features/notes/use-create-note";
import { LessonPlay } from "@/features/play/lesson-play";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CourseSwitcher } from "@/features/roadmaps/course-switcher";
import { InlineEdit } from "@/features/roadmaps/inline-edit";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { MAX_TITLE_LENGTH } from "@/features/roadmaps/roadmap-data";
import { FocusTimer } from "@/features/study/focus-timer";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { DescriptionEditor } from "./description-editor";
import type { ItemDetail } from "./item-detail";
import { ItemSyncBanner } from "./item-sync-banner";
import { LessonPracticeStudio, LessonQuickCheck, LessonVocabDeck } from "./lesson-practice-hub";
import { LessonStepper, type LessonStepState } from "./lesson-stepper";
import { LessonResource, LessonText } from "./lesson-text";
import { LessonToc } from "./lesson-toc";
import { detectLessonDomain, extractLessonChars, parseQuickCheck, parseVocabTables } from "./lesson-vocab";
import { ReadingProgress } from "./reading-progress";
import { useLessonPlace, type LessonPlace } from "./use-lesson-place";

/** API trả tối đa từng này ghi chú và lỗi, mới nhất trước. */
const LIST_LIMIT = 20;
const countOf = ({ length }: { length: number }) => (length >= LIST_LIMIT ? `${LIST_LIMIT}+` : length);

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
  const place = useLessonPlace(id, item?.roadmapId, item?.place);
  const [editing, setEditing] = useState<"title" | "link" | "description" | null>(null);
  const [lectureSeen, setLectureSeen] = useState(false);
  const [practiceDone, setPracticeDone] = useState(false);
  const [checkDone, setCheckDone] = useState(false);
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const [requestedTab, setRequestedTab] = useState<"write" | "type" | "speak" | null>(null);
  const autoStartedRef = useRef(false);

  const md = item?.descriptionMd ?? "";
  const title = item?.title ?? "";
  const domain = useMemo(() => detectLessonDomain(title, md), [title, md]);
  const vocabRows = useMemo(() => parseVocabTables(md, domain), [md, domain]);
  const lessonChars = useMemo(() => extractLessonChars(md, domain), [md, domain]);
  const quickChecks = useMemo(() => parseQuickCheck(md), [md]);
  const hasPracticeStudio = domain === "chinese" || domain === "japanese" || domain === "english";

  const update = useCallback(
    async (fields: object) =>
      (await change((latest) => callApi<object>("PATCH", `items/${id}`, locale, { ...fields, version: latest.version }))) !==
      null,
    [change, id, locale],
  );

  const ensureStarted = useCallback(() => {
    setLectureSeen(true);
    if (!item || item.status !== "todo" || autoStartedRef.current) return;
    autoStartedRef.current = true;
    void update({ status: "in_progress" });
  }, [item, update]);

  if (!item) {
    return problem ? (
      <>
        <ProblemMessage problem={problem} onReload={problem.code === "not_found" ? undefined : reload} />
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </>
    ) : (
      <LessonLoading>
        <span role="status" className="visually-hidden">
          {t("item.loading")}
        </span>
      </LessonLoading>
    );
  }

  const roadmapHref = `/roadmaps/${item.roadmapId}`;
  const stopEditing = () => setEditing(null);
  const updateAndClose = async (fields: object) => {
    const saved = await update(fields);
    if (saved) stopEditing();
    return saved;
  };

  async function trash(name: string) {
    const result = await callApi<TrashedBatch>("DELETE", `items/${id}`, locale);
    if (!result.ok) return void reload();
    offerUndo(name, result.data);
    router.push(roadmapHref);
  }

  const isDone = item.status === "done";
  /** Tuần chưa mở thì xem trước được, chưa tích xong được (BR-51). */
  const locked = !isDone && !!item.blockingHomeworkId;

  async function finish() {
    if (!isDone && !locked && !(await update({ status: "done" }))) return;
    if (place?.homeworkId && !locked) return router.push(`/homeworks/${place.homeworkId}`);
    router.push(place?.next ? `/items/${place.next.id}` : roadmapHref);
  }

  function jumpToStep(stepId: LessonStepState["id"]) {
    const targetId =
      stepId === "lecture"
        ? "step-lecture"
        : stepId === "practice"
          ? "step-practice"
          : stepId === "check"
            ? "step-check"
            : "step-finish";
    const el = document.getElementById(targetId) ?? document.getElementById("description-title");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <LessonScene>
      <ReadingProgress />
      <article className="item-page">
        <title>{`${item.title}, LearnOps`}</title>
        <div className="item-main">
          <div className="lesson-place">
            <Link href={roadmapHref}>{t("item.back")}</Link>
            {place && <span>{t("item.place", { week: place.week, index: place.index, count: place.count })}</span>}
            <CourseSwitcher currentId={item.roadmapId} />
          </div>
          <div className="roadmap-title">
            <h1>{item.title}</h1>
            <ActionsMenu id="menu-item" label={t("roadmap.actionsFor", { name: item.title })}>
              <button type="button" onClick={() => setEditing("title")}>
                {t("roadmap.rename")}
              </button>
              <button type="button" onClick={() => setEditing("description")}>
                {t(item.descriptionMd ? "item.editDescription" : "item.addDescription")}
              </button>
              <button type="button" onClick={() => setEditing("link")}>
                {t(item.resourceUrl ? "item.editLink" : "item.addLink")}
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
              onSave={(nextTitle) => updateAndClose({ title: nextTitle })}
              onCancel={stopEditing}
            />
          )}
          {problem && (
            <div className="problem-bar">
              <ProblemMessage problem={problem} onReload={reload} />
            </div>
          )}
          <div className="lesson-tools">
            <div className="status-pills" role="group" aria-label={t("item.status")} aria-describedby={locked ? "week-locked" : undefined}>
              {STATUSES.map(([status, label]) => {
                const active = item.status === status;
                return (
                  <button
                    key={status}
                    type="button"
                    className="status-pill"
                    data-status={status}
                    aria-pressed={active}
                    disabled={locked && status === "done"}
                    onClick={() => {
                      if (!active) void update({ status });
                    }}
                  >
                    {t(label)}
                  </button>
                );
              })}
            </div>
            <FocusTimer />
          </div>
          {locked && <LockedNotice id="week-locked" homeworkId={item.blockingHomeworkId!} />}
          <ItemSyncBanner
            roadmapId={item.roadmapId}
            itemTitle={item.title}
            descriptionMd={item.descriptionMd}
            resourceUrl={item.resourceUrl}
            onSynced={reload}
          />
          {editing !== "description" && (
            <LessonStepper
              locale={locale}
              status={item.status}
              hasPractice={hasPracticeStudio}
              hasQuickCheck={quickChecks.length > 0}
              lectureSeen={lectureSeen}
              practiceDone={practiceDone}
              checkDone={checkDone}
              onStart={() => {
                ensureStarted();
                jumpToStep("lecture");
              }}
              onJump={jumpToStep}
            />
          )}
          <LessonPlay key={id} itemId={id} playKey={item.playKey} lastResults={item.lastPlay?.results ?? null} isDone={isDone}>
            {locked ? (
              <Link className="button" href={`/homeworks/${item.blockingHomeworkId}`}>
                {t("play.homework")}
              </Link>
            ) : (
              <button type="button" className="button" onClick={() => void finish()}>
                {t(isDone && place?.next ? "item.next" : "play.finish")}
              </button>
            )}
          </LessonPlay>
          <section id="step-lecture" aria-labelledby="description-title" data-lesson-body="">
            <h2 id="description-title" className={editing === "description" ? undefined : "visually-hidden"}>
              {t("item.description")}
            </h2>
            {editing === "description" ? (
              <DescriptionEditor
                saved={item.descriptionMd ?? ""}
                onSave={(text) => update({ descriptionMd: text === "" ? null : text })}
                onClose={stopEditing}
              />
            ) : item.descriptionMd ? (
              <LessonText descriptionMd={item.descriptionMd} />
            ) : (
              <button type="button" className="text-link" onClick={() => setEditing("description")}>
                {t("item.addDescription")}
              </button>
            )}
          </section>
          {editing !== "description" && vocabRows.length > 0 && (
            <LessonVocabDeck
              locale={locale}
              rows={vocabRows}
              onInteract={ensureStarted}
              onPracticeChar={
                domain === "chinese" || domain === "japanese"
                  ? (ch) => {
                      setSelectedChar(ch);
                      setRequestedTab("write");
                      jumpToStep("practice");
                    }
                  : undefined
              }
            />
          )}
          {editing !== "description" && hasPracticeStudio && (
            <LessonPracticeStudio
              locale={locale}
              domain={domain}
              chars={lessonChars}
              vocabRows={vocabRows}
              selectedChar={selectedChar}
              onSelectChar={setSelectedChar}
              requestedTab={requestedTab}
              onSelectTab={setRequestedTab}
              onInteract={ensureStarted}
              onComplete={() => setPracticeDone(true)}
            />
          )}
          {editing !== "description" && quickChecks.length > 0 && (
            <LessonQuickCheck
              locale={locale}
              items={quickChecks}
              isDone={isDone}
              onInteract={ensureStarted}
              onAllMastered={() => {
                setCheckDone(true);
                if (!locked && !isDone) void update({ status: "done" });
              }}
            />
          )}
          <section aria-labelledby="link-title">
            <h2 id="link-title">{t("item.link")}</h2>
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
            ) : item.resourceUrl ? (
              <LessonResource url={item.resourceUrl} />
            ) : (
              <button type="button" className="text-link" onClick={() => setEditing("link")}>
                {t("item.addLink")}
              </button>
            )}
          </section>
          <section id="step-finish" aria-labelledby="mine-title">
            <h2 id="mine-title">{t("item.mine")}</h2>
            <div className="lesson-actions">
              <button type="button" aria-disabled={creating} onClick={() => create(id)}>
                {t("notes.add")}
              </button>
              <Link href={`${NEW_PATH}?itemId=${id}`}>
                {t("errorLogs.add")}
              </Link>
              <CopilotDrawer mode="explain" contextText={`${item.title}\n\n${item.descriptionMd ?? ""}`} />
            </div>
            {createProblem && <ProblemMessage problem={createProblem} />}
            {item.notes.length + item.errorLogs.length > 0 && (
              <details className="lesson-mine">
                <summary>
                  {[
                    item.notes.length > 0 && t("dashboard.notes", { count: countOf(item.notes) }),
                    item.errorLogs.length > 0 && t("dashboard.errors", { count: countOf(item.errorLogs) }),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </summary>
                {item.notes.length > 0 && (
                  <>
                    <h3>{t("item.notes")}</h3>
                    <ul className="linked">
                      {item.notes.map((note) => (
                        <li key={note.id}>
                          <Link href={`/notes/${note.id}`}>{note.displayTitle || t("notes.blank")}</Link>
                        </li>
                      ))}
                    </ul>
                    {item.notes.length >= LIST_LIMIT && <Link href={`/notes?itemId=${id}`}>{t("item.allNotes")}</Link>}
                  </>
                )}
                {item.errorLogs.length > 0 && (
                  <>
                    <h3>{t("item.errors")}</h3>
                    <ul className="linked">
                      {item.errorLogs.map((log) => (
                        <li key={log.id}>
                          <Link href={`/error-logs/${log.id}`}>{log.symptom}</Link>
                        </li>
                      ))}
                    </ul>
                    {item.errorLogs.length >= LIST_LIMIT && <Link href={`/error-logs?itemId=${id}`}>{t("item.allErrors")}</Link>}
                  </>
                )}
              </details>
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
        </div>
        {item.descriptionMd && editing !== "description" && (
          <LessonToc containerSelector="[data-lesson-body]" sourceKey={`${id}:${item.version}`} />
        )}
      </article>
    </LessonScene>
  );
}
