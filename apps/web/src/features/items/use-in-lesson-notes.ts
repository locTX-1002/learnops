"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { fetchLessonRecordsInfo, mergeLessonRecords, type EnrichedInfo } from "./in-lesson-enrich";
import {
  EMPTY_SLIP_DRAFT,
  hasSlipDraftContent,
  isLessonSlipDraft,
  lessonSlipDraftKey,
  recordKey,
  type LessonRecord,
  type LessonSlipDraft,
  type SlipKind,
} from "./in-lesson-types";
import { extractSnippet, formatQuotedMarkdown, matchQuoteToBlock, type MarkdownBlock } from "./lesson-blocks";
import { prefersInstantScroll } from "./lesson-toc";

interface OpenSlipOptions {
  kind?: SlipKind;
  blockId?: string | null;
  quote?: string;
  trigger?: HTMLElement | null;
}

const FOLD_DURATION_MS = 240;
const TOAST_DURATION_MS = 3500;

export function useInLessonNotes({
  itemId,
  blocks,
  itemNotes,
  itemErrorLogs,
}: {
  itemId: string;
  blocks: readonly MarkdownBlock[];
  itemNotes: readonly { id: string; displayTitle: string }[];
  itemErrorLogs: readonly { id: string; symptom: string }[];
}) {
  const { t, locale } = usePreferences();
  const drafts = useDrafts();
  const draftKey = lessonSlipDraftKey(itemId);

  const [draft, setDraft] = useState<LessonSlipDraft>(EMPTY_SLIP_DRAFT);
  const [slipOpen, setSlipOpen] = useState(false);
  const [folding, setFolding] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [sessionRecords, setSessionRecords] = useState<LessonRecord[]>([]);
  const [sessionAnchors, setSessionAnchors] = useState<Record<string, string | null>>({});
  const [enriched, setEnriched] = useState<Record<string, EnrichedInfo>>({});
  const draftRef = useRef<LessonSlipDraft>(EMPTY_SLIP_DRAFT);
  const savingRef = useRef(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const foldTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);

  const persistDraft = useCallback(
    (next: LessonSlipDraft) => {
      draftRef.current = next;
      setDraft(next);
      if (hasSlipDraftContent(next)) void drafts.put(draftKey, next, 0);
      else void drafts.remove(draftKey);
    },
    [draftKey, drafts],
  );

  useEffect(() => {
    let active = true;
    hydratedRef.current = false;
    void drafts.get(draftKey).then((stored) => {
      if (!active || hydratedRef.current) return;
      hydratedRef.current = true;
      // Người học có thể mở phiếu và gõ trước khi nháp cũ tải xong: chữ đang gõ được giữ, nháp cũ chỉ điền vào chỗ trống.
      if (!stored || !isLessonSlipDraft(stored.content) || hasSlipDraftContent(draftRef.current)) return;
      persistDraft(draftRef.current.blockId === null ? stored.content : { ...stored.content, blockId: draftRef.current.blockId });
    });
    return () => {
      active = false;
    };
  }, [draftKey, drafts, persistDraft]);

  useEffect(() => {
    if (itemNotes.length === 0 && itemErrorLogs.length === 0) return;
    const controller = new AbortController();
    void fetchLessonRecordsInfo({ itemId, noteIds: itemNotes.map((n) => n.id), errorIds: itemErrorLogs.map((e) => e.id), locale, signal: controller.signal }).then((updates) => {
      if (!controller.signal.aborted && Object.keys(updates).length > 0) setEnriched((prev) => ({ ...prev, ...updates }));
    });
    return () => controller.abort();
  }, [itemId, itemNotes, itemErrorLogs, locale]);
  useEffect(() => () => {
    if (foldTimerRef.current !== null) window.clearTimeout(foldTimerRef.current);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const records = useMemo<LessonRecord[]>(
    () => mergeLessonRecords({ sessionRecords, sessionAnchors, itemNotes, itemErrorLogs, enriched, blocks, blankTitle: t("notes.blank") }),
    [blocks, enriched, itemErrorLogs, itemNotes, sessionAnchors, sessionRecords, t],
  );

  const byBlock = useMemo(() => {
    const map = new Map<string, LessonRecord[]>();
    for (const rec of records) {
      if (!rec.blockId) continue;
      const list = map.get(rec.blockId) ?? [];
      list.push(rec);
      map.set(rec.blockId, list);
    }
    return map;
  }, [records]);

  const allNotes = useMemo(() => records.filter((r) => r.kind === "note").map((r) => ({ id: r.id, displayTitle: r.title })), [records]);
  const allErrorLogs = useMemo(() => records.filter((r) => r.kind === "error").map((r) => ({ id: r.id, symptom: r.title })), [records]);

  const restoreFocus = useCallback(() => {
    if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
  }, []);

  const openSlip = useCallback(
    (options: OpenSlipOptions = {}) => {
      if (foldTimerRef.current !== null) {
        window.clearTimeout(foldTimerRef.current);
        foldTimerRef.current = null;
      }
      if (options.trigger) triggerRef.current = options.trigger;
      else if (document.activeElement instanceof HTMLElement) triggerRef.current = document.activeElement;
      const current = draftRef.current;
      persistDraft({ ...current, kind: options.kind ?? current.kind, blockId: options.blockId !== undefined ? options.blockId : current.blockId, quote: options.quote !== undefined ? options.quote : current.quote });
      setDrawerOpen(false);
      setFolding(false);
      setValidationError(null);
      setSaveError(null);
      setSlipOpen(true);
    },
    [persistDraft],
  );

  const closeSlip = useCallback(() => {
    setSlipOpen(false);
    setFolding(false);
    setValidationError(null);
    setSaveError(null);
    window.requestAnimationFrame(() => restoreFocus());
  }, [restoreFocus]);

  const updateDraft = useCallback(
    (patch: Partial<LessonSlipDraft>) => {
      setValidationError(null);
      setSaveError(null);
      persistDraft({ ...draftRef.current, ...patch });
    },
    [persistDraft],
  );

  const save = useCallback(async () => {
    if (savingRef.current) return;
    const current = draftRef.current;
    setValidationError(null);
    setSaveError(null);
    if (current.kind === "note" && !current.noteText.trim()) return setValidationError(t("inLesson.noteRequired"));
    if (current.kind === "error" && !current.symptom.trim()) return setValidationError(t("inLesson.errorSymptomRequired"));

    savingRef.current = true;
    setSaving(true);
    try {
      const cleanQuote = current.quote.trim();
      const matchedBlock = current.blockId ?? (cleanQuote ? matchQuoteToBlock(cleanQuote, blocks) : null);
      const isNote = current.kind === "note";
      const result = isNote
        ? await callApi<{ id: string }>("POST", "notes", locale, { title: null, contentMd: formatQuotedMarkdown(cleanQuote, current.noteText), itemId })
        : await callApi<{ id: string }>("POST", "error-logs", locale, { symptom: current.symptom.trim(), rootCauseMd: cleanQuote ? formatQuotedMarkdown(cleanQuote, "") : null, fixMd: current.fix.trim() || null, tags: [], itemId });
      if (!result.ok) {
        const msg = t(problemKey(result.problem), problemParams(result.problem, locale, t("error.later")));
        setSaveError(`${msg} ${t("inLesson.saveErrorKeepText")}`);
        return;
      }
      const newRec: LessonRecord = isNote
        ? { id: result.data.id, kind: "note", title: extractSnippet(current.noteText, 80) || t("notes.blank"), preview: extractSnippet(current.noteText), quote: cleanQuote, blockId: matchedBlock }
        : { id: result.data.id, kind: "error", title: current.symptom.trim(), preview: extractSnippet(current.fix.trim() || cleanQuote || ""), quote: cleanQuote, blockId: matchedBlock };
      setSessionRecords((prev) => [newRec, ...prev]);
      setSessionAnchors((prev) => ({ ...prev, [recordKey(newRec.kind, newRec.id)]: matchedBlock }));
      persistDraft(isNote ? { ...current, noteText: "", quote: "", blockId: null } : { ...current, symptom: "", fix: "", quote: "", blockId: null });

      const finish = () => {
        setSlipOpen(false);
        setFolding(false);
        setStatusMessage(t("inLesson.savedStatus"));
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setStatusMessage(null), TOAST_DURATION_MS);
        window.requestAnimationFrame(() => restoreFocus());
      };
      if (prefersInstantScroll()) finish();
      else {
        setFolding(true);
        foldTimerRef.current = window.setTimeout(finish, FOLD_DURATION_MS);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [blocks, itemId, locale, persistDraft, restoreFocus, t]);

  const restoreDrawerFocus = useCallback(() => {
    document.querySelector<HTMLButtonElement>("[data-notebook-trigger]")?.focus({ preventScroll: true });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    window.requestAnimationFrame(() => restoreDrawerFocus());
  }, [restoreDrawerFocus]);

  useEffect(() => {
    if (!slipOpen && !drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (slipOpen) closeSlip();
      else closeDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, closeSlip, drawerOpen, slipOpen]);

  return {
    draft, slipOpen, folding, drawerOpen, setDrawerOpen, closeDrawer, saving,
    validationError, saveError, statusMessage, records, byBlock, allNotes, allErrorLogs,
    openSlip, closeSlip, updateDraft, save,
  };
}
