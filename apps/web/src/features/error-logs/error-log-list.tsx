"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useListPlace } from "@/features/api/list-place";
import { useApiData } from "@/features/api/use-api-data";
import { usePagedList } from "@/features/api/use-paged-list";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";
import { CourseNotebook } from "@/features/records/course-notebook";
import { ItemFilter } from "@/features/records/item-filter";
import book from "@/features/records/notebook.module.css";
import { notebookText } from "@/features/records/notebook-texts";
import { NotebookTabs } from "@/features/records/notebook-tabs";
import { RecordTime } from "@/features/records/record-time";
import { SearchBox } from "@/features/records/search-box";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { useUndo } from "@/features/undo/undo-provider";
import { MistakeSheet } from "./mistake-sheet";
import { NEW_PATH, readErrorLogDraft, type ErrorLogSummary } from "./error-log-data";

type LogDraft = NonNullable<ReturnType<typeof readErrorLogDraft>>;

export function ErrorLogList() {
  const { locale, t } = usePreferences();
  const { undoneCount } = useUndo();
  const drafts = useDrafts();
  const params = useSearchParams();
  const [q, tag, itemId] = [params.get("q") ?? "", params.get("tag"), params.get("itemId")];
  const query = new URLSearchParams(
    Object.entries({ q: q.trim(), tag, itemId }).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
  const [count, setCount] = useState<number | null>(null);
  // Sổ tay ở trên hiện xong mới cuộn về chỗ cũ, cuộn sớm thì nó đẩy danh sách đi mất.
  const [isBookSettled, setIsBookSettled] = useState(false);
  const settle = useCallback(() => setIsBookSettled(true), []);
  const { firstCount, setQuery } = useListPlace("/error-logs", isBookSettled ? count : null);
  const { items, hasMore, problem, busy, reload, loadMore } = usePagedList<ErrorLogSummary>(
    "error-logs",
    query,
    firstCount,
    undoneCount,
  );
  const { data: usedTags } = useApiData<{ items: { name: string }[] }>("tags?limit=10");
  const [unsaved, setUnsaved] = useState<LogDraft[]>([]);
  if (items && items.length !== count) setCount(items.length);

  useEffect(() => {
    void drafts.list().then((list) => setUnsaved(list.map(readErrorLogDraft).filter((draft) => draft !== null)));
  }, [drafts, items]);
  const unfinished = unsaved.filter((draft) => draft.id === null);

  return (
    <div className={book.page}>
      <title>{t("errorLogs.pageTitle")}</title>
      <SceneHead scene="notebook">
        <NotebookTabs current="error-logs" />
        <h1>{t("errorLogs.heading")}</h1>
        <p>{t("errorLogs.intro")}</p>
      </SceneHead>
      <CourseNotebook onPick={(course) => setQuery({ course })} onSettled={settle}>
        {({ mistakes }, course) => <MistakeSheet mistakes={mistakes} course={course} />}
      </CourseNotebook>
      <section className={`records ${book.own}`} aria-labelledby="own-title">
        <div className={book.ownHead}>
          <h2 id="own-title">{notebookText(locale, "ownLogs")}</h2>
          <Link className={book.secondary} href={NEW_PATH}>
            {t("errorLogs.add")}
          </Link>
        </div>
        {/* Chưa có lỗi nào thì không có gì để tìm. */}
        {(items?.length !== 0 || query !== "") && (
          <div className="records-tools">
            <SearchBox label={t("errorLogs.search")} value={q} onSearch={(text) => setQuery({ q: text })} />
            <ItemFilter
              itemId={itemId}
              describe={(name) => t("errorLogs.onlyItem", { name })}
              onChange={(id) => setQuery({ itemId: id })}
            />
            {tag ? (
              <p>
                {t("errorLogs.onlyTag", { tag })}{" "}
                <button type="button" className="text-link" onClick={() => setQuery({ tag: null })}>
                  {t("errorLogs.clearTag")}
                </button>
              </p>
            ) : (
              usedTags &&
              usedTags.items.length > 0 && (
                <div className="tags" role="group" aria-label={t("errorLogs.filterByTag")}>
                  {usedTags.items.map(({ name }) => (
                    <button key={name} type="button" onClick={() => setQuery({ tag: name })}>
                      {name}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        )}
        {unfinished.length > 0 && (
          <section className="unfinished" aria-labelledby="unfinished-title">
            <h2 id="unfinished-title">{t("errorLogs.unfinished")}</h2>
            <ul>
              {unfinished.map(({ itemId: draftItem, content }) => (
                <li key={draftItem ?? ""}>
                  <Link href={draftItem ? `${NEW_PATH}?itemId=${encodeURIComponent(draftItem)}` : NEW_PATH}>
                    {content.symptom.trim() || t("errorLog.symptomEmpty")}
                  </Link>
                  {content.itemTitle && <p className="note">{content.itemTitle}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {problem && <ProblemMessage problem={problem} onReload={reload} />}
        {!items && !problem && (
          <div className="roadmap-loading" role="status">
            <span className="visually-hidden">{t("errorLogs.loading")}</span>
          </div>
        )}
        {items && items.length > 0 && (
          <ul aria-busy={busy}>
            {items.map((log) => (
              <li key={log.id}>
                <Link href={`/error-logs/${log.id}`}>{log.symptom}</Link>
                <p className="note">
                  {unsaved.some((draft) => draft.id === log.id) && <strong>{t("notes.hasDraft")}</strong>}
                  {log.itemTitle && <span>{log.itemTitle}</span>}
                  {log.tags.length > 0 && <span>{log.tags.join(", ")}</span>}
                  <RecordTime iso={log.updatedAt} />
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="records-empty" role="status">
          {items?.length === 0 && !busy && t(query ? "errorLogs.noMatch" : "errorLogs.empty")}
        </p>
        {hasMore && (
          <button type="button" className="text-link" aria-disabled={busy} onClick={loadMore}>
            {t("notes.more")}
          </button>
        )}
      </section>
    </div>
  );
}
