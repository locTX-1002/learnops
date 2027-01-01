"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CopilotDrawer } from "@/features/ai/copilot-drawer";
import { callApi } from "@/features/api/api-client";
import { useApiData } from "@/features/api/use-api-data";
import { useEditable } from "@/features/api/use-editable";
import { useLeaveWarning } from "@/features/drafts/use-leave-warning";
import { LessonScene } from "@/features/journey/lesson-scene";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { GonePage } from "@/features/shell/gone-page";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CourseSwitcher } from "@/features/roadmaps/course-switcher";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { studyHref } from "@/features/roadmaps/course-data";
import type { RoadmapDetail, RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { useWeekTitle } from "@/features/roadmaps/use-week-title";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { HomeworkErrorPreflight } from "./error-preflight";
import { HINTS, resolveSyncedLink, toSubmissionUrl, type HomeworkDetail } from "./homework-data";
import { HomeworkForm } from "./homework-form";

export function HomeworkPage({ id }: { id: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const weekTitle = useWeekTitle();
  const { offerUndo } = useUndo();
  const { data: homework, problem, reload, change } = useEditable<HomeworkDetail>(`homeworks/${id}`);
  const [editing, setEditing] = useState(false);
  const deletingRef = useRef(false);

  if (!homework) {
    return problem?.code === "not_found" ? (
      <GonePage href="/roadmaps" back={t("roadmap.backToList")} />
    ) : problem ? (
      <>
        <ProblemMessage problem={problem} onReload={reload} />
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </>
    ) : (
      <div className="roadmap-loading" role="status">
        <span className="visually-hidden">{t("homework.loading")}</span>
      </div>
    );
  }

  const roadmapHref = `/roadmaps/${homework.roadmapId}`;
  const week = weekTitle({ position: homework.weekPosition, name: homework.weekName });
  const update = async (fields: object) =>
    (await change((latest) => callApi<object>("PATCH", `homeworks/${id}`, locale, { ...fields, version: latest.version }))) !==
    null;

  async function trash() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const result = await callApi<TrashedBatch>("DELETE", `homeworks/${id}`, locale);
      if (!result.ok) {
        deletingRef.current = false;
        return void reload();
      }
      offerUndo(t("homework.of", { week }), result.data);
      router.push(roadmapHref);
    } catch (error) {
      deletingRef.current = false;
      throw error;
    }
  }

  return (
    <LessonScene>
      <article className="item-page homework-page">
        <title>{`${t("homework.of", { week })}, LearnOps`}</title>
        <div className="lesson-place">
          <Link href={roadmapHref}>{t("item.back")}</Link>
          <span>{week}</span>
          <CourseSwitcher currentId={homework.roadmapId} />
        </div>
        <div className="roadmap-title">
          <h1>{t("homework.title")}</h1>
          <ActionsMenu id="menu-homework" label={t("roadmap.actionsFor", { name: t("homework.title") })}>
            <button type="button" onClick={() => setEditing(true)}>
              {t("homework.edit")}
            </button>
            <button type="button" onClick={() => void trash()}>
              {t("roadmap.delete")}
            </button>
          </ActionsMenu>
        </div>
        {problem && (
          <div className="problem-bar">
            <ProblemMessage problem={problem} onReload={reload} />
          </div>
        )}
        {editing ? (
          <EditHomework
            homework={homework}
            onSave={async (draft) => {
              const saved = await update(draft);
              if (saved) setEditing(false);
              return saved;
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <section aria-label={t("homework.brief")}>
              <Markdown source={homework.briefMd} />
            </section>
            <CopilotDrawer mode="socratic" contextText={homework.briefMd} />
            <Hints homework={homework} />
            <HomeworkErrorPreflight homeworkId={homework.id} criteria={homework.criteria} />
            <Submission
              homework={homework}
              onTick={(criterionId, isMet) =>
                change(() => callApi<object>("PATCH", `homeworks/${id}/criteria/${criterionId}`, locale, { isMet }))
              }
              onSaveLink={(submissionUrl) => update({ submissionUrl })}
              onSubmit={async (submissionUrl) =>
                (await change((latest) =>
                  callApi<object>("POST", `homeworks/${id}/submit`, locale, { submissionUrl, version: latest.version }),
                )) !== null
              }
            />
          </>
        )}
      </article>
    </LessonScene>
  );
}

function EditHomework({
  homework,
  ...form
}: { homework: HomeworkDetail } & Pick<Parameters<typeof HomeworkForm>[0], "onSave" | "onCancel">) {
  const { t } = usePreferences();
  const { data: roadmap, problem, load } = useApiData<RoadmapDetail>(`roadmaps/${homework.roadmapId}`);
  // Phải có danh sách bài mới hiện đúng bài đang gắn với từng tiêu chí.
  if (problem) return <ProblemMessage problem={problem} onReload={load} />;
  if (!roadmap) return <p role="status">{t("homework.loading")}</p>;
  const items = roadmap.weeks.find((week) => week.id === homework.weekId)?.items ?? [];
  const kept = homework.criteria.flatMap(({ itemId, itemTitle }) =>
    itemId && !items.some((item) => item.id === itemId) ? [{ id: itemId, title: itemTitle ?? "" }] : [],
  );
  return <HomeworkForm initial={homework} items={[...items, ...kept]} {...form} />;
}

/** Ba nấc gợi ý, đóng sẵn. Mở nấc trước rồi nấc sau mới hiện, để người học tự nghĩ trước. */
function Hints({ homework }: { homework: HomeworkDetail }) {
  const { t } = usePreferences();
  const [opened, setOpened] = useState(0);
  const hints = HINTS.flatMap(([field, label]) => (homework[field] ? [{ label, text: homework[field] }] : []));
  if (hints.length === 0) return null;
  return (
    <section aria-labelledby="hints-title" className="homework-hints">
      <h2 id="hints-title">{t("homework.stuck")}</h2>
      {hints.slice(0, opened + 1).map(({ label, text }, index) => (
        <details
          key={label}
          onToggle={(event) => {
            if (event.currentTarget.open) setOpened((current) => Math.max(current, index + 1));
          }}
        >
          <summary>{t(label)}</summary>
          <Markdown source={text} />
        </details>
      ))}
    </section>
  );
}

function Submission({
  homework,
  onTick,
  onSaveLink,
  onSubmit,
}: {
  homework: HomeworkDetail;
  onTick: (criterionId: string, isMet: boolean) => Promise<unknown>;
  onSaveLink: (url: string | null) => Promise<boolean>;
  onSubmit: (url: string) => Promise<boolean>;
}) {
  const { t, locale } = usePreferences();
  const saved = homework.submissionUrl ?? "";
  const [syncedSaved, setSyncedSaved] = useState(saved);
  const [link, setLink] = useState(saved);
  const [missing, setMissing] = useState<{ link: boolean; criteria: boolean }>({ link: false, criteria: false });
  const [linkSaved, setLinkSaved] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  if (saved !== syncedSaved) {
    setLink(resolveSyncedLink(link, syncedSaved, saved));
    setSyncedSaved(saved);
    setLinkSaved(false);
    setMissing((current) => (current.link ? { ...current, link: false } : current));
  }
  const linkRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const missingRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const isSubmitted = homework.submittedAt !== null;
  const url = toSubmissionUrl(link);
  const unmet = homework.criteria.filter((criterion) => !criterion.isMet);
  useLeaveWarning(() => link.trim() !== "" && url !== homework.submissionUrl);

  useEffect(() => {
    if (justSubmitted) resultRef.current?.focus();
  }, [justSubmitted]);

  async function saveLink() {
    const empty = link.trim() === "";
    const wrong = empty ? isSubmitted : !url;
    setMissing((current) => ({ ...current, link: wrong }));
    if (wrong || busy || url === homework.submissionUrl) return;
    if (empty && !homework.submissionUrl) return;
    setLinkSaved(await onSaveLink(empty ? null : url));
  }

  async function submit() {
    if (busy || submittingRef.current) return;
    const lacking = { link: !url, criteria: unmet.length > 0 };
    setMissing(lacking);
    if (!url) return linkRef.current?.focus();
    if (lacking.criteria) return requestAnimationFrame(() => missingRef.current?.focus());
    submittingRef.current = true;
    setBusy(true);
    try {
      setJustSubmitted(await onSubmit(url));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <section aria-labelledby="criteria-title">
        <h2 id="criteria-title">{t("homework.criteria")}</h2>
        <ul className="checklist">
          {homework.criteria.map((criterion) => (
            <li key={criterion.id}>
              <label>
                <input
                  type="checkbox"
                  checked={criterion.isMet}
                  onChange={() => void onTick(criterion.id, !criterion.isMet)}
                />
                <span>{criterion.title}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="submission-title">
        <h2 id="submission-title">{t("homework.yourWork")}</h2>
        <label htmlFor="submission-url">{t("homework.link")}</label>
        <input
          ref={linkRef}
          id="submission-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          value={link}
          aria-invalid={missing.link || undefined}
          aria-describedby="submission-hint submission-error"
          onChange={(event) => {
            setLink(event.target.value);
            setLinkSaved(false);
            setMissing((current) => ({ ...current, link: false }));
          }}
          onBlur={() => void saveLink()}
        />
        <p id="submission-hint" className="note">
          {t("homework.linkHint")}
        </p>
        <p id="submission-error" role="alert" className="field-error">
          {missing.link ? t(link.trim() === "" ? "homework.linkMissing" : "homework.linkWrong") : ""}
        </p>
        <p role="status" className="note">
          {linkSaved ? t("homework.linkSaved") : ""}
        </p>
        {missing.criteria && unmet.length > 0 && (
          <div ref={missingRef} tabIndex={-1} className="homework-missing">
            <p>{t("homework.criteriaMissing", { count: unmet.length })}</p>
            <ul>
              {unmet.map((criterion) => (
                <li key={criterion.id}>
                  {criterion.title}
                  {criterion.itemId && (
                    <>
                      {". "}
                      <Link href={`/items/${criterion.itemId}`}>
                        {t("homework.review", { title: criterion.itemTitle ?? "" })}
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {isSubmitted ? (
          <div ref={resultRef} tabIndex={-1} className="homework-done">
            <p>
              <strong>{t("homework.submittedAt", { date: formatMoment(homework.submittedAt!, locale) })}</strong>
            </p>
            <p>{t("homework.canChangeLink")}</p>
            <KeepGoing roadmapId={homework.roadmapId} />
          </div>
        ) : (
          <button type="button" className="button" aria-disabled={busy} onClick={() => void submit()}>
            {t("homework.submit")}
          </button>
        )}
      </section>
    </>
  );
}

const formatMoment = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** Nộp xong thì mở thẳng việc kế tiếp của khóa; chưa biết việc kế tiếp thì về trang lộ trình. */
function KeepGoing({ roadmapId }: { roadmapId: string }) {
  const { t } = usePreferences();
  const { data } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const roadmap = data?.items.find((item) => item.id === roadmapId);
  const title = roadmap?.nextStep?.title;
  return (
    <Link className="button homework-next" href={studyHref(roadmap ?? { id: roadmapId })}>
      {title ? t("homework.nextStep", { title }) : t("homework.keepGoing")}
    </Link>
  );
}
