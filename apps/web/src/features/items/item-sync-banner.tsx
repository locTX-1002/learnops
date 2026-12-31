"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapSummary, RoadmapTemplate } from "@/features/roadmaps/roadmap-data";

const SYNC_SESSION_PREFIX = "learnops:roadmap-sync:";
const TEMPLATE_CACHE_TTL_MS = 5 * 60_000;

type SyncSessionState = "dismissed" | "synced";
type BannerPhase = "hidden" | "available" | "syncing" | "done";

interface TemplateLessonContent {
  descriptionMd: string | null;
  resourceUrl: string | null;
}

const templateCache = new Map<string, { at: number; items: RoadmapTemplate[] }>();

function readSyncState(roadmapId: string): SyncSessionState | null {
  try {
    const value = window.sessionStorage.getItem(`${SYNC_SESSION_PREFIX}${roadmapId}`);
    return value === "dismissed" || value === "synced" ? value : null;
  } catch {
    return null;
  }
}

function writeSyncState(roadmapId: string, state: SyncSessionState): void {
  try {
    window.sessionStorage.setItem(`${SYNC_SESSION_PREFIX}${roadmapId}`, state);
  } catch {
    // Private browsing or blocked storage: skip persistence without breaking the UI.
  }
}

/** Match lesson title the same way SyncContentAsync does (trimmed, case-insensitive). */
export function findTemplateLessonNumber(template: RoadmapTemplate, itemTitle: string): number | null {
  const needle = itemTitle.trim().toLowerCase();
  if (!needle) return null;
  let number = 0;
  for (const week of template.weeks) {
    for (const item of week.items) {
      number += 1;
      if (item.title.trim().toLowerCase() === needle) return number;
    }
  }
  return null;
}

export function isLessonOutOfSync(current: TemplateLessonContent, latest: TemplateLessonContent): boolean {
  const normalize = (value: string | null | undefined) => (value ?? "").replaceAll("\r\n", "\n").trim();
  return (
    normalize(current.descriptionMd) !== normalize(latest.descriptionMd) ||
    normalize(current.resourceUrl) !== normalize(latest.resourceUrl)
  );
}

async function fetchTemplates(locale: "vi" | "en", signal: AbortSignal): Promise<RoadmapTemplate[] | null> {
  const cached = templateCache.get(locale);
  if (cached && Date.now() - cached.at < TEMPLATE_CACHE_TTL_MS) return cached.items;
  const result = await callApi<{ items: RoadmapTemplate[] }>("GET", "roadmap-templates", locale, undefined, { signal });
  if (!result.ok || !Array.isArray(result.data?.items)) return null;
  templateCache.set(locale, { at: Date.now(), items: result.data.items });
  return result.data.items;
}

export interface ItemSyncBannerProps {
  roadmapId: string;
  itemTitle: string;
  descriptionMd: string | null;
  resourceUrl: string | null;
  onSynced: () => Promise<void>;
}

/**
 * Compact 1-click banner for legacy template-linked lessons whose content differs from the latest template.
 * Stays hidden on custom roadmaps, custom-added items, up-to-date lessons, and after sync/dismiss this session.
 */
export function ItemSyncBanner({ roadmapId, itemTitle, descriptionMd, resourceUrl, onSynced }: ItemSyncBannerProps) {
  const { t, locale } = usePreferences();
  const [phase, setPhase] = useState<BannerPhase>("hidden");
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (readSyncState(roadmapId) !== null) return;
    const controller = new AbortController();

    void (async () => {
      const roadmaps = await callApi<{ items: RoadmapSummary[] }>("GET", "roadmaps", locale, undefined, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || !roadmaps.ok || !Array.isArray(roadmaps.data?.items)) return;

      const templateId = roadmaps.data.items.find((mark) => mark.id === roadmapId)?.templateId ?? null;
      if (!templateId) return;

      const templates = await fetchTemplates(locale, controller.signal);
      if (controller.signal.aborted || !templates) return;

      const template = templates.find((entry) => entry.id === templateId);
      if (!template) return;

      const lessonNumber = findTemplateLessonNumber(template, itemTitle);
      if (lessonNumber === null) return;

      const lesson = await callApi<TemplateLessonContent>(
        "GET",
        `roadmap-templates/${encodeURIComponent(templateId)}/items/${lessonNumber}`,
        locale,
        undefined,
        { signal: controller.signal },
      );
      if (controller.signal.aborted || !lesson.ok || !lesson.data) return;

      if (isLessonOutOfSync({ descriptionMd, resourceUrl }, lesson.data) && readSyncState(roadmapId) === null) {
        setPhase((current) => (current === "hidden" ? "available" : current));
      }
    })();

    return () => {
      controller.abort();
    };
  }, [roadmapId, itemTitle, descriptionMd, resourceUrl, locale]);

  async function syncNow() {
    if (phase === "syncing") return;
    setPhase("syncing");
    setFeedback(null);
    const result = await callApi<{ updatedItems: number }>("POST", `roadmaps/${roadmapId}/sync-content`, locale);
    if (!result.ok) {
      setPhase("available");
      setFeedback({ tone: "error", text: t("roadmap.syncFailed") });
      return;
    }
    writeSyncState(roadmapId, "synced");
    const count = result.data.updatedItems;
    if (count > 0) {
      await onSynced();
      setFeedback({ tone: "ok", text: t("roadmap.syncDone", { count }) });
    } else {
      setFeedback({ tone: "ok", text: t("roadmap.syncUpToDate") });
    }
    setPhase("done");
  }

  function dismiss() {
    if (phase !== "done") writeSyncState(roadmapId, "dismissed");
    setPhase("hidden");
    setFeedback(null);
  }

  if (phase === "hidden") return null;

  return (
    <aside
      className="sync-banner"
      data-state={phase === "done" ? "done" : feedback?.tone === "error" ? "error" : "ready"}
      aria-label={t("roadmap.syncContent")}
    >
      <div className="sync-banner-body">
        {phase === "done" && feedback ? (
          <p className="sync-banner-text sync-banner-ok" role="status">
            {feedback.text}
          </p>
        ) : (
          <>
            <p className="sync-banner-text">{t("item.syncBannerText")}</p>
            {feedback && (
              <p className="sync-banner-feedback" data-tone={feedback.tone} role="status">
                {feedback.text}
              </p>
            )}
          </>
        )}
      </div>
      <div className="sync-banner-actions">
        {phase !== "done" && (
          <button
            type="button"
            className="sync-banner-btn"
            disabled={phase === "syncing"}
            onClick={() => void syncNow()}
          >
            {t(phase === "syncing" ? "roadmap.syncing" : "roadmap.syncContent")}
          </button>
        )}
        <button type="button" className="sync-banner-dismiss" aria-label={t("item.syncDismiss")} onClick={dismiss}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </aside>
  );
}
