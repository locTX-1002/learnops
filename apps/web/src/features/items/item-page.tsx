"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useEditable } from "@/features/api/use-editable";
import { LockedNotice } from "@/features/homeworks/week-homework";
import { LessonLoading } from "@/features/journey/lesson-loading";
import { LessonScene } from "@/features/journey/lesson-scene";
import { toResourceUrl } from "@/features/markdown/links";
import { LessonPlay } from "@/features/play/lesson-play";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { GonePage } from "@/features/shell/gone-page";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CourseSwitcher } from "@/features/roadmaps/course-switcher";
import { InlineEdit } from "@/features/roadmaps/inline-edit";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { MAX_TITLE_LENGTH } from "@/features/roadmaps/roadmap-data";
import { FocusTimer } from "@/features/study/focus-timer";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { DescriptionEditor } from "./description-editor";
import type { ItemDetail } from "./item-detail";
import { finishLabel, ItemMineSection, LectureEnd, LESSON_STATUSES } from "./item-mine-section";
import { ItemSyncBanner } from "./item-sync-banner";
import { buildLessonSectionBlocks } from "./lesson-blocks";
import { LessonCheck } from "./lesson-check";
import { splitCheck } from "./lesson-guide";
import noteStyles from "./lesson-notes.module.css";
import { LessonNotesUi } from "./lesson-notes-ui";
import { lessonPhrases } from "./lesson-phrases";
import { LessonPractice } from "./lesson-practice";
import { LessonStepper, stepId, type LessonStep } from "./lesson-stepper";
import { LessonResource, LessonText } from "./lesson-text";
import { LessonToc } from "./lesson-toc";
import { ReadingPlace } from "./reading-place";
import { ReadingProgress } from "./reading-progress";
import { useInLessonNotes } from "./use-in-lesson-notes";
import { useLessonPlace } from "./use-lesson-place";
import { useTextQuote } from "./use-text-quote";

const EMPTY_NOTES: readonly { id: string; displayTitle: string }[] = [];
const EMPTY_ERRORS: readonly { id: string; symptom: string }[] = [];

