"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { callApi } from "@/features/api/api-client";
import type { ErrorLogSummary } from "@/features/error-logs/error-log-data";
import type { NoteSummary } from "@/features/notes/note-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { saveToAccount } from "@/features/preferences/save-to-account";
import type { RoadmapDetail, RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { buildLessonHits, buildPracticeHits, buildPreferenceCommands, buildQuickActions, filterHits, type SearchGroup, type SearchHit } from "./search-data";
import styles from "./command-palette.module.css";
import { searchText } from "./search-texts";

const GROUP_ORDER: readonly SearchGroup[] = ["actions", "commands", "roadmaps", "lessons", "practice", "notes", "errors"];
const GROUP_LABELS: Record<SearchGroup, Parameters<typeof searchText>[1]> = {
  actions: "groupActions",
  commands: "groupCommands",
  roadmaps: "groupRoadmaps",
  lessons: "groupLessons",
  practice: "groupPractice",
  notes: "groupNotes",
  errors: "groupErrors",
};

export function CommandPalette() {
  const { locale, isDark, setLocale, setTheme } = usePreferences();
  const router = useRouter();
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [roadmaps, setRoadmaps] = useState<SearchHit[]>([]);
  const [lessons, setLessons] = useState<SearchHit[]>([]);
  /** Kết quả nhớ kèm từ khóa của nó: từ khóa khác thì không dùng, để Enter không mở nhầm kết quả cũ. */
  const [remote, setRemote] = useState<{ query: string; hits: SearchHit[]; failed: boolean } | null>(null);
  const [roadmapsFailed, setRoadmapsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const close = useCallback(() => {
    // Đóng hộp trước khi gỡ khỏi trang, để trình duyệt tự trả con trỏ về nút đã mở.
    dialogRef.current?.close();
    setOpen(false);
    setQuery("");
    setRemote(null);
    setActiveIndex(0);
  }, []);

  const openPalette = useCallback(() => {
    // Đang có hộp thoại khác hỏi người dùng thì không chen lên trên.
    if (document.querySelector("dialog[open]")) return;
    setOpen(true);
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
    if (open) dialogRef.current!.showModal();
  }, [open]);

  // Tải lại mỗi lần mở, vì khóa có thể vừa được thêm, đổi tên hoặc xóa.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", localeRef.current, undefined, {
      signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted) return;
      setRoadmapsFailed(!result.ok);
      if (!result.ok) return;
      setRoadmaps(
        result.data.items.map((item) => ({
          id: `roadmap-${item.id}`,
          group: "roadmaps",
          title: item.title,
          subtitle: item.percent === null ? undefined : `${item.percent}%`,
          href: `/roadmaps/${item.id}`,
        })),
      );
      // Chỉ tìm bài trong các khóa đang học: nhiều nhất ba khóa, nên tải sẵn được.
      const studying = result.data.items.filter((item) => item.status === "studying").slice(0, 3);
      void Promise.all(
        studying.map(({ id }) =>
          callApi<RoadmapDetail>("GET", `roadmaps/${id}`, localeRef.current, undefined, { signal: controller.signal }),
        ),
      ).then((details) => {
        if (controller.signal.aborted) return;
        setLessons(details.flatMap((detail) => (detail.ok ? buildLessonHits(detail.data) : [])));
        if (details.some((detail) => !detail.ok)) setRoadmapsFailed(true);
      });
    });
    return () => controller.abort();
  }, [open, attempt]);

  const trimmed = query.trim();
  useEffect(() => {
    if (!open || !trimmed) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const search = new URLSearchParams({ q: trimmed, limit: "5" });
      const options = { signal: controller.signal };
      void Promise.all([
        callApi<{ items: NoteSummary[] }>("GET", `notes?${search}`, localeRef.current, undefined, options),
        callApi<{ items: ErrorLogSummary[] }>("GET", `error-logs?${search}`, localeRef.current, undefined, options),
      ]).then(([notes, errors]) => {
        if (controller.signal.aborted) return;
        const hits: SearchHit[] = [];
        for (const note of notes.ok ? notes.data.items : []) {
          hits.push({
            id: `note-${note.id}`,
            group: "notes",
            title: note.displayTitle || searchText(localeRef.current, "untitledNote"),
            subtitle: note.itemTitle ?? undefined,
            href: `/notes/${note.id}`,
          });
        }
        for (const err of errors.ok ? errors.data.items : []) {
          hits.push({
            id: `error-${err.id}`,
            group: "errors",
            title: err.symptom,
            subtitle: err.tags.length > 0 ? err.tags.map((tag) => `#${tag}`).join(" ") : (err.itemTitle ?? undefined),
            href: `/error-logs/${err.id}`,
          });
        }
        setRemote({ query: trimmed, hits, failed: !notes.ok || !errors.ok });
      });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmed, attempt]);

  const answered = remote?.query === trimmed ? remote : null;
  const loadingRemote = trimmed !== "" && !answered;
  const failed = roadmapsFailed || (answered?.failed ?? false);

  const flatHits = useMemo(() => {
    const actions = filterHits(buildQuickActions(locale), query);
    const commands = filterHits(buildPreferenceCommands(locale, isDark), query);
    const matchingRoadmaps = filterHits(roadmaps, query).slice(0, 5);
    const activeRemote = answered?.hits ?? [];
    const byGroup: Record<SearchGroup, SearchHit[]> = {
      actions: query.trim() ? actions.slice(0, 4) : actions,
      commands,
      roadmaps: matchingRoadmaps,
      lessons: query.trim() ? filterHits(lessons, query).slice(0, 6) : [],
      practice: query.trim() ? filterHits(buildPracticeHits(locale), query) : [],
      notes: activeRemote.filter((hit) => hit.group === "notes"),
      errors: activeRemote.filter((hit) => hit.group === "errors"),
    };
    return GROUP_ORDER.flatMap((group) => byGroup[group]);
  }, [locale, isDark, query, roadmaps, lessons, answered]);

  const safeActive = flatHits.length === 0 ? -1 : Math.min(activeIndex, flatHits.length - 1);

  const navigate = useCallback(
    (hit: SearchHit) => {
      close();
      if (hit.command === "toggle-theme") {
        const nextTheme = isDark ? "light" : "dark";
        setTheme(nextTheme);
        saveToAccount({ uiTheme: nextTheme });
        return;
      }
      if (hit.command === "toggle-locale") {
        const nextLocale = locale === "vi" ? "en" : "vi";
        setLocale(nextLocale);
        saveToAccount({ uiLanguage: nextLocale });
        return;
      }
      router.push(hit.href);
    },
    [close, router, isDark, locale, setTheme, setLocale],
  );

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
    <>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        onClick={openPalette}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
        <span className={styles.triggerText}>{searchText(locale, "trigger")}</span>
        <kbd className={styles.kbd}>Ctrl K</kbd>
      </button>
      {open && (
        <dialog
          ref={dialogRef}
          className={styles.dialog}
          aria-label={searchText(locale, "dialogLabel")}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className={styles.panel}>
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
                }}
                onKeyDown={onInputKeyDown}
              />
              <button type="button" className={styles.closeBtn} onClick={close}>
                {searchText(locale, "close")}
              </button>
            </div>
            <div id={listboxId} role="listbox" aria-label={searchText(locale, "dialogLabel")} className={styles.results}>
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
            </div>
            <div role="status">
              {loadingRemote && <p className={styles.status}>{searchText(locale, "searching")}</p>}
              {!loadingRemote && failed && <p className={styles.status}>{searchText(locale, "failed")}</p>}
              {!loadingRemote && !failed && flatHits.length === 0 && (
                <p className={styles.status}>{searchText(locale, "empty")}</p>
              )}
            </div>
            {!loadingRemote && failed && (
              <button
                type="button"
                className={styles.retry}
                onClick={() => {
                  setRemote(null);
                  setRoadmapsFailed(false);
                  setAttempt((count) => count + 1);
                  inputRef.current?.focus();
                }}
              >
                {searchText(locale, "retry")}
              </button>
            )}
            <div className={styles.footer} aria-hidden="true">
              <span>{searchText(locale, "hintMove")}</span>
              <span>{searchText(locale, "hintOpen")}</span>
              <span>{searchText(locale, "hintClose")}</span>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
