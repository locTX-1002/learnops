"use client";

import { problemKey, problemParams, type Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";

export function ProblemMessage({ problem, onReload }: { problem: Problem; onReload?: () => void }) {
  const { t, locale } = usePreferences();
  const key =
    problem.code === "version_conflict"
      ? "roadmap.changedElsewhere"
      : problem.code === "not_found"
        ? "roadmap.gone"
        : problemKey(problem);
  return (
    <div role="alert" className="form-message">
      <p>{t(key, problemParams(problem, locale, t("error.later")))}</p>
      {onReload && (
        <button type="button" className="text-link" onClick={onReload}>
          {t("dashboard.retry")}
        </button>
      )}
    </div>
  );
}
