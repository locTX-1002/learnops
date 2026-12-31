"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityHeatmap } from "@/features/activity/activity-heatmap";
import { callApi } from "@/features/api/api-client";
import type { Problem, SignedInUser } from "@/features/auth/auth-client";
import type { DashboardData } from "@/features/dashboard/dashboard-data";
import { TrainDepot3D } from "@/features/depot/train-depot";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";
import { emitUserDisplayName } from "@/features/shell/user-avatar-event";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { ropeColor } from "@/features/roadmaps/roadmap-data";
import { DisplayNameForm } from "@/features/settings/display-name-form";
import { SettingsFold } from "@/features/settings/settings-fold";
import { ProfileSkeleton } from "@/features/shell/page-skeleton";
import { useLogout } from "@/features/shell/use-logout";
import styles from "./profile.module.css";

/** Hồ sơ là vé hành khách: bạn là ai, đang đi những chuyến nào, học đều ra sao. */
export function ProfilePage() {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  const [askThenLogout, logoutNotice] = useLogout(useDrafts());
  const [me, setMe] = useState<SignedInUser | null>(null);
  const [study, setStudy] = useState<DashboardData | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = useCallback(async () => {
    const [user, dashboard] = await Promise.all([
      callApi<SignedInUser>("GET", "me", localeRef.current),
      callApi<DashboardData>("GET", "dashboard", localeRef.current),
    ]);
    if (user.ok) {
      setMe(user.data);
      emitUserDisplayName(user.data.displayName);
    }
    if (dashboard.ok) setStudy(dashboard.data);
    setProblem(!user.ok ? user.problem : !dashboard.ok ? dashboard.problem : null);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const courses = study?.roadmaps ?? [];
  const courseIds = courses.map((course) => course.id);
  const depotCourses = courses.map((course) => ({
    id: course.id,
    title: course.title,
    status: course.status,
    percent: course.percent,
    doneCount: course.doneCount,
    totalCount: course.totalCount,
    colorIndex: ropeColor(courseIds, course.id),
  }));
  const lessonsDone = courses.reduce((sum, course) => sum + course.doneCount, 0);
  const joined = me && new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(me.createdAt));

  return (
    <div className={styles.profile}>
      <title>{t("profile.pageTitle")}</title>
      <SceneHead scene="account">
        <h1>{t("profile.heading")}</h1>
      </SceneHead>
      {problem && <ProblemMessage problem={problem} onReload={() => void load()} />}
      {!me && !problem && <ProfileSkeleton label={t("settings.loading")} />}
      {me && (
        <section className={styles.ticket} aria-label={t("profile.ticket")}>
          <div className={styles.holder}>
            <span className={styles.initial} aria-hidden="true">
              {[...me.displayName.trim()][0]?.toLocaleUpperCase(locale)}
            </span>
            <div>
              <h2>{me.displayName}</h2>
              <p>{me.email}</p>
              <p>{t("profile.joined", { month: joined! })}</p>
            </div>
          </div>
          {study && (
            <dl className={styles.stub}>
              <div>
                <dt>{t("profile.courses")}</dt>
                <dd>{courses.length}</dd>
              </div>
              <div>
                <dt>{t("profile.lessonsDone")}</dt>
                <dd>{lessonsDone}</dd>
              </div>
            </dl>
          )}
        </section>
      )}
      {study && (
        <section aria-labelledby="profile-courses">
          <h2 id="profile-courses">{t("profile.coursesTitle")}</h2>
          {courses.length === 0 && (
            <p>
              {t("profile.noCourses")} <Link href="/roadmaps">{t("profile.pickCourse")}</Link>
            </p>
          )}
          <ul className={styles.courses}>
            {courses.map((course) => (
              <li key={course.id}>
                <Link href={`/roadmaps/${course.id}`}>{course.title}</Link>
                <span>{t("dashboard.itemsDone", { done: course.doneCount, total: course.totalCount })}</span>
                <progress max={course.totalCount || 1} value={course.doneCount} aria-label={course.title} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {study && <TrainDepot3D courses={depotCourses} />}
      <ActivityHeatmap legacyActivity={study?.studyActivity ?? null} />
      {me && (
        <section aria-labelledby="profile-account">
          <h2 id="profile-account">{t("nav.account")}</h2>
          <SettingsFold title={t("settings.changeName")} value={me.displayName}>
            <DisplayNameForm saved={me.displayName} onSaved={(displayName) => setMe({ ...me, displayName })} />
          </SettingsFold>
          <div className={styles.actions}>
            <Link href="/settings">{t("profile.security")}</Link>
            <button type="button" onClick={askThenLogout}>
              {t("dashboard.logout")}
            </button>
          </div>
        </section>
      )}
      {logoutNotice}
    </div>
  );
}
