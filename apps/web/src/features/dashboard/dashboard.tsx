"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeColor } from "@/features/roadmaps/roadmap-data";
import { applySavedItem, type DashboardData, type DashboardItem, type SavedItem } from "./dashboard-data";
import { FirstRoadmap } from "./first-roadmap";
import { RoadmapProgress } from "./roadmap-progress";

export function Dashboard() {
  const { t, locale } = usePreferences();
  const [name, setName] = useState<string | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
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

  const ids = data?.roadmaps.map((roadmap) => roadmap.id) ?? [];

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
      </div>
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
      {data?.roadmaps.length === 0 && <FirstRoadmap onCreated={load} />}
      {data?.roadmaps.map((roadmap, index) => (
        <RoadmapProgress
          key={roadmap.id}
          roadmap={roadmap}
          color={ropeColor(ids, roadmap.id)}
          leading={index === 0}
          saving={saving}
          onToggle={toggle}
          onNextWeek={load}
        />
      ))}
    </div>
  );
}
