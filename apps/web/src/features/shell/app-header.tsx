"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { CommandPalette } from "@/features/search/command-palette";
import { searchText } from "@/features/search/search-texts";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import { NavIcon } from "./nav-icon";
import { REVIEW_DUE_EVENT } from "./review-due-event";
import { ShortcutsHelp } from "./shortcuts-help";
import { DisplayControls } from "./site-header";
import { useLogout } from "./use-logout";
import { emitUserDisplayName, pickAvatarInitial, readCachedDisplayName, USER_PROFILE_EVENT } from "./user-avatar-event";

const NAV_PAGES = ["dashboard", "roadmaps", "review", "notes", "error-logs"] as const;

const subscribeDisplayName = (onStoreChange: () => void) => {
  window.addEventListener(USER_PROFILE_EVENT, onStoreChange);
  return () => window.removeEventListener(USER_PROFILE_EVENT, onStoreChange);
};

export function AppHeader() {
  const { t, locale } = usePreferences();
  const pathname = usePathname();
  // Mục học và bài tập mở ra từ lộ trình, nên menu vẫn sáng ở Khóa học.
  const section = /^\/(items|homeworks)\//.test(pathname) ? "roadmaps" : pathname.split("/")[1];
  const [askThenLogout, logoutNotice] = useLogout();
  const [dueCount, setDueCount] = useState(0);
  const displayName = useSyncExternalStore(subscribeDisplayName, readCachedDisplayName, () => null);
  const fetchedMeRef = useRef(false);
  const localeRef = useRef(locale);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const next = (event as CustomEvent<unknown>).detail;
      if (typeof next === "number" && Number.isFinite(next) && next >= 0) {
        setDueCount(next);
      }
    };
    window.addEventListener(REVIEW_DUE_EVENT, onUpdate);
    return () => window.removeEventListener(REVIEW_DUE_EVENT, onUpdate);
  }, []);

  useEffect(() => {
    // ReviewPage and Dashboard already fetch /review/due and emit REVIEW_DUE_EVENT; avoid duplicate requests.
    if (pathname === "/review" || pathname === "/dashboard") return;
    const controller = new AbortController();
    const tz = encodeURIComponent(detectBrowserTimeZone());
    void (async () => {
      try {
        const response = await fetch(`/bff/api/review/due?limit=1&tz=${tz}`, {
          headers: { "accept-language": localeRef.current },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body: unknown = await response.json().catch(() => null);
        if (controller.signal.aborted || typeof body !== "object" || body === null || !("dueCount" in body)) return;
        const count = (body as { dueCount?: unknown }).dueCount;
        if (typeof count === "number" && Number.isFinite(count) && count >= 0) {
          setDueCount(count);
        }
      } catch {
        // Silent best-effort badge: never block navigation or trigger slow-server UI.
      }
    })();
    return () => controller.abort();
  }, [pathname]);

  useEffect(() => {
    if (displayName || fetchedMeRef.current) return;
    // Dashboard, Profile, and Settings already fetch /me and broadcast USER_PROFILE_EVENT.
    if (pathname === "/dashboard" || pathname === "/profile" || pathname === "/settings") return;
    fetchedMeRef.current = true;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/bff/api/me", {
          headers: { "accept-language": localeRef.current },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body: unknown = await response.json().catch(() => null);
        if (controller.signal.aborted || typeof body !== "object" || body === null) return;
        const name = (body as { displayName?: unknown }).displayName;
        if (typeof name === "string" && name.trim()) {
          emitUserDisplayName(name);
        }
      } catch {
        // Silent best-effort avatar initial; never block navigation or show error banner.
      }
    })();
    return () => controller.abort();
  }, [displayName, pathname]);

  const avatarInitial = pickAvatarInitial(displayName, locale);
  const badgeText = dueCount > 99 ? "99+" : String(dueCount);

  return (
    <header className="app-header">
      <a className="skip" href="#main">
        {t("common.skip")}
      </a>
      <Link className="brand" href="/dashboard">
        LearnOps
      </Link>
      <nav aria-label={t("nav.main")}>
        {NAV_PAGES.map((page) => {
          const isReview = page === "review";
          const showBadge = isReview && dueCount > 0;
          return (
            <Link key={page} href={`/${page}`} aria-current={section === page ? "page" : undefined}>
              <NavIcon page={page} />
              <span className="nav-label">{t(`nav.${page}`)}</span>
              {showBadge && (
                <span className="nav-badge" aria-label={t("nav.reviewDue", { count: dueCount })}>
                  {badgeText}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="site-tools">
        <CommandPalette />
        <ActionsMenu id="menu-account" label={t("nav.account")} text={t("nav.account")} avatarInitial={avatarInitial}>
          <Link href="/profile" aria-current={section === "profile" ? "page" : undefined}>
            {t("profile.heading")}
          </Link>
          <Link href="/settings" aria-current={section === "settings" ? "page" : undefined}>
            {t("settings.heading")}
          </Link>
          <Link href="/trash" aria-current={section === "trash" ? "page" : undefined}>
            {t("trash.heading")}
          </Link>
          <div className="menu-group">
            <Link href="/review" aria-current={section === "review" ? "page" : undefined}>
              {searchText(locale, "actReview")}
            </Link>
            <Link href="/practice/bug-hunt" aria-current={pathname === "/practice/bug-hunt" ? "page" : undefined}>
              {searchText(locale, "actBugHunt")}
            </Link>
            <Link href="/practice/load-balancer" aria-current={pathname === "/practice/load-balancer" ? "page" : undefined}>
              {searchText(locale, "actLoadBalancer")}
            </Link>
            <Link href="/practice/http-microscope" aria-current={pathname === "/practice/http-microscope" ? "page" : undefined}>
              {searchText(locale, "actHttpMicroscope")}
            </Link>
          </div>
          <DisplayControls signedIn />
          <button type="button" className="menu-logout" onClick={askThenLogout}>
            <NavIcon page="logout" />
            {t("dashboard.logout")}
          </button>
        </ActionsMenu>
      </div>
      <ShortcutsHelp />
      {logoutNotice}
    </header>
  );
}
