"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { emitReviewDueCount } from "@/features/shell/review-due-event";
import { ActivityHeatmap } from "@/features/activity/activity-heatmap";
import { DepotPreviewBadge } from "@/features/depot/depot-preview-badge";
import { PracticeStrip } from "@/features/shell/practice-strip";
import { ropeColor } from "@/features/roadmaps/roadmap-data";
import { useRoadmapMarks } from "@/features/roadmaps/use-roadmap-marks";
import { applySavedItem, type DashboardData, type DashboardItem, type SavedItem } from "./dashboard-data";
import { AllPaused, FirstRoadmap } from "./first-roadmap";
import { OtherCourses } from "./other-courses";
import { RoadmapProgress } from "./roadmap-progress";
import { TodayCard } from "./today-card";

export function Dashboard() {
  const { t, locale } = usePreferences();
  const [name, setName] = useState<string | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [reviewDueCount, setReviewDueCount] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [todayRefreshKey, setTodayRefreshKey] = useState(0);
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const load = useCallback(async () => {
    const [me, dashboard] = await Promise.all([
      callApi<{ displayName: string }>("GET", "me", localeRef.current),
      callApi<DashboardData>("GET", "dashboard", localeRef.current),
    ]);
    if (me.ok) setName(me.data.displayName);
    if (dashboard.ok) {
      setData(dashboard.data);
      setProblem(null);
    } else {
      setProblem(dashboard.problem);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Gọi riêng bằng fetch để API ôn thẻ chậm hoặc lỗi không giữ trang lại, không hiện báo máy chủ chậm hay đẩy sang đăng nhập.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/bff/api/review/due?limit=1", {
          headers: { "accept-language": localeRef.current },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body: unknown = await response.json().catch(() => null);
        if (controller.signal.aborted || typeof body !== "object" || body === null || !("dueCount" in body)) return;
        const { dueCount } = body as { dueCount?: unknown };
        if (typeof dueCount === "number" && Number.isFinite(dueCount) && dueCount > 0) {
          setReviewDueCount(dueCount);
          emitReviewDueCount(dueCount);
        } else if (dueCount === 0) {
          emitReviewDueCount(0);
        }
      } catch {
        // Lối vào ôn thẻ là phụ: lỗi mạng hay bị hủy khi rời trang đều bỏ qua im lặng.
      }
    })();
    return () => controller.abort();
  }, []);

  async function toggle(item: DashboardItem) {
    if (saving.has(item.id)) return;
    setSaving((current) => new Set(current).add(item.id));
    const result = await callApi<SavedItem>("PATCH", `items/${item.id}`, locale, {
      status: item.status === "done" ? "todo" : "done",
      version: item.version,
    });
    if (result.ok) {
      setData((current) => current && applySavedItem(current, result.data));
      setProblem(null);
      setTodayRefreshKey((current) => current + 1);
    } else {
      // Bản đang hiện đã cũ (sửa ở tab khác) hoặc chưa rõ đã lưu chưa: tải lại để màn hình khớp với dữ liệu thật.
      await load();
      setProblem(result.problem);
    }
    setSaving((current) => {
      const next = new Set(current);
      next.delete(item.id);
      return next;
    });
  }

  const marks = useRoadmapMarks();
  const ids = marks?.map((mark) => mark.id) ?? [];
  // API đã xếp khóa sửa gần nhất lên trước. Khóa đã xong chỉ hiện khi không còn khóa nào đang học.
  const studying = data?.roadmaps.filter(({ status }) => status !== "done") ?? [];
  const leading = studying[0] ?? data?.roadmaps[0];
  const others = studying.slice(1);

  return (
    <div className="dashboard">
      <title>{t("dashboard.pageTitle")}</title>
      <div className="dashboard-head">
        <h1>{name === null ? t("dashboard.heading") : t("dashboard.title", { name })}</h1>
        {data && data.errorLogsLast7Days > 0 && (
          <p>
            <Link href="/error-logs">{t("dashboard.errors7", { count: data.errorLogsLast7Days })}</Link>
          </p>
        )}
        <div className="dashboard-review-slot">
          {reviewDueCount > 0 && (
            <Link className="dashboard-review-link" href="/review">
              {t("dashboard.reviewDue", { count: reviewDueCount })}
            </Link>
          )}
        </div>
      </div>
      <div className="dashboard-bento">
        <div className="bento-main">
          <TodayCard refreshKey={todayRefreshKey} hasRoadmaps={data === null || data.roadmaps.length > 0} />
          {problem && (
            <div role="alert" className="form-message">
              <p>
                {t(
                  problem.code === "version_conflict" || problem.code === "not_found"
                    ? "dashboard.changedElsewhere"
                    : problemKey(problem),
                  problemParams(problem, locale, t("error.later")),
                )}
              </p>
              {!data && (
                <button type="button" className="text-link" onClick={load}>
                  {t("dashboard.retry")}
                </button>
              )}
            </div>
          )}
          {!data && !problem && (
            <div className="roadmap-loading" role="status">
              <span className="visually-hidden">{t("dashboard.loading")}</span>
            </div>
          )}
          {data?.roadmaps.length === 0 && marks && (ids.length > 0 ? <AllPaused /> : <FirstRoadmap onCreated={load} />)}
        </div>
        <aside className="bento-side" aria-label={t("practiceStrip.heading")}>
          <PracticeStrip />
        </aside>
      </div>
      {leading && (
        <div className="dashboard-journey-band">
          <RoadmapProgress
            key={leading.id}
            roadmap={leading}
            color={ropeColor(ids, leading.id)}
            templateId={marks?.find((mark) => mark.id === leading.id)?.templateId ?? null}
            saving={saving}
            onToggle={toggle}
            onNextWeek={load}
          />
        </div>
      )}
      {others.length > 0 && <OtherCourses roadmaps={others} ids={ids} />}
      <div className="dashboard-bottom">
        {data && data.roadmaps.length > 0 && (
          <DepotPreviewBadge
            count={data.roadmaps.length}
            completedCount={data.roadmaps.filter((rm) => rm.status === "done" || (rm.totalCount > 0 && rm.doneCount >= rm.totalCount)).length}
            colorIndices={data.roadmaps.map((rm) => ropeColor(ids, rm.id))}
          />
        )}
        <ActivityHeatmap refreshKey={todayRefreshKey} legacyActivity={data?.studyActivity ?? null} />
      </div>
    </div>
  );
}
