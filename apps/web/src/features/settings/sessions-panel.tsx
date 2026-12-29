"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import styles from "./account-lifecycle.module.css";

interface SessionItem {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

export function SessionsPanel() {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  const [items, setItems] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await callApi<{ items: SessionItem[] }>("GET", "me/sessions", localeRef.current);
    if (res.ok) {
      setItems(res.data.items);
      setProblem(null);
    } else {
      setProblem(res.problem);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    callApi<{ items: SessionItem[] }>("GET", "me/sessions", localeRef.current).then((res) => {
      if (!active) return;
      if (res.ok) {
        setItems(res.data.items);
        setProblem(null);
      } else {
        setProblem(res.problem);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function revokeOne(id: string) {
    setBusyId(id);
    setStatusMessage(null);
    const res = await callApi<Record<string, never>>("DELETE", `me/sessions/${id}`, locale);
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item.id !== id));
      setProblem(null);
      setStatusMessage(t("settings.sessionsRevokedOne"));
    } else {
      setProblem(res.problem);
    }
    setBusyId(null);
  }

  async function revokeOthers() {
    setRevokingOthers(true);
    setStatusMessage(null);
    const res = await callApi<{ revokedCount: number }>("POST", "me/sessions/revoke-others", locale, {});
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item.isCurrent));
      setProblem(null);
      setStatusMessage(t("settings.sessionsRevokedOthers", { count: res.data.revokedCount }));
    } else {
      setProblem(res.problem);
    }
    setRevokingOthers(false);
  }

  const otherCount = items.filter((item) => !item.isCurrent).length;
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

  return (
    <div role="region" aria-labelledby="settings-sessions" className={`${styles.section} ${styles.devices}`}>
      <div className={styles.rowBetween}>
        <h3 id="settings-sessions">{t("settings.sessionsTitle")}</h3>
        {otherCount > 0 && (
          <button
            type="button"
            className={styles.outlineButton}
            disabled={revokingOthers}
            onClick={() => void revokeOthers()}
          >
            {t("settings.sessionsRevokeOthers")}
          </button>
        )}
      </div>
      <p className={styles.muted}>{t("settings.sessionsIntro")}</p>
      {problem && <ProblemMessage problem={problem} onReload={() => void load()} />}
      {statusMessage && (
        <p role="status" className={styles.notice}>
          {statusMessage}
        </p>
      )}
      {loading ? (
        <p role="status" className={styles.muted}>
          {t("common.loading")}
        </p>
      ) : (
        <ul className={styles.sessionList}>
          {items.map((session) => (
            <li key={session.id} className={styles.sessionItem}>
              <div className={styles.sessionMeta}>
                <div className={styles.sessionTitleRow}>
                  <strong>{session.userAgent || t("settings.sessionsUnknownDevice")}</strong>
                  {session.isCurrent && <span className={styles.badge}>{t("settings.sessionsCurrent")}</span>}
                </div>
                <span className={styles.muted}>
                  {t("settings.sessionsLastSeen", { date: formatDate(session.lastSeenAt) })}
                  {session.ip ? ` · ${session.ip}` : ""}
                </span>
              </div>
              {!session.isCurrent && (
                <button
                  type="button"
                  className={styles.outlineButton}
                  disabled={busyId === session.id}
                  onClick={() => void revokeOne(session.id)}
                >
                  {t("settings.sessionsRevokeOne")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
