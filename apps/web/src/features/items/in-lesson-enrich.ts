import { recordKey, type LessonRecord } from "./in-lesson-types";
import { extractLeadingQuote, extractSnippet, matchQuoteToBlock, type MarkdownBlock } from "./lesson-blocks";

export interface EnrichedInfo {
  title?: string;
  preview?: string;
  quote?: string;
}

const ENRICH_CONCURRENCY = 4;

async function fetchJsonQuiet<T>(url: string, locale: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { "accept-language": locale }, signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function runPool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const next = items[cursor++]!;
      await work(next);
    }
  });
  await Promise.all(workers);
}

/** Đọc thêm nội dung để ghép câu trích "> ..." vào đúng đoạn và lấy vài chữ đầu cho Sổ bài này. */
export async function fetchLessonRecordsInfo({
  itemId,
  noteIds,
  errorIds,
  locale,
  signal,
}: {
  itemId: string;
  noteIds: readonly string[];
  errorIds: readonly string[];
  locale: string;
  signal: AbortSignal;
}): Promise<Record<string, EnrichedInfo>> {
  const updates: Record<string, EnrichedInfo> = {};

  if (noteIds.length > 0) {
    const list = await fetchJsonQuiet<{ items?: { id: string; displayTitle: string; excerpt?: string }[] }>(
      `/bff/api/notes?itemId=${encodeURIComponent(itemId)}&limit=20`,
      locale,
      signal,
    );
    for (const item of list?.items ?? []) {
      updates[recordKey("note", item.id)] = {
        title: item.displayTitle,
        preview: item.excerpt ? extractSnippet(item.excerpt) : "",
      };
    }
    await runPool(noteIds, ENRICH_CONCURRENCY, async (id) => {
      const detail = await fetchJsonQuiet<{ title?: string | null; contentMd?: string }>(
        `/bff/api/notes/${encodeURIComponent(id)}`,
        locale,
        signal,
      );
      if (!detail || typeof detail.contentMd !== "string") return;
      const parsed = extractLeadingQuote(detail.contentMd);
      const body = parsed ? parsed.body : detail.contentMd;
      const key = recordKey("note", id);
      const titleFromBody = !detail.title && parsed && body ? extractSnippet(body, 80) : undefined;
      updates[key] = {
        ...updates[key],
        title: titleFromBody || updates[key]?.title,
        quote: parsed?.quote ?? "",
        preview: extractSnippet(body || parsed?.quote || detail.title || ""),
      };
    });
  }

  if (errorIds.length > 0) {
    await runPool(errorIds, ENRICH_CONCURRENCY, async (id) => {
      const detail = await fetchJsonQuiet<{ symptom?: string; rootCauseMd?: string | null; fixMd?: string | null }>(
        `/bff/api/error-logs/${encodeURIComponent(id)}`,
        locale,
        signal,
      );
      if (!detail) return;
      const parsed = typeof detail.rootCauseMd === "string" ? extractLeadingQuote(detail.rootCauseMd) : null;
      const body = parsed ? parsed.body : (detail.rootCauseMd ?? "");
      updates[recordKey("error", id)] = {
        title: detail.symptom,
        quote: parsed?.quote ?? "",
        preview: extractSnippet(detail.fixMd || body || ""),
      };
    });
  }

  return updates;
}

/** Gộp bản ghi vừa lưu trong phiên với dữ liệu từ API và gắn vào đoạn khớp trích dẫn. */
export function mergeLessonRecords({
  sessionRecords,
  sessionAnchors,
  itemNotes,
  itemErrorLogs,
  enriched,
  blocks,
  blankTitle,
}: {
  sessionRecords: readonly LessonRecord[];
  sessionAnchors: Readonly<Record<string, string | null>>;
  itemNotes: readonly { id: string; displayTitle: string }[];
  itemErrorLogs: readonly { id: string; symptom: string }[];
  enriched: Readonly<Record<string, EnrichedInfo>>;
  blocks: readonly MarkdownBlock[];
  blankTitle: string;
}): LessonRecord[] {
  const merged: LessonRecord[] = [];
  const seen = new Set<string>();
  const push = (rec: LessonRecord) => {
    const k = recordKey(rec.kind, rec.id);
    if (seen.has(k)) return;
    seen.add(k);
    const anchor = k in sessionAnchors ? sessionAnchors[k]! : matchQuoteToBlock(rec.quote, blocks);
    merged.push({ ...rec, blockId: anchor });
  };
  for (const rec of sessionRecords) push(rec);
  for (const note of itemNotes) {
    const extra = enriched[recordKey("note", note.id)];
    push({
      id: note.id,
      kind: "note",
      title: extra?.title || note.displayTitle || blankTitle,
      preview: extra?.preview ?? "",
      quote: extra?.quote ?? "",
      blockId: null,
    });
  }
  for (const log of itemErrorLogs) {
    const extra = enriched[recordKey("error", log.id)];
    push({
      id: log.id,
      kind: "error",
      title: extra?.title || log.symptom,
      preview: extra?.preview ?? "",
      quote: extra?.quote ?? "",
      blockId: null,
    });
  }
  return merged;
}
