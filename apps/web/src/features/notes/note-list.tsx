"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useListPlace } from "@/features/api/list-place";
import { useApiData } from "@/features/api/use-api-data";
import { usePagedList } from "@/features/api/use-paged-list";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { ItemPicker } from "@/features/items/item-picker";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { useUndo } from "@/features/undo/undo-provider";
import { noteDraftKey, type NoteSummary } from "./note-data";
import { useCreateNote } from "./use-create-note";

const SEARCH_AFTER_MS = 300;
const MAX_SEARCH_LENGTH = 200;

export function NoteList() {
  const { t, locale } = usePreferences();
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
  const [picking, setPicking] = useState(false);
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
      <div className="records-head">
        <h1>{t("notes.heading")}</h1>
        {newNote}
      </div>
      {createProblem && <ProblemMessage problem={createProblem} />}
      <div className="records-tools">
        <SearchBox value={q} onSearch={(text) => setQuery({ q: text })} />
        {itemId ? (
          <ItemFilter key={itemId} itemId={itemId} onClear={() => setQuery({ itemId: null })} />
        ) : (
          <button type="button" className="text-link" onClick={() => setPicking(true)}>
            {t("notes.filterByItem")}
          </button>
        )}
      </div>
      {picking && (
        <ItemPicker
          title={t("notes.filterByItem")}
          submitLabel={t("notes.filter")}
          onPick={(item) => {
            setPicking(false);
            setQuery({ itemId: item.id });
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {problem && <ProblemMessage problem={problem} onReload={reload} />}
      {!items && !problem && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("notes.loading")}</span>
        </div>
      )}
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
                <time dateTime={note.updatedAt}>{formatTime(note.updatedAt, locale)}</time>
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

const formatTime = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/** Ô tự giữ chữ đang gõ. Địa chỉ trang chỉ ghi vào ô khi đổi từ nơi khác, ví dụ bấm Quay lại. */
function SearchBox({ value, onSearch }: { value: string; onSearch: (text: string) => void }) {
  const { t } = usePreferences();
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (value !== sent.current && input.current) input.current.value = value;
    sent.current = value;
  }, [value]);
  useEffect(() => {
    // Người dùng có thể gõ trước khi trang chạy xong, lúc đó onChange chưa nghe được.
    if (input.current!.value.trim() !== sent.current) timer.current = setTimeout(() => input.current?.form?.requestSubmit());
    return () => clearTimeout(timer.current);
  }, []);

  function search() {
    clearTimeout(timer.current);
    const text = input.current!.value.trim();
    if (text === sent.current) return;
    sent.current = text;
    onSearch(text);
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        search();
      }}
    >
      <label htmlFor="note-search">{t("notes.search")}</label>
      <input
        ref={input}
        id="note-search"
        type="search"
        autoComplete="off"
        maxLength={MAX_SEARCH_LENGTH}
        defaultValue={value}
        onChange={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(search, SEARCH_AFTER_MS);
        }}
      />
    </form>
  );
}

function ItemFilter({ itemId, onClear }: { itemId: string; onClear: () => void }) {
  const { t } = usePreferences();
  const { data, problem } = useApiData<{ title: string }>(`items/${encodeURIComponent(itemId)}`);
  return (
    <p>
      {problem ? t("notes.itemGone") : data && t("notes.onlyItem", { name: data.title })}{" "}
      <button type="button" className="text-link" onClick={onClear}>
        {t("notes.clearFilter")}
      </button>
    </p>
  );
}
