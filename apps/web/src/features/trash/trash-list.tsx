"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useListPlace } from "@/features/api/list-place";
import { usePagedList } from "@/features/api/use-paged-list";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { ConfirmDialog } from "@/features/shell/confirm-dialog";
import { useUndo } from "@/features/undo/undo-provider";
import type { MessageKey } from "@/i18n";

const TYPES = ["roadmap", "week", "item", "homework", "note", "error-log"] as const;
type TrashType = (typeof TYPES)[number];

interface TrashRow {
  type: TrashType;
  id: string;
  title: string | null;
  childCount: number | null;
  purgeWeekCount: number | null;
  purgeItemCount: number | null;
  purgeAt: string;
}

/** Tuần không có trang riêng nên không có chỗ để mở. */
const PAGES: Partial<Record<TrashType, string>> = {
  roadmap: "/roadmaps",
  item: "/items",
  homework: "/homeworks",
  note: "/notes",
  "error-log": "/error-logs",
};

const PROBLEMS: Record<string, MessageKey> = {
  parent_in_trash: "trash.parentInTrash",
  homework_exists: "trash.homeworkExists",
  week_required: "trash.weekRequired",
  not_found: "trash.alreadyGone",
};

export function TrashList() {
  const { t, locale } = usePreferences();
  const { undoneCount } = useUndo();
  const wanted = useSearchParams().get("type");
  const type = TYPES.find((known) => known === wanted) ?? null;
  const [count, setCount] = useState<number | null>(null);
  const { firstCount, setQuery } = useListPlace("/trash", count);
  const { items, hasMore, problem, busy, reload, loadMore, drop } = usePagedList<TrashRow>(
    "trash",
    type ? `type=${type}` : "",
    firstCount,
    undoneCount,
  );
  const [purging, setPurging] = useState<TrashRow | null>(null);
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<{ text: string; href?: string; failed?: boolean } | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  if (items && items.length !== count) setCount(items.length);

  // Dòng vừa bấm biến mất, nên đưa focus tới kết quả để bàn phím không rơi về đầu trang.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  // Bài tập không có tên riêng, tên trả về là tên tuần của nó.
  const nameOf = (row: TrashRow) => {
    const name = row.title || t(row.type === "week" || row.type === "homework" ? "trash.unnamedWeek" : "notes.blank");
    return row.type === "homework" ? t("homework.of", { week: name }) : name;
  };
  const forget = (row: TrashRow) => drop((other) => other.id === row.id && other.type === row.type);

  function fail(row: TrashRow, problem: Problem) {
    if (problem.code === "not_found") forget(row);
    const known = PROBLEMS[problem.code];
    const text = known
      ? t(known, { name: nameOf(row) })
      : t(problemKey(problem), problemParams(problem, locale, t("error.later")));
    setDone({ text, failed: true });
  }

  async function run(row: TrashRow, method: "POST" | "DELETE", path: string, onDone: () => void) {
    if (working) return;
    setWorking(true);
    const result = await callApi(method, `trash/${row.type}/${row.id}${path}`, locale);
    setWorking(false);
    setPurging(null);
    if (!result.ok) return fail(row, result.problem);
    forget(row);
    onDone();
  }

  const restore = (row: TrashRow) =>
    run(row, "POST", "/restore", () =>
      setDone({ text: t("trash.restored", { name: nameOf(row) }), href: PAGES[row.type] && `${PAGES[row.type]}/${row.id}` }),
    );
  const purge = (row: TrashRow) =>
    run(row, "DELETE", "", () => setDone({ text: t("trash.purged", { name: nameOf(row) }) }));

  return (
    <div className="records">
      <title>{t("trash.pageTitle")}</title>
      <SceneHead scene="account">
        <h1>{t("trash.heading")}</h1>
        <p>{t("trash.rule")}</p>
      </SceneHead>
      <div className="tags" role="group" aria-label={t("trash.filter")}>
        {[null, ...TYPES].map((choice) => (
          <button
            key={choice ?? "all"}
            type="button"
            aria-pressed={type === choice}
            onClick={() => setQuery({ type: choice })}
          >
            {t(choice ? `trash.${choice}` : "trash.all")}
          </button>
        ))}
      </div>
      <div ref={doneRef} role="status" tabIndex={-1} className="trash-done" data-failed={done?.failed}>
        {done && (
          <p>
            {done.text} {done.href && <Link href={done.href}>{t("trash.open")}</Link>}
          </p>
        )}
      </div>
      {problem && <ProblemMessage problem={problem} onReload={reload} />}
      {!items && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("trash.loading")}</span>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="trash" aria-busy={busy}>
          {items.map((row) => (
            <li key={`${row.type}:${row.id}`}>
              <div>
                <h2>{nameOf(row)}</h2>
                <p className="note">
                  <span>{t(`trash.${row.type}`)}</span>
                  {!!row.childCount && <span>{t("trash.children", { count: row.childCount })}</span>}
                  <span>{t("trash.purgeAt", { date: formatDay(row.purgeAt, locale) })}</span>
                </p>
              </div>
              <div className="trash-actions">
                <button
                  type="button"
                  className="text-link"
                  aria-label={t("trash.restoreName", { name: nameOf(row) })}
                  aria-disabled={working}
                  onClick={() => void restore(row)}
                >
                  {t("trash.restore")}
                </button>
                <button
                  type="button"
                  className="quiet"
                  aria-label={t("trash.purgeName", { name: nameOf(row) })}
                  onClick={() => setPurging(row)}
                >
                  {t("trash.purge")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="records-empty" role="status">
        {items?.length === 0 && !busy && !hasMore && t(type ? "trash.noneOfType" : "trash.empty")}
      </p>
      {hasMore && (
        <button type="button" className="text-link" aria-disabled={busy} onClick={loadMore}>
          {t("notes.more")}
        </button>
      )}
      {purging && (
        <ConfirmDialog
          title={t("trash.purgeTitle", { name: nameOf(purging) })}
          confirmLabel={t("trash.purge")}
          stayLabel={t("trash.keep")}
          busy={working}
          onConfirm={() => void purge(purging)}
          onClose={() => setPurging(null)}
        >
          <p>{t(losses(purging), { weeks: purging.purgeWeekCount ?? 0, items: purging.purgeItemCount ?? 0 })}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Nêu đúng phần sẽ mất theo, vì không lấy lại được (FR-13, TC-194). */
function losses({ type, purgeWeekCount, purgeItemCount }: TrashRow): MessageKey {
  if (type === "roadmap" && (purgeWeekCount || purgeItemCount)) return "trash.losesRoadmap";
  if (type === "week" && purgeItemCount) return "trash.losesWeek";
  return type === "item" ? "trash.losesItem" : "trash.losesOne";
}

const formatDay = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
