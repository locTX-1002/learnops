"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useEditable } from "@/features/api/use-editable";
import { TrackLine } from "@/features/dashboard/track-line";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { GonePage } from "@/features/shell/gone-page";
import { JourneyMap } from "@/features/journey/journey-map";
import { canAffordScene } from "@/features/journey/scene-budget";
import { RoadmapDetailSkeleton } from "@/features/shell/page-skeleton";
import { downloadMarkdown, roadmapToMarkdown, safeFilename } from "@/features/study/export-markdown";
import { studyText } from "@/features/study/study-texts";
import { useUndo, type TrashedBatch } from "@/features/undo/undo-provider";
import { ActionsMenu } from "./actions-menu";
import { CourseSwitcher } from "./course-switcher";
import { DeleteWeekDialog } from "./delete-week-dialog";
import { InlineEdit } from "./inline-edit";
import { ProblemMessage } from "./problem-message";
import {
  findItem,
  MAX_TITLE_LENGTH,
  MAX_WEEK_NAME_LENGTH,
  ropeColor,
  toRope,
  type RoadmapDetail,
  type RoadmapWeek,
} from "./roadmap-data";
import { useRoadmapMarks } from "./use-roadmap-marks";
import { useWeekTitle } from "./use-week-title";
import { weekFact } from "./week-fact";
import { WeekSection, type WeekActions } from "./week-section";

