"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { ErrorLogSummary } from "@/features/error-logs/error-log-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  collectCriterionItemIds,
  MAX_PREFLIGHT_ERRORS,
  mergePreflightErrors,
  readCheckedPreflight,
  toggleCheckedPreflight,
  writeCheckedPreflight,
} from "./error-preflight-data";
import styles from "./error-preflight.module.css";
import { preflightText } from "./error-preflight-texts";
import type { HomeworkCriterion } from "./homework-data";

export function HomeworkErrorPreflight({
  homeworkId,
  criteria,
}: {
  homeworkId: string;
  criteria: readonly HomeworkCriterion[];
}) {
  const { locale } = usePreferences();
  const itemIdsKey = useMemo(() => collectCriterionItemIds(criteria).join(","), [criteria]);
  const requestKey = itemIdsKey ? `${homeworkId}:${itemIdsKey}` : "";
  const [loaded, setLoaded] = useState<{ key: string; errors: ErrorLogSummary[]; checkedIds: string[] }>({
    key: "",
    errors: [],
    checkedIds: [],
  });

  useEffect(() => {
    if (!requestKey || !itemIdsKey) return;
    const ids = itemIdsKey.split(",");
    const controller = new AbortController();
    const saved = readCheckedPreflight(homeworkId);

    void Promise.all(
      ids.map((itemId) =>
        callApi<{ items?: ErrorLogSummary[] }>(
          "GET",
          `error-logs?itemId=${encodeURIComponent(itemId)}&limit=5`,
          locale,
          undefined,
          { signal: controller.signal },
        ),
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const pages = results.map((res) => (res.ok && Array.isArray(res.data?.items) ? res.data.items : []));
      setLoaded({
        key: requestKey,
        errors: mergePreflightErrors(pages, MAX_PREFLIGHT_ERRORS),
        checkedIds: saved,
      });
    });

    return () => {
      controller.abort();
    };
  }, [homeworkId, itemIdsKey, locale, requestKey]);

  const errors = loaded.key === requestKey ? loaded.errors : [];
  const checkedIds = loaded.key === requestKey ? loaded.checkedIds : [];

  if (!requestKey || errors.length === 0) return null;

  const checkedCount = errors.filter((err) => checkedIds.includes(err.id)).length;
  const allChecked = checkedCount === errors.length;

  function handleToggle(errorId: string) {
    const validIds = new Set(errors.map((err) => err.id));
    const pruned = checkedIds.filter((id) => validIds.has(id));
    const next = toggleCheckedPreflight(pruned, errorId);
    setLoaded({ key: requestKey, errors, checkedIds: next });
    writeCheckedPreflight(homeworkId, next);
  }

  return (
    <section className={styles.box} aria-label={preflightText(locale, "regionLabel")}>
      <details>
        <summary className={styles.summary}>
          <span className={styles.summaryInner}>
            <span className={styles.title}>
              {preflightText(locale, "summaryPrefix")} ({errors.length})
            </span>
            {checkedCount > 0 && (
              <span className={styles.badge}>
                {preflightText(locale, "checkedPrefix")} {checkedCount}/{errors.length}
              </span>
            )}
          </span>
        </summary>
        <div className={styles.body}>
          <p className={styles.intro}>{preflightText(locale, "intro")}</p>
          <ul className={styles.list}>
            {errors.map((err) => {
              const checked = checkedIds.includes(err.id);
              const tags = Array.isArray(err.tags) ? err.tags : [];
              return (
                <li key={err.id} className={styles.item}>
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggle(err.id)}
                    />
                    <span className={checked ? styles.checkedText : styles.symptom}>{err.symptom}</span>
                  </label>
                  <div className={styles.meta}>
                    {err.itemTitle && (
                      <span className={styles.metaText}>
                        {preflightText(locale, "fromLesson")}: {err.itemTitle}
                      </span>
                    )}
                    {tags.map((tag) => (
                      <span key={tag} className={styles.tag}>
                        #{tag}
                      </span>
                    ))}
                    <Link className={styles.link} href={`/error-logs/${err.id}`}>
                      {preflightText(locale, "viewFix")}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {allChecked && (
            <p className={styles.done} role="status">
              {preflightText(locale, "allChecked")}
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
