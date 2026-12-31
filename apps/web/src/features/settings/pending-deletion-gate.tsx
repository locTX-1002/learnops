"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { callApi, PENDING_DELETION_EVENT } from "@/features/api/api-client";
import { postAuth, problemKey, problemParams, type SignedInUser } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { clearCachedDisplayName } from "@/features/shell/user-avatar-event";
import styles from "./account-lifecycle.module.css";

/**
 * Lắng nghe sự kiện từ api-client khi tài khoản đang chờ xóa 7 ngày (403 account_pending_deletion
 * hoặc /api/me trả status=pending_deletion), không tự gọi GET /api/me ở mọi trang (FR-09 AC 3).
 */
export function PendingDeletionGate({ children }: { children: ReactNode }) {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  const router = useRouter();
  const drafts = useDrafts();
  const [pendingDueAt, setPendingDueAt] = useState<string | null>(null);
  const [pendingActive, setPendingActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const onPending = (event: Event) => {
      const due = (event as CustomEvent<{ deletionDueAt: string | null }>).detail?.deletionDueAt ?? null;
      setPendingActive(true);
      if (due) {
        setPendingDueAt(due);
        return;
      }
      void callApi<SignedInUser>("GET", "me", localeRef.current).then((res) => {
        if (!active || !res.ok) return;
        if (res.data.status === "pending_deletion" && res.data.deletionDueAt) {
          setPendingDueAt(res.data.deletionDueAt);
        }
      });
    };
    window.addEventListener(PENDING_DELETION_EVENT, onPending);
    return () => {
      active = false;
      window.removeEventListener(PENDING_DELETION_EVENT, onPending);
    };
  }, []);

  async function cancelDeletion() {
    setBusy(true);
    setError(null);
    const res = await callApi<{ status: string }>("POST", "me/delete/cancel", locale, {});
    if (!res.ok) {
      setError(t(problemKey(res.problem), problemParams(res.problem, locale, t("error.later"))));
      setBusy(false);
      return;
    }
    setPendingActive(false);
    setPendingDueAt(null);
    setBusy(false);
    router.refresh();
  }

  async function logout() {
    setBusy(true);
    const res = await postAuth("logout", {}, locale);
    if (!res.ok) {
      setError(t("error.api_unavailable"));
      setBusy(false);
      return;
    }
    clearCachedDisplayName();
    await drafts.discardAll();
    router.replace("/login");
  }

  if (!pendingActive) return <>{children}</>;

  const formattedDate = pendingDueAt
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(pendingDueAt))
    : "...";

  return (
    <section className={styles.pendingCard} aria-labelledby="pending-deletion-title">
      <h1 id="pending-deletion-title">{t("pendingDeletion.title")}</h1>
      <p>{t("pendingDeletion.body", { date: formattedDate })}</p>
      <div className={styles.actions}>
        <button type="button" className="button" disabled={busy} onClick={() => void cancelDeletion()}>
          {t("pendingDeletion.cancelButton")}
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={() => void logout()}>
          {t("dashboard.logout")}
        </button>
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </section>
  );
}
