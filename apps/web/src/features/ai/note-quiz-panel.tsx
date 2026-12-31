"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { AiConsentDialog } from "./ai-consent-dialog";
import type { AiQuestionSet, AiStatus } from "./ai-data";
import styles from "./ai.module.css";

export function NoteQuizPanel({ noteId }: { noteId: string }) {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  const generatingRef = useRef(false);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [sets, setSets] = useState<AiQuestionSet[]>([]);
  const [showConsent, setShowConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    callApi<AiStatus>("GET", "ai/status", localeRef.current).then((statusRes) => {
      if (!active || !statusRes.ok) return;
      if (typeof statusRes.data?.enabled !== "boolean" || typeof statusRes.data?.usedPercent !== "number") {
        return;
      }
      setStatus(statusRes.data);
      if (!statusRes.data.enabled) return;
      return callApi<{ items: AiQuestionSet[] }>("GET", `notes/${noteId}/ai-questions`, localeRef.current).then(
        (listRes) => {
          if (active && listRes.ok && Array.isArray(listRes.data?.items)) {
            setSets(listRes.data.items);
          }
        },
      );
    });
    return () => {
      active = false;
    };
  }, [noteId]);

  const generating = sets.some((set) => set.status === "pending");
  useEffect(() => {
    if (!generating) return;
    // Máy chủ vẫn sinh tiếp khi rời trang (FR-08), nên quay lại thì hỏi tới khi xong.
    const timer = setInterval(() => {
      void callApi<{ items: AiQuestionSet[] }>("GET", `notes/${noteId}/ai-questions`, localeRef.current).then((res) => {
        if (res.ok) setSets(res.data.items);
      });
    }, 3_000);
    return () => clearInterval(timer);
  }, [generating, noteId]);

  if (!status?.enabled || !status.configured) return null;

  async function generate(skipConsentCheck = false) {
    if (!status || generatingRef.current) return;
    if (!skipConsentCheck && !status.consented) {
      setShowConsent(true);
      return;
    }
    generatingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await callApi<AiQuestionSet>("POST", `notes/${noteId}/ai-questions`, localeRef.current, {});
      if (!res.ok) {
        if (res.problem.code === "ai_consent_required") {
          setShowConsent(true);
        } else {
          setError(t(problemKey(res.problem), problemParams(res.problem, localeRef.current, t("error.later"))));
          // Trình duyệt hết giờ chờ nhưng máy chủ có thể vẫn đang sinh: tải lại để thấy lần đang chạy.
          const list = await callApi<{ items: AiQuestionSet[] }>("GET", `notes/${noteId}/ai-questions`, localeRef.current);
          if (list.ok) setSets(list.data.items);
        }
        return;
      }
      setSets((prev) => [res.data, ...prev]);
      const refreshed = await callApi<AiStatus>("GET", "ai/status", localeRef.current);
      if (refreshed.ok) setStatus(refreshed.data);
    } finally {
      generatingRef.current = false;
      setBusy(false);
    }
  }

  const hasReviewCards = sets.some((set) => set.status === "done" && set.questions.length > 0);

  return (
    <section aria-labelledby="note-ai-quiz" className={styles.quizPanel}>
      <div className={styles.row}>
        <h2 id="note-ai-quiz">{t("ai.quizTitle")}</h2>
        <div className={styles.actions}>
          {hasReviewCards && (
            <Link className="button" href={`/review?noteId=${noteId}`}>
              {t("ai.practiceCards")}
            </Link>
          )}
          <button type="button" className="button" disabled={busy || generating || status.regionBlocked} onClick={() => void generate()}>
            {busy || generating ? t("ai.generating") : t("ai.generateQuiz")}
          </button>
        </div>
      </div>
      {status.regionBlocked ? (
        <p className={styles.muted}>{t("error.ai_region_blocked")}</p>
      ) : (
        <p className={styles.muted}>{t("ai.quotaLabel", { percent: status.usedPercent })}</p>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {sets.map((set) => (
        <div key={set.id} className={styles.questionSet}>
          <div className={styles.row}>
            <span className={styles.muted}>
              {t("ai.setSummary", { count: set.questions.length, model: set.model })}
            </span>
            {set.isNoteModified && <span className={styles.badge}>{t("ai.noteModifiedBadge")}</span>}
          </div>
          {set.status === "failed" ? (
            <p className={styles.muted}>{t("ai.setFailed")}</p>
          ) : set.status === "pending" ? (
            <p className={styles.muted}>{t("ai.generating")}</p>
          ) : (
            <ol className={styles.questionList}>
              {set.questions.map((q) => (
                <li key={q.id}>
                  <details>
                    <summary>{q.question}</summary>
                    <p>{q.answer}</p>
                    <blockquote className={styles.citation}>{q.citation}</blockquote>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
      {showConsent && (
        <AiConsentDialog
          onAccepted={() => {
            setShowConsent(false);
            setStatus((prev) => (prev ? { ...prev, consented: true } : prev));
            void generate(true);
          }}
          onCancel={() => setShowConsent(false)}
        />
      )}
    </section>
  );
}
