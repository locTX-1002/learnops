"use client";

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

  if (!status || !status.enabled) return null;

  async function generate(skipConsentCheck = false) {
    if (!status) return;
    if (!skipConsentCheck && !status.consented) {
      setShowConsent(true);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await callApi<AiQuestionSet>("POST", `notes/${noteId}/ai-questions`, locale, {});
    if (!res.ok) {
      if (res.problem.code === "ai_consent_required") {
        setShowConsent(true);
      } else {
        setError(t(problemKey(res.problem), problemParams(res.problem, locale, t("error.later"))));
      }
      setBusy(false);
      return;
    }
    setSets((prev) => [res.data, ...prev]);
    const refreshed = await callApi<AiStatus>("GET", "ai/status", locale);
    if (refreshed.ok) setStatus(refreshed.data);
    setBusy(false);
  }

  return (
    <section aria-labelledby="note-ai-quiz" className={styles.quizPanel}>
      <div className={styles.row}>
        <h2 id="note-ai-quiz">{t("ai.quizTitle")}</h2>
        <button type="button" className="button" disabled={busy || status.regionBlocked} onClick={() => void generate()}>
          {busy ? t("ai.generating") : t("ai.generateQuiz")}
        </button>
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
