"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { postAuth, problemKey, problemParams, type AuthResult } from "./auth-client";
import { FinishForm } from "./finish-form";
import { FormMessage } from "./form-parts";
import { clearPending } from "./pending-signup";

type LinkResult = AuthResult<{ email: string }>;

/** Mở từ link trong email. Bước kiểm không tiêu thụ link, chỉ gửi form mới dùng link (FR-01). */
export function SetPassword({ token }: { token: string }) {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LinkResult | null>(null);
  const [firstLocale] = useState(locale);

  useEffect(() => {
    let active = true;
    postAuth<{ email: string }>("signup/link", { token }, firstLocale).then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [token, attempt, firstLocale]);

  function restart() {
    clearPending();
    router.push("/signup");
  }

  return (
    <div data-page>
      <title>{t("signup.pageTitle")}</title>
      {result?.ok ? (
        <FinishForm credential={{ linkToken: token }} email={result.data.email} onRestart={restart} />
      ) : (
        <LinkStatus
          result={result}
          onRestart={restart}
          onRetry={() => {
            setResult(null);
            setAttempt(attempt + 1);
          }}
        />
      )}
    </div>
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
