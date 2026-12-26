"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ropeBus } from "@/features/ropes/rope-bus";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { postAuth, problemKey, problemParams, type Problem, type SignedInUser } from "./auth-client";
import { EmailLinkGate } from "./email-link-gate";
import { FormMessage, SubmitButton } from "./form-parts";
import { NewPasswordFields, useNewPassword } from "./new-password";
import { HOME_AFTER_LOGIN } from "./return-to";

/** Mở từ link trong email đặt lại mật khẩu. */
export function ResetPassword({ token }: { token: string }) {
  const { t } = usePreferences();
  const router = useRouter();
  const restart = () => router.push("/forgot-password");
  return (
    <div data-page>
      <title>{t("reset.pageTitle")}</title>
      <EmailLinkGate flow="password-reset" token={token} onRestart={restart}>
        {(email) => <ResetForm token={token} email={email} onRestart={restart} />}
      </EmailLinkGate>
    </div>
  );
}

function ResetForm({ token, email, onRestart }: { token: string; email: string; onRestart: () => void }) {
  const { t, locale, adoptAccount } = usePreferences();
  const router = useRouter();
  const secret = useNewPassword();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useRopeScene("braid");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setProblem(null);
    if (secret.firstWrong) {
      ropeBus.mistake();
      secret.firstWrong.current?.focus();
      return;
    }
    setBusy(true);
    const result = await postAuth<{ user: SignedInUser }>(
      "password-reset/complete",
      { token, password: secret.password },
      locale,
    );
    if (result.ok) {
      adoptAccount(result.data.user);
      router.replace(HOME_AFTER_LOGIN);
      return;
    }
    setBusy(false);
    ropeBus.mistake();
    if (result.problem.code === "password_pwned") secret.markLeaked();
    else setProblem(result.problem);
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <h1 className="enter">{t("reset.title")}</h1>
      <p className="enter">{t("reset.body", { email })}</p>
      <NewPasswordFields state={secret} checked={checked} />
      <div className="enter">
        {problem && (
          <FormMessage>
            <p>{t(problemKey(problem), problemParams(problem, locale, t("error.later")))}</p>
            {problem.code === "link_expired" && (
              <button type="button" className="text-link" onClick={onRestart}>
                {t("signup.startAgain")}
              </button>
            )}
          </FormMessage>
        )}
        <SubmitButton busy={busy} disabled={!secret.longEnough}>
          {t("reset.submit")}
        </SubmitButton>
      </div>
    </form>
  );
}
