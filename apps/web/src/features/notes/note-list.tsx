"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useListPlace } from "@/features/api/list-place";
import { usePagedList } from "@/features/api/use-paged-list";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ItemFilter } from "@/features/records/item-filter";
import { NotebookTabs } from "@/features/records/notebook-tabs";
import { RecordTime } from "@/features/records/record-time";
import { RecordsIntro } from "@/features/records/records-intro";
import { SearchBox } from "@/features/records/search-box";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { NotesListSkeleton } from "@/features/shell/page-skeleton";
import { useUndo } from "@/features/undo/undo-provider";
import { noteDraftKey, type NoteSummary } from "./note-data";
import { NoteImportButton } from "./note-import-button";
import styles from "./note-io.module.css";
import { useCreateNote } from "./use-create-note";

export function NoteList() {
  const { t } = usePreferences();
  const { undoneCount } = useUndo();
  const drafts = useDrafts();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const itemId = params.get("itemId");
  const [count, setCount] = useState<number | null>(null);
  const { firstCount, setQuery } = useListPlace("/notes", count);
  const { items, hasMore, problem, busy, reload, loadMore } = usePagedList<NoteSummary>(
    "notes",
    toQuery(q, itemId).toString(),
    firstCount,
    undoneCount,
  );
  const { create, busy: creating, problem: createProblem } = useCreateNote();
  const [importError, setImportError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  if (items && items.length !== count) setCount(items.length);

  useEffect(() => {
    void drafts.list().then((list) => setUnsaved(new Set(list.map((draft) => draft.key))));
  }, [drafts, items]);

  const filtered = q.trim() !== "" || itemId !== null;
  const newNote = (
    <button type="button" className="button" aria-disabled={creating} aria-busy={creating} onClick={() => create(null)}>
      {t("notes.add")}
    </button>
  );

  return (
    <div className="records">
      <title>{t("notes.pageTitle")}</title>
      <NotebookTabs current="notes" />
      <div className="records-head">
        <h1>{t("notes.heading")}</h1>
        <div className={styles.headActions}>
          <NoteImportButton itemId={itemId} onError={setImportError} />
          {newNote}
        </div>
      </div>
      {importError && (
        <p role="alert" className={styles.ioError}>
          {importError}
        </p>
      )}
      {createProblem && <ProblemMessage problem={createProblem} />}
      <RecordsIntro
        intro="notes.intro"
        example="notes.example"
        showExample={items?.length === 0 && !filtered}
      />
      <div className="records-tools">
        <SearchBox label={t("notes.search")} value={q} onSearch={(text) => setQuery({ q: text })} />
        <ItemFilter
          itemId={itemId}
          describe={(name) => t("notes.onlyItem", { name })}
          onChange={(id) => setQuery({ itemId: id })}
        />
      </div>
      {problem && <ProblemMessage problem={problem} onReload={reload} />}
      {!items && !problem && <NotesListSkeleton label={t("notes.loading")} showHeader={false} />}
      {items && items.length > 0 && (
        <ul aria-busy={busy}>
          {items.map((note) => (
            <li key={note.id}>
              <Link href={`/notes/${note.id}`} data-untitled={!note.hasTitle}>
                {note.displayTitle || t("notes.blank")}
              </Link>
              {note.excerpt && <p>{note.excerpt}</p>}
              <p className="note">
                {unsaved.has(noteDraftKey(note.id)) && <strong>{t("notes.hasDraft")}</strong>}
                {note.itemTitle && <span>{note.itemTitle}</span>}
                <RecordTime iso={note.updatedAt} />
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="records-empty" role="status">
        {items?.length === 0 && !busy && t(filtered ? "notes.noMatch" : "notes.empty")}
      </p>
      {hasMore && (
        <button type="button" className="text-link" aria-disabled={busy} onClick={loadMore}>
          {t("notes.more")}
        </button>
      )}
    </div>
  );
}

function toQuery(q: string, itemId: string | null) {
  const query = new URLSearchParams();
  if (q.trim()) query.set("q", q.trim());
  if (itemId) query.set("itemId", itemId);
  return query;
}
