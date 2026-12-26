"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type AuthResult } from "./auth-client";
import { FormMessage } from "./form-parts";

type LinkResult = AuthResult<{ email: string }>;

/** Kiểm link trong email rồi mới hiện form. Bước kiểm không tiêu thụ link, chỉ gửi form mới dùng link (FR-01, FR-10). */
export function EmailLinkGate({
  flow,
  token,
  onRestart,
  children,
}: {
  flow: "signup" | "password-reset";
  token: string;
  onRestart: () => void;
  children: (email: string) => ReactNode;
}) {
  const { locale } = usePreferences();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LinkResult | null>(null);
  const [firstLocale] = useState(locale);

  useEffect(() => {
    let active = true;
    postAuth<{ email: string }>(`${flow}/link`, { token }, firstLocale).then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [flow, token, attempt, firstLocale]);

  if (result?.ok) return children(result.data.email);
  return (
    <LinkStatus
      result={result}
      onRestart={onRestart}
      onRetry={() => {
        setResult(null);
        setAttempt(attempt + 1);
      }}
    />
  );
}

function LinkStatus({
  result,
  onRestart,
  onRetry,
}: {
  result: Extract<LinkResult, { ok: false }> | null;
  onRestart: () => void;
  onRetry: () => void;
}) {
  const { t, locale } = usePreferences();
  useRopeScene("coil");
  if (!result) {
    return (
      <div className="auth-form" role="status">
        <h1>{t("signup.linkChecking")}</h1>
      </div>
    );
  }
  const { problem } = result;
  const dead = problem.code === "link_expired" || problem.code === "validation_failed";
  return (
    <div className="auth-form">
      <h1 className="enter">{t("signup.linkFailed")}</h1>
      <FormMessage>
        {t(dead ? "error.link_expired" : problemKey(problem), problemParams(problem, locale, t("error.later")))}
      </FormMessage>
      {problem.code === "already_registered" ? (
        <SceneLink className="button" href="/login">
          {t("nav.login")}
        </SceneLink>
      ) : (
        <button type="button" className="button" onClick={dead ? onRestart : onRetry}>
          {t(dead ? "signup.startAgain" : "signup.tryAgain")}
        </button>
      )}
    </div>
  );
}
