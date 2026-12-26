"use client";

import { useRouter } from "next/navigation";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { EmailLinkGate } from "./email-link-gate";
import { FinishForm } from "./finish-form";
import { clearPending } from "./pending-signup";

/** Mở từ link trong email đăng ký. */
export function SetPassword({ token }: { token: string }) {
  const { t } = usePreferences();
  const router = useRouter();

  function restart() {
    clearPending();
    router.push("/signup");
  }

  return (
    <div data-page>
      <title>{t("signup.pageTitle")}</title>
      <EmailLinkGate flow="signup" token={token} onRestart={restart}>
        {(email) => <FinishForm credential={{ linkToken: token }} email={email} onRestart={restart} />}
      </EmailLinkGate>
    </div>
  );
}
