"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { AiConsentDialog } from "./ai-consent-dialog";
import { streamAiChat, type AiStatus, type CopilotMode } from "./ai-data";
import { AI_QUICK_LABELS, AI_QUICK_PROMPTS } from "./ai-quick-prompts";
import styles from "./ai.module.css";

export function CopilotDrawer({
  mode,
  contextText,
}: {
  mode: CopilotMode;
  contextText: string;
}) {
  const { t, locale } = usePreferences();
  const localeRef = useRef(locale);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [byokKey, setByokKey] = useState("");
  const [answer, setAnswer] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    callApi<AiStatus>("GET", "ai/status", localeRef.current).then((res) => {
      if (!active || !res.ok) return;
      if (typeof res.data?.enabled === "boolean" && typeof res.data?.usedPercent === "number") {
        setStatus(res.data);
      }
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, []);

  if (!status || !status.enabled) return null;

  function openDrawer() {
    if (!status) return;
    if (!status.consented) {
      setShowConsent(true);
      return;
    }
    setOpen(true);
  }

  function stopStream() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }

  async function sendPrompt(rawMessage: string) {
    const message = rawMessage.trim();
    if (!message || streaming) return;
    setError(null);
    setAnswer("");
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const result = await streamAiChat({
      message,
      contextText,
      mode,
      locale,
      byokKey,
      signal: controller.signal,
      onDelta: (chunk) => setAnswer((prev) => prev + chunk),
    });

    abortRef.current = null;
    setStreaming(false);
    if (!result.ok && result.code !== "aborted") {
      if (result.code === "ai_consent_required") {
        setShowConsent(true);
      } else {
        setError(t(problemKey({ status: result.status, code: result.code, errors: {} }), problemParams({ status: result.status, code: result.code, errors: {} }, locale, t("error.later"))));
      }
    }
  }

  async function submitPrompt(event: FormEvent) {
    event.preventDefault();
    await sendPrompt(prompt);
  }

  const quickPrompts = AI_QUICK_PROMPTS[locale][mode];

  return (
    <div className={styles.copilotTriggerWrap}>
      <button type="button" className="quiet" onClick={openDrawer} disabled={status.regionBlocked}>
        {t("ai.openCopilot")}
      </button>

      {open && (
        <aside className={styles.drawer} aria-label={t("ai.copilotTitle")}>
          <div className={styles.row}>
            <h2>{t("ai.copilotTitle")}</h2>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                stopStream();
                setOpen(false);
              }}
            >
              {t("undo.close")}
            </button>
          </div>

          <div className={styles.drawerBody}>
            <p className={styles.muted}>{t(`ai.mode.${mode}`)}</p>
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            {answer && (
              <div className={styles.answerBox} role="region" aria-live="polite" aria-label={t("ai.responseLabel")}>
                <Markdown source={answer} />
              </div>
            )}
            {streaming && !answer && <p role="status" className={styles.muted}>{t("ai.thinking")}</p>}
          </div>

          <div className={styles.quickChips} role="group" aria-label={AI_QUICK_LABELS[locale]}>
            {quickPrompts.map((chip) => (
              <button
                key={chip.label}
                type="button"
                className={styles.quickChip}
                disabled={streaming}
                onClick={() => {
                  setPrompt(chip.prompt);
                  void sendPrompt(chip.prompt);
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void submitPrompt(e)} className={styles.drawerForm}>
            <label htmlFor="ai-copilot-prompt">{t("ai.promptLabel")}</label>
            <textarea
              id="ai-copilot-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("ai.promptPlaceholder")}
            />
            <details>
              <summary className={styles.muted}>{t("ai.byokSummary")}</summary>
              <label htmlFor="ai-byok-key" className="visually-hidden">
                {t("ai.byokLabel")}
              </label>
              <input
                id="ai-byok-key"
                type="password"
                autoComplete="off"
                value={byokKey}
                onChange={(e) => setByokKey(e.target.value)}
                placeholder={t("ai.byokPlaceholder")}
              />
            </details>
            <div className={styles.actions}>
              <button type="submit" className="button" disabled={streaming || !prompt.trim()}>
                {t("ai.send")}
              </button>
              {streaming && (
                <button type="button" className="quiet" onClick={stopStream}>
                  {t("ai.stop")}
                </button>
              )}
            </div>
          </form>
        </aside>
      )}

      {showConsent && (
        <AiConsentDialog
          onAccepted={() => {
            setShowConsent(false);
            setStatus({ ...status, consented: true });
            setOpen(true);
          }}
          onCancel={() => setShowConsent(false)}
        />
      )}
    </div>
  );
}