export function RoadmapEditor({ id }: { id: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const weekTitle = useWeekTitle();
  const { offerUndo } = useUndo();
  const { data: roadmap, problem, reload, change } = useEditable<RoadmapDetail>(`roadmaps/${id}`);
  const marks = useRoadmapMarks() ?? [];
  const ids = marks.map((mark) => mark.id);
  const templateId = marks.find((mark) => mark.id === id)?.templateId ?? null;
  const [renaming, setRenaming] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(() => typeof window !== "undefined" && canAffordScene());
  const [deleting, setDeleting] = useState<RoadmapWeek | null>(null);
  /** Chưa bấm gì thì lộ trình có bài mở ra để học, lộ trình trống mở ra để soạn. */
  const [editChoice, setEditChoice] = useState<boolean | null>(null);

  /** Tuần đã bấm mở hoặc gập. Chưa bấm thì chỉ tuần đang học mở sẵn. */
  const [weekChoice, setWeekChoice] = useState<Record<string, boolean>>(() =>
    typeof window !== "undefined" && location.hash.startsWith("#week-") ? { [location.hash.slice(6)]: true } : {},
  );
  const chooseWeek = (weekId: string, open: boolean) => setWeekChoice((choice) => ({ ...choice, [weekId]: open }));

  // Mở từ thẻ ga: lúc trang vừa mở thì tuần chưa có, nên trình duyệt không tự cuộn tới được.
  const isLoaded = Boolean(roadmap);
  useEffect(() => {
    if (isLoaded && location.hash.startsWith("#week-")) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [isLoaded]);

  async function trashWeek(week: RoadmapWeek, itemsAction?: { targetWeekId: string | null }) {
    setDeleting(null);
    const trashed = await change((latest) => {
      const query = new URLSearchParams({ structureVersion: String(latest.structureVersion) });
      if (itemsAction) query.set("itemsAction", itemsAction.targetWeekId ? "move" : "trash");
      if (itemsAction?.targetWeekId) query.set("targetWeekId", itemsAction.targetWeekId);
      return callApi<TrashedBatch>("DELETE", `weeks/${week.id}?${query}`, locale);
    });
    if (!trashed) return;
    offerUndo(weekTitle(week), trashed);
    document.getElementById("roadmap-title")?.focus();
  }

  const actions: WeekActions = {
    renameWeek: async (week, name) =>
      (await change((latest) => {
        const current = latest.weeks.find((entry) => entry.id === week.id);
        return current
          ? callApi<object>("PATCH", `weeks/${week.id}`, locale, { name: name || null, version: current.version })
          : null;
      })) !== null,
    moveWeek: (week, step) =>
      void change((latest) => {
        const current = latest.weeks.find((entry) => entry.id === week.id);
        const position = (current?.position ?? 0) + step;
        if (!current || position < 1 || position > latest.weeks.length) return null;
        return callApi<object>("POST", `weeks/${week.id}/move`, locale, {
          position,
          structureVersion: latest.structureVersion,
        });
      }).then(() => document.getElementById(`menu-${week.id}`)?.focus()),
    deleteWeek: (week) => (week.items.length > 0 ? setDeleting(week) : void trashWeek(week)),
    addItem: async (week, title) => {
      // Thêm bài đầu tiên xong vẫn đang soạn, không tự chuyển sang chế độ học.
      setEditChoice(true);
      return (await change(() => callApi<object>("POST", `weeks/${week.id}/items`, locale, { title }))) !== null;
    },
    renameItem: async (item, title) =>
      (await change((latest) => {
        const current = findItem(latest, item.id);
        return current && callApi<object>("PATCH", `items/${item.id}`, locale, { title, version: current.version });
      })) !== null,
    setStatus: (item, status) => {
      // Xong bài cuối thì tuần đang học chuyển sang tuần sau: tuần vừa bấm vẫn phải mở.
      const week = roadmap?.weeks.find((entry) => entry.items.some(({ id: itemId }) => itemId === item.id));
      if (week) chooseWeek(week.id, true);
      void change((latest) => {
        const current = findItem(latest, item.id);
        return current && callApi<object>("PATCH", `items/${item.id}`, locale, { status, version: current.version });
      });
    },
    moveItem: (item, target, position) =>
      void change((latest) => {
        const current = findItem(latest, item.id);
        return (
          current &&
          callApi<object>("POST", `items/${item.id}/move`, locale, {
            targetWeekId: target.id,
            position,
            version: current.version,
          })
        );
        // Mục được vẽ lại ở chỗ mới: trả bàn phím về đúng mục đó, không rơi về đầu trang.
      }).then(() => document.getElementById(`menu-${item.id}`)?.focus()),
    deleteItem: async (item, week) => {
      const trashed = await change(() => callApi<TrashedBatch>("DELETE", `items/${item.id}`, locale));
      if (!trashed) return;
      offerUndo(item.title, trashed);
      document.getElementById(`week-title-${week.id}`)?.focus();
    },
    addHomework: async (week, draft) => {
      const added = await change(() => callApi<object>("POST", `weeks/${week.id}/homework`, locale, draft));
      if (added) document.getElementById(`week-title-${week.id}`)?.focus();
      return added !== null;
    },
  };

  async function syncTemplateContent() {
    if (syncing) return;
    setSyncing(true);
    setSyncNotice(null);
    const result = await callApi<{ updatedItems: number }>("POST", `roadmaps/${id}/sync-content`, locale);
    setSyncing(false);
    if (!result.ok) {
      setSyncNotice(t("roadmap.syncFailed"));
      return;
    }
    const count = result.data.updatedItems;
    setSyncNotice(count > 0 ? t("roadmap.syncDone", { count }) : t("roadmap.syncUpToDate"));
    if (count > 0) void reload();
  }

  async function trashRoadmap(title: string) {
    const result = await callApi<TrashedBatch>("DELETE", `roadmaps/${id}`, locale);
    if (!result.ok) return void reload();
    offerUndo(title, result.data);
    router.push("/roadmaps");
  }

  if (!roadmap) {
    return problem?.code === "not_found" ? (
      <GonePage href="/roadmaps" back={t("roadmap.backToList")} />
    ) : problem ? (
      <>
        <ProblemMessage problem={problem} onReload={reload} />
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </>
    ) : (
      <RoadmapDetailSkeleton label={t("roadmap.loading")} />
    );
  }

  const rope = toRope(roadmap.weeks);
  const editing = editChoice ?? roadmap.totalCount === 0;
  const nextItem = roadmap.weeks
    .find((week) => week.id === rope.currentWeekId)
    ?.items.find((item) => item.status !== "done");
  return (
    <div
      className="roadmap"
      onClick={(event) => {
        // Bấm một ga hay một dòng trong danh sách tuần thì tuần đó mở ra.
        const href = (event.target as Element).closest("a")?.getAttribute("href");
        if (href?.startsWith("#week-")) chooseWeek(href.slice(6), true);
      }}
    >
      <title>{`${roadmap.title}, LearnOps`}</title>
      <div className="lesson-place">
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
        <CourseSwitcher currentId={id} />
      </div>
      <div className="roadmap-title">
        <h1 id="roadmap-title" tabIndex={-1}>
          {roadmap.title}
        </h1>
        {roadmap.percent !== null && (
          <p>
            <strong>{roadmap.percent}%</strong>{" "}
            {t("dashboard.itemsDone", { done: roadmap.doneCount, total: roadmap.totalCount })}
          </p>
        )}
        <button type="button" className="quiet edit-toggle" onClick={() => setEditChoice(!editing)}>
          {t(editing ? "roadmap.editDone" : "roadmap.edit")}
        </button>
        <ActionsMenu
          id="menu-roadmap"
          label={t("roadmap.actionsFor", { name: roadmap.title })}
        >
          <button type="button" onClick={() => setRenaming(true)}>
            {t("roadmap.rename")}
          </button>
          {templateId && (
            <button type="button" disabled={syncing} onClick={() => void syncTemplateContent()}>
              {t(syncing ? "roadmap.syncing" : "roadmap.syncContent")}
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadMarkdown(safeFilename(roadmap.title), roadmapToMarkdown(roadmap, locale))}
          >
            {studyText(locale, "exportMarkdown")}
          </button>
          <button type="button" onClick={() => void trashRoadmap(roadmap.title)}>
            {t("roadmap.delete")}
          </button>
        </ActionsMenu>
      </div>
      {renaming && (
        <InlineEdit
          label={t("dashboard.roadmapTitle")}
          initial={roadmap.title}
          maxLength={MAX_TITLE_LENGTH}
          wrong={t("roadmap.titleWrong")}
          onSave={async (title) => {
            const saved = await change(() => callApi<object>("PATCH", `roadmaps/${id}`, locale, { title }));
            if (saved) setRenaming(false);
            return saved !== null;
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
      {nextItem && !editing && (
        <Link className="button roadmap-continue" href={`/items/${nextItem.id}`}>
          {t(roadmap.doneCount === 0 ? "roadmap.firstLesson" : "roadmap.continueLesson", { title: nextItem.title })}
        </Link>
      )}
      {roadmap.weeks.length > 0 &&
        (drawn ? (
          <JourneyMap
            alwaysNight
            {...rope}
            color={ropeColor(ids, id)}
            templateId={templateId}
            weekHref={(week) => `#week-${week.id}`}
            onUnavailable={() => setDrawn(false)}
          />
        ) : (
          <TrackLine {...rope} color={ropeColor(ids, id)} weekHref={(week) => `#week-${week.id}`} />
        ))}
      {syncNotice && (
        <p className="problem-bar" role="status">
          {syncNotice}
        </p>
      )}
      {problem && (
        <div className="problem-bar">
          <ProblemMessage problem={problem} onReload={reload} />
        </div>
      )}
      <div className="editor">
        <nav className="week-links" aria-label={t("dashboard.weeks")}>
          <ol className="weeks">
            {rope.weeks.map((week, index) => (
              <li key={week.id} aria-current={week.id === rope.currentWeekId ? "step" : undefined}>
                <a href={`#week-${week.id}`}>{weekTitle(week)}</a>
                <span>
                  {weekFact(week, roadmap.weeks[index]!, t)}
                </span>
              </li>
            ))}
          </ol>
        </nav>
        <div>
          {roadmap.weeks.length === 0 && <p>{t("roadmap.noWeeks")}</p>}
          {roadmap.weeks.map((week) => (
            <WeekSection
              key={week.id}
              week={week}
              weeks={roadmap.weeks}
              editing={editing}
              open={editing || (weekChoice[week.id] ?? week.id === rope.currentWeekId)}
              onToggle={(open) => chooseWeek(week.id, open)}
              actions={actions}
            />
          ))}
          {editing && <AddWeek
            onAdd={async (name) =>
              (await change((latest) =>
                callApi<object>("POST", `roadmaps/${id}/weeks`, locale, {
                  name: name || null,
                  structureVersion: latest.structureVersion,
                }),
              )) !== null
            }
          />}
        </div>
      </div>
      {deleting && (
        <DeleteWeekDialog
          week={deleting}
          otherWeeks={roadmap.weeks.filter((week) => week.id !== deleting.id)}
          onConfirm={(targetWeekId) => void trashWeek(deleting, { targetWeekId })}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

/** Tên tuần không bắt buộc, nên cần nút bấm chứ không chỉ Enter trên ô trống. */
function AddWeek({ onAdd }: { onAdd: (name: string) => Promise<boolean> }) {
  const { t } = usePreferences();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const tooLong = name.trim().length > MAX_WEEK_NAME_LENGTH;
  return (
    <form
      className="add-week"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || tooLong) return;
        setBusy(true);
        if (await onAdd(name.trim())) setName("");
        setBusy(false);
      }}
    >
      <label htmlFor="new-week">{t("roadmap.newWeekName")}</label>
      <div>
        <input
          id="new-week"
          type="text"
          autoComplete="off"
          value={name}
          aria-invalid={tooLong || undefined}
          aria-describedby="new-week-error"
          onChange={(event) => setName(event.target.value)}
        />
        <button className="button" aria-disabled={busy || tooLong}>
          {t("roadmap.addWeek")}
        </button>
      </div>
      <p id="new-week-error" role="alert" className="field-error">
        {tooLong ? t("roadmap.weekNameWrong") : ""}
      </p>
    </form>
  );
}
