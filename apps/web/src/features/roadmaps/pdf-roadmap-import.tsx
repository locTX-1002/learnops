"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./pdf-roadmap.module.css";

interface DraftItem {
  title: string;
  descriptionMd: string;
  sourcePage: number | null;
  estimatedMinutes: number;
}

interface DraftWeek {
  position: number;
  title: string;
  items: DraftItem[];
}

interface RoadmapDraft {
  title: string;
  summary: string;
  warnings: string[];
  weeks: DraftWeek[];
}

const MAX_PDF_BYTES = 15 * 1024 * 1024;

export function PdfRoadmapImport() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const [mode, setMode] = useState<"pdf" | "text">("pdf");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [targetWeeks, setTargetWeeks] = useState("");
  const [goalNote, setGoalNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<RoadmapDraft | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const saveLockRef = useRef(false);

  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const parsedWeeks = targetWeeks.trim() ? Number(targetWeeks.trim()) : null;
    if (parsedWeeks !== null && (!Number.isInteger(parsedWeeks) || parsedWeeks < 1 || parsedWeeks > 12)) {
      setError(t("pdfImport.errWeeks"));
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      let res: Response;
      if (mode === "pdf") {
        if (!file) {
          setError(t("pdfImport.errNoFile"));
          return;
        }
        if (file.size > MAX_PDF_BYTES) {
          setError(t("pdfImport.errTooLarge"));
          return;
        }
        const form = new FormData();
        form.append("file", file);
        form.append("locale", locale);
        if (parsedWeeks !== null) form.append("targetWeeks", String(parsedWeeks));
        if (goalNote.trim()) form.append("goalNote", goalNote.trim());
        res = await fetch("/bff/ai/roadmap/from-pdf", {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
      } else {
        const trimmed = text.trim();
        if (trimmed.length < 100 || trimmed.length > 80_000) {
          setError(t("pdfImport.errTextLen"));
          return;
        }
        res = await fetch("/bff/ai/roadmap/from-text", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            text: trimmed,
            targetWeeks: parsedWeeks,
            locale,
            goalNote: goalNote.trim() || null,
          }),
          signal: controller.signal,
        });
      }

      const payload = (await res.json().catch(() => null)) as
        | (RoadmapDraft & { detail?: string; title?: string })
        | null;
      if (!res.ok) {
        setError(payload?.detail || payload?.title || t("pdfImport.errGeneric"));
        return;
      }
      if (!payload || !Array.isArray(payload.weeks) || payload.weeks.length === 0) {
        setError(t("pdfImport.errGeneric"));
        return;
      }
      setDraft({
        title: payload.title,
        summary: payload.summary,
        warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
        weeks: payload.weeks,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(t("pdfImport.errGeneric"));
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft || saveLockRef.current) return;
    const trimmedTitle = draft.title.trim();
    if (!trimmedTitle) {
      setError(t("roadmap.titleWrong"));
      return;
    }
    const cleanWeeks = draft.weeks
      .map((week) => ({
        title: week.title.trim(),
        items: week.items
          .map((item) => ({ title: item.title.trim(), descriptionMd: item.descriptionMd || null }))
          .filter((item) => item.title.length > 0),
      }))
      .filter((week) => week.title.length > 0 && week.items.length > 0);
    if (cleanWeeks.length === 0) {
      setError(t("pdfImport.errEmptyDraft"));
      return;
    }

    saveLockRef.current = true;
    setSaving(true);
    setError(null);
    const result = await callApi<{ id: string }>("POST", "roadmaps/from-draft", locale, {
      title: trimmedTitle,
      weeks: cleanWeeks,
    });
    if (result.ok) {
      router.push(`/roadmaps/${result.data.id}`);
      return;
    }
    setError(t(problemKey(result.problem), problemParams(result.problem, locale, t("pdfImport.errGeneric"))));
    saveLockRef.current = false;
    setSaving(false);
  }

  return (
    <div className={styles.wrap}>
      <title>{t("pdfImport.pageTitle")}</title>
      <Link className={styles.back} href="/roadmaps">
        {t("pdfImport.back")}
      </Link>
      <header>
        <h1>{t("pdfImport.heading")}</h1>
        <p className={styles.privacy}>{t("pdfImport.privacy")}</p>
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {!draft ? (
        <form className={styles.card} onSubmit={(e) => void analyze(e)}>
          <div className={styles.modeTabs} role="group" aria-label={t("pdfImport.heading")}>
            <button
              type="button"
              className={styles.modeTab}
              aria-pressed={mode === "pdf"}
              onClick={() => {
                setMode("pdf");
                setError(null);
              }}
            >
              {t("pdfImport.modePdf")}
            </button>
            <button
              type="button"
              className={styles.modeTab}
              aria-pressed={mode === "text"}
              onClick={() => {
                setMode("text");
                setError(null);
              }}
            >
              {t("pdfImport.modeText")}
            </button>
          </div>

          {mode === "pdf" ? (
            <div className={styles.dropzone}>
              <label htmlFor="pdf-file">{t("pdfImport.fileLabel")}</label>
              <input
                id="pdf-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setError(null);
                }}
              />
              {file && (
                <p className={styles.privacy}>
                  {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                </p>
              )}
            </div>
          ) : (
            <div className={styles.field}>
              <label htmlFor="syllabus-text">{t("pdfImport.textLabel")}</label>
              <textarea
                id="syllabus-text"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("pdfImport.textPlaceholder")}
              />
            </div>
          )}

          <div className={styles.row}>
            <div className={styles.field}>
              <label htmlFor="target-weeks">{t("pdfImport.weeksLabel")}</label>
              <input
                id="target-weeks"
                type="number"
                min={1}
                max={12}
                value={targetWeeks}
                onChange={(e) => setTargetWeeks(e.target.value)}
                placeholder="4"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="goal-note">{t("pdfImport.goalLabel")}</label>
              <input
                id="goal-note"
                type="text"
                maxLength={300}
                value={goalNote}
                onChange={(e) => setGoalNote(e.target.value)}
                placeholder={t("pdfImport.goalPlaceholder")}
              />
            </div>
          </div>

          <div className={styles.actions}>
            <button type="submit" className="button" disabled={busy}>
              {busy ? t("pdfImport.analyzing") : t("pdfImport.analyze")}
            </button>
            {busy && (
              <button type="button" className={styles.ghostBtn} onClick={() => abortRef.current?.abort()}>
                {t("pdfImport.cancel")}
              </button>
            )}
          </div>
        </form>
      ) : (
        <section className={styles.card} aria-label={t("pdfImport.previewTitle")}>
          <h2>{t("pdfImport.previewTitle")}</h2>
          {draft.warnings.length > 0 && (
            <ul className={styles.warnings}>
              {draft.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          <div className={styles.field}>
            <label htmlFor="draft-title">{t("dashboard.roadmapTitle")}</label>
            <input
              id="draft-title"
              type="text"
              maxLength={120}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>

          {draft.weeks.map((week, wIdx) => (
            <article key={`${week.position}-${wIdx}`} className={styles.weekCard}>
              <div className={styles.weekHead}>
                <input
                  type="text"
                  maxLength={120}
                  aria-label={`${t("pdfImport.weekLabel")} ${wIdx + 1}`}
                  value={week.title}
                  onChange={(e) => {
                    const weeks = [...draft.weeks];
                    weeks[wIdx] = { ...week, title: e.target.value };
                    setDraft({ ...draft, weeks });
                  }}
                />
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={() => setDraft({ ...draft, weeks: draft.weeks.filter((_, i) => i !== wIdx) })}
                >
                  {t("pdfImport.remove")}
                </button>
              </div>
              <ul className={styles.itemList}>
                {week.items.map((item, iIdx) => (
                  <li key={`${wIdx}-${iIdx}`} className={styles.itemRow}>
                    <input
                      type="text"
                      maxLength={120}
                      aria-label={`${t("pdfImport.itemLabel")} ${iIdx + 1}`}
                      value={item.title}
                      onChange={(e) => {
                        const weeks = [...draft.weeks];
                        const items = [...week.items];
                        items[iIdx] = { ...item, title: e.target.value };
                        weeks[wIdx] = { ...week, items };
                        setDraft({ ...draft, weeks });
                      }}
                    />
                    {item.sourcePage !== null && (
                      <span className={styles.pageBadge}>
                        {t("pdfImport.pageShort")} {item.sourcePage}
                      </span>
                    )}
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => {
                        const weeks = [...draft.weeks];
                        weeks[wIdx] = { ...week, items: week.items.filter((_, i) => i !== iIdx) };
                        setDraft({ ...draft, weeks });
                      }}
                    >
                      {t("pdfImport.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          ))}

          <div className={styles.actions}>
            <button type="button" className="button" disabled={saving} onClick={() => void saveDraft()}>
              {saving ? t("pdfImport.saving") : t("pdfImport.save")}
            </button>
            <button
              type="button"
              className={styles.ghostBtn}
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              {t("pdfImport.backToInput")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