export function ItemPage({ id }: { id: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { offerUndo, offerUndoDone } = useUndo();
  const { data: item, problem, reload, change } = useEditable<ItemDetail>(`items/${id}`);
  const place = useLessonPlace(id, item?.roadmapId, item?.place);
  const [editing, setEditing] = useState<"title" | "link" | "description" | null>(null);
  /** Bước đã làm trong lần mở này. API không lưu từng bước, nên mở lại trang thì tính lại từ đầu. */
  const [finished, setFinished] = useState<ReadonlySet<LessonStep>>(new Set());
  const hasStartedRef = useRef(false);

  const descriptionMd = item?.descriptionMd ?? "";
  const { lecture, questions, phrases, sectionBlocks } = useMemo(() => {
    const parts = splitCheck(descriptionMd);
    return { ...parts, phrases: lessonPhrases(parts.lecture), sectionBlocks: buildLessonSectionBlocks(parts.lecture) };
  }, [descriptionMd]);
  const inLesson = useInLessonNotes({ itemId: id, blocks: sectionBlocks.all, itemNotes: item?.notes ?? EMPTY_NOTES, itemErrorLogs: item?.errorLogs ?? EMPTY_ERRORS });
  const { quote, popRef, clearQuote } = useTextQuote(Boolean(item) && editing !== "description");

  if (!item) {
    return problem?.code === "not_found" ? (
      <GonePage href="/roadmaps" back={t("roadmap.backToList")} />
    ) : problem ? (
      <>
        <ProblemMessage problem={problem} onReload={reload} />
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
  const update = async (fields: object) =>
    (await change((latest) => callApi<object>("PATCH", `items/${id}`, locale, { ...fields, version: latest.version }))) !== null;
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
    if (!isDone && !locked) {
      const { title, status } = item!;
      if (!(await update({ status: "done" }))) return;
      offerUndoDone(title, id, status);
    }
    if (place?.homeworkId && !locked) return router.push(`/homeworks/${place.homeworkId}`);
    router.push(place?.next ? `/items/${place.next.id}` : roadmapHref);
  }

  const isReading = editing !== "description";
  const canPractise = isReading && phrases.length > 0;
  const canCheck = isReading && questions.length > 0;
  const steps = [
    "lecture" as const,
    ...(canPractise ? ["practice" as const] : []),
    ...(canCheck ? ["check" as const] : []),
    ...(place && (place.next || !locked) ? ["finish" as const] : []),
  ].map((step) => ({ step, isDone: isDone || finished.has(step) }));
  /** Làm bước sau nghĩa là đã qua bài giảng. */
  const finishStep = (step: LessonStep) => setFinished((done) => new Set([...done, "lecture", step]));

  /** Lần luyện đầu tiên thì bài tự chuyển sang "Đang làm". Tuần chưa mở thì chỉ là xem trước. */
  async function start() {
    finishStep("lecture");
    if (item!.status !== "todo" || locked || hasStartedRef.current) return;
    hasStartedRef.current = true;
    hasStartedRef.current = await update({ status: "in_progress" });
  }

  return (
    <LessonScene>
      <ReadingProgress />
      <article className="item-page" data-in-lesson-notes="">
        <title>{`${item.title}, LearnOps`}</title>
        <div className="item-main">
          <div className="lesson-place">
            <Link href={roadmapHref}>{t("item.back")}</Link>
            {place && <span>{t("item.place", { week: place.week, index: place.index, count: place.count })}</span>}
            <CourseSwitcher currentId={item.roadmapId} />
            <button
              type="button"
              data-notebook-trigger=""
              className={noteStyles.notebookBtn}
              aria-expanded={inLesson.drawerOpen}
              aria-controls={inLesson.drawerOpen ? "lesson-notebook-drawer" : undefined}
              onClick={() => {
                if (inLesson.slipOpen) inLesson.closeSlip();
                inLesson.setDrawerOpen((open) => !open);
              }}
            >
              {t("inLesson.notebookButton", { count: inLesson.records.length })}
            </button>
          </div>
          <div className="roadmap-title">
            <h1>{item.title}</h1>
            <ActionsMenu id="menu-item" label={t("roadmap.actionsFor", { name: item.title })}>
              <button type="button" onClick={() => setEditing("title")}>{t("roadmap.rename")}</button>
              <button type="button" onClick={() => setEditing("description")}>{t(item.descriptionMd ? "item.editDescription" : "item.addDescription")}</button>
              <button type="button" onClick={() => setEditing("link")}>{t(item.resourceUrl ? "item.editLink" : "item.addLink")}</button>
              <button type="button" onClick={() => void trash(item.title)}>{t("roadmap.delete")}</button>
            </ActionsMenu>
          </div>
          {editing === "title" && (
            <InlineEdit label={t("roadmap.itemName")} initial={item.title} maxLength={MAX_TITLE_LENGTH} wrong={t("roadmap.titleWrong")} onSave={(nextTitle) => updateAndClose({ title: nextTitle })} onCancel={stopEditing} />
          )}
          {problem && <div className="problem-bar"><ProblemMessage problem={problem} onReload={reload} /></div>}
          <div className="lesson-tools">
            <div className="status-pills" role="group" aria-label={t("item.status")} aria-describedby={locked ? "week-locked" : undefined}>
              {LESSON_STATUSES.map(([status, label]) => (
                <button key={status} type="button" className="status-pill" data-status={status} aria-pressed={item.status === status} disabled={locked && status === "done"} onClick={() => item.status !== status && void update({ status })}>
                  {t(label)}
                </button>
              ))}
            </div>
            <FocusTimer />
          </div>
          {locked && <LockedNotice id="week-locked" homeworkId={item.blockingHomeworkId!} />}
          <ItemSyncBanner roadmapId={item.roadmapId} itemTitle={item.title} descriptionMd={item.descriptionMd} resourceUrl={item.resourceUrl} onSynced={reload} />
          {item.descriptionMd && <ReadingPlace key={`place-${id}`} itemId={id} isRead={isDone || finished.has("lecture")} />}
          {(canPractise || canCheck) && <LessonStepper steps={steps} onJump={(step) => step !== "lecture" && finishStep("lecture")} />}
          <LessonPlay key={id} itemId={id} playKey={item.playKey} lastResults={item.lastPlay?.results ?? null} isDone={isDone}>
            {locked ? (
              <Link className="button" href={`/homeworks/${item.blockingHomeworkId}`}>{t("play.homework")}</Link>
            ) : (
              <button type="button" className="button" onClick={() => void finish()}>{t(isDone && place?.next ? "item.next" : "play.finish")}</button>
            )}
          </LessonPlay>
          {item.descriptionMd && editing !== "description" && <LessonToc containerSelector="[data-lesson-body]" sourceKey={`${id}:${item.version}`} />}
          <section id={stepId("lecture")} tabIndex={-1} aria-labelledby="description-title" data-lesson-body="">
            <h2 id="description-title" className={editing === "description" ? undefined : "visually-hidden"}>{t("item.description")}</h2>
            {editing === "description" ? (
              <DescriptionEditor saved={item.descriptionMd ?? ""} onSave={(text) => update({ descriptionMd: text === "" ? null : text })} onClose={stopEditing} />
            ) : item.descriptionMd ? (
              <>
                <LessonText
                  descriptionMd={lecture}
                  margin={{ blocks: sectionBlocks, byBlock: inLesson.byBlock, onOpenClip: (blockId, trigger) => inLesson.openSlip({ blockId, quote: "", trigger }) }}
                />
                <LectureEnd key={lecture} onReach={() => finishStep("lecture")} />
              </>
            ) : (
              <button type="button" className="text-link" onClick={() => setEditing("description")}>{t("item.addDescription")}</button>
            )}
          </section>
          {canPractise && <LessonPractice phrases={phrases} onStart={() => void start()} onComplete={() => finishStep("practice")} />}
          {canCheck && <LessonCheck questions={questions} onStart={() => void start()} onComplete={() => finishStep("check")} />}
          <section aria-labelledby="link-title">
            <h2 id="link-title">{t("item.link")}</h2>
            {editing === "link" ? (
              <InlineEdit label={t("item.linkField")} initial={item.resourceUrl ?? ""} maxLength={2000} allowEmpty wrong={t("item.linkWrong")} isValid={(text) => text === "" || toResourceUrl(text) !== null} onSave={(text) => updateAndClose({ resourceUrl: text === "" ? null : toResourceUrl(text) })} onCancel={stopEditing} />
            ) : item.resourceUrl ? (
              <LessonResource url={item.resourceUrl} />
            ) : (
              <button type="button" className="text-link" onClick={() => setEditing("link")}>{t("item.addLink")}</button>
            )}
          </section>
          <ItemMineSection
            itemId={id}
            itemTitle={item.title}
            descriptionMd={descriptionMd}
            notes={inLesson.allNotes}
            errorLogs={inLesson.allErrorLogs}
            onOpenSlip={(kind, trigger) => inLesson.openSlip({ kind, trigger })}
          />
          {place && (place.next || !locked) && (
            <div id={stepId("finish")} tabIndex={-1} className="lesson-next">
              <button type="button" className="button" onClick={() => void finish()}>{t(finishLabel(isDone, locked, place))}</button>
              {place.next && !(place.homeworkId && !locked) && <span>{place.next.title}</span>}
            </div>
          )}
        </div>
      </article>
      <LessonNotesUi
        key={`notes-${id}`}
        draft={inLesson.draft} slipOpen={inLesson.slipOpen} folding={inLesson.folding} drawerOpen={inLesson.drawerOpen}
        saving={inLesson.saving} validationError={inLesson.validationError} saveError={inLesson.saveError} statusMessage={inLesson.statusMessage}
        records={inLesson.records} quote={quote} quotePopRef={popRef} onClearQuote={clearQuote}
        onOpenSlip={inLesson.openSlip} onChangeDraft={inLesson.updateDraft} onCloseSlip={inLesson.closeSlip}
        onSave={() => void inLesson.save()} onCloseDrawer={inLesson.closeDrawer}
      />
    </LessonScene>
  );
}
