"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { callApi } from "@/features/api/api-client";
import type { ErrorLogSummary } from "@/features/error-logs/error-log-data";
import type { NoteSummary } from "@/features/notes/note-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { buildQuickActions, filterHits, type SearchGroup, type SearchHit } from "./search-data";
import styles from "./command-palette.module.css";
import { searchText } from "./search-texts";

const GROUP_ORDER: readonly SearchGroup[] = ["actions", "roadmaps", "notes", "errors"];
const GROUP_LABELS: Record<SearchGroup, Parameters<typeof searchText>[1]> = {
  actions: "groupActions",
  roadmaps: "groupRoadmaps",
  notes: "groupNotes",
  errors: "groupErrors",
};

export function CommandPalette() {
  const { locale } = usePreferences();
  const router = useRouter();
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [roadmaps, setRoadmaps] = useState<SearchHit[]>([]);
  const [remoteHits, setRemoteHits] = useState<SearchHit[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const roadmapsLoadedRef = useRef(false);
  const searchSeqRef = useRef(0);
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setRemoteHits([]);
    setLoadingRemote(false);
    setActiveIndex(0);
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev && prev.isConnected) requestAnimationFrame(() => prev.focus());
  }, []);

  const openPalette = useCallback(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
    setActiveIndex(0);
  }, []);

  useEffect(() => {
    function onGlobalKeyDown(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) close();
        else openPalette();
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [open, openPalette, close]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    if (roadmapsLoadedRef.current) return;
    const controller = new AbortController();
    void callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", localeRef.current, undefined, {
      signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted || !result.ok) return;
      roadmapsLoadedRef.current = true;
      setRoadmaps(
        result.data.items.map((item) => ({
          id: `roadmap-${item.id}`,
          group: "roadmaps",
          title: item.title,
          subtitle: item.percent === null ? undefined : `${item.percent}%`,
          href: `/roadmaps/${item.id}`,
        })),
      );
    });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    const controller = new AbortController();
    const seq = ++searchSeqRef.current;
    const timer = setTimeout(() => {
      setLoadingRemote(true);
      const encoded = encodeURIComponent(trimmed);
      void Promise.all([
        callApi<{ items: NoteSummary[] }>("GET", `notes?q=${encoded}&limit=5`, localeRef.current, undefined, {
          signal: controller.signal,
        }),
        callApi<{ items: ErrorLogSummary[] }>("GET", `error-logs?q=${encoded}&limit=5`, localeRef.current, undefined, {
          signal: controller.signal,
        }),
      ]).then(([notesResult, errorsResult]) => {
        if (controller.signal.aborted || seq !== searchSeqRef.current) return;
        const hits: SearchHit[] = [];
        if (notesResult.ok) {
          for (const note of notesResult.data.items) {
            hits.push({
              id: `note-${note.id}`,
              group: "notes",
              title: note.displayTitle || searchText(localeRef.current, "untitledNote"),
              subtitle: note.itemTitle ?? undefined,
              href: `/notes/${note.id}`,
            });
          }
        }
        if (errorsResult.ok) {
          for (const err of errorsResult.data.items) {
            hits.push({
              id: `error-${err.id}`,
              group: "errors",
              title: err.symptom,
              subtitle: err.tags.length > 0 ? err.tags.map((tag) => `#${tag}`).join(" ") : err.itemTitle ?? undefined,
              href: `/error-logs/${err.id}`,
            });
          }
        }
        setRemoteHits(hits);
        setLoadingRemote(false);
        setActiveIndex(0);
      });
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const flatHits = useMemo(() => {
    const actions = filterHits(buildQuickActions(locale), query);
    const matchingRoadmaps = filterHits(roadmaps, query).slice(0, 5);
    const activeRemote = query.trim() ? remoteHits : [];
    const byGroup: Record<SearchGroup, SearchHit[]> = {
      actions: query.trim() ? actions.slice(0, 4) : actions,
      roadmaps: matchingRoadmaps,
      notes: activeRemote.filter((hit) => hit.group === "notes"),
      errors: activeRemote.filter((hit) => hit.group === "errors"),
    };
    return GROUP_ORDER.flatMap((group) => byGroup[group]);
  }, [locale, query, roadmaps, remoteHits]);

  const safeActive = flatHits.length === 0 ? -1 : Math.min(activeIndex, flatHits.length - 1);

  const navigate = useCallback(
    (hit: SearchHit) => {
      close();
      router.push(hit.href);
    },
    [close, router],
  );

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown" && flatHits.length > 0) {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % flatHits.length);
      return;
    }
    if (event.key === "ArrowUp" && flatHits.length > 0) {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + flatHits.length) % flatHits.length);
      return;
    }
    if (event.key === "Enter" && safeActive >= 0 && flatHits[safeActive]) {
      event.preventDefault();
      navigate(flatHits[safeActive]);
    }
  }

  return (
    <aside aria-label={searchText(locale, "trigger")}>
      <button
        type="button"
        className={styles.trigger}
        onClick={openPalette}
      >
        <span>{searchText(locale, "trigger")}</span>
        <kbd className={styles.kbd}>Ctrl K</kbd>
      </button>
      {open && (
        <div
          className={styles.backdrop}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={searchText(locale, "dialogLabel")}>
            <div className={styles.inputRow}>
              <input
                ref={inputRef}
                type="search"
                className={styles.input}
                role="combobox"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-activedescendant={safeActive >= 0 && flatHits[safeActive] ? `${listboxId}-${safeActive}` : undefined}
                aria-autocomplete="list"
                autoComplete="off"
                placeholder={searchText(locale, "placeholder")}
                value={query}
                onChange={(event) => {
                  const next = event.target.value;
                  setQuery(next);
                  setActiveIndex(0);
                  if (!next.trim()) {
                    setRemoteHits([]);
                    setLoadingRemote(false);
                  }
                }}
                onKeyDown={onInputKeyDown}
              />
              <button type="button" className={styles.closeBtn} onClick={close}>
                {searchText(locale, "close")}
              </button>
            </div>
            <div id={listboxId} role="listbox" aria-label={searchText(locale, "dialogLabel")} className={styles.results}>
              {flatHits.length === 0 && !loadingRemote && (
                <p className={styles.status}>{searchText(locale, "empty")}</p>
              )}
              {GROUP_ORDER.map((group) => {
                const items = flatHits
                  .map((hit, index) => ({ hit, index }))
                  .filter(({ hit }) => hit.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} role="group" aria-label={searchText(locale, GROUP_LABELS[group])}>
                    <div className={styles.groupTitle}>{searchText(locale, GROUP_LABELS[group])}</div>
                    {items.map(({ hit, index }) => (
                      <div
                        key={hit.id}
                        id={`${listboxId}-${index}`}
                        role="option"
                        aria-selected={index === safeActive}
                        className={styles.option}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => navigate(hit)}
                      >
                        <span className={styles.optionTitle}>{hit.title}</span>
                        {hit.subtitle && <span className={styles.optionSub}>{hit.subtitle}</span>}
                      </div>
                    ))}
                  </div>
                );
              })}
              {loadingRemote && <p className={styles.status}>{searchText(locale, "searching")}</p>}
            </div>
            <div className={styles.footer} aria-hidden="true">
              <span>{searchText(locale, "hintMove")}</span>
              <span>{searchText(locale, "hintOpen")}</span>
              <span>{searchText(locale, "hintClose")}</span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
