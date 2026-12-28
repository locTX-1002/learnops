"use client";

import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import { useOptionalLocale } from "@/features/preferences/preferences-provider";
import { normalizeLanguage, tokenizeCode, type TokenKind } from "./highlight";
import styles from "./markdown-pro.module.css";
import { mdText } from "./markdown-texts";

const TOKEN_CLASS: Record<Exclude<TokenKind, "plain">, string> = {
  comment: styles.tokComment!,
  string: styles.tokString!,
  keyword: styles.tokKeyword!,
  number: styles.tokNumber!,
  type: styles.tokType!,
  property: styles.tokProperty!,
};

function extractCode(children: ReactNode): { text: string; className?: string } | null {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return null;
  const raw = children.props.children;
  if (typeof raw === "string") return { text: raw, className: children.props.className };
  if (Array.isArray(raw) && raw.every((part) => typeof part === "string")) {
    return { text: raw.join(""), className: children.props.className };
  }
  return null;
}

export function CodeBlock({ children }: { children?: ReactNode }) {
  const locale = useOptionalLocale();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const extracted = extractCode(children);
  const rawText = extracted?.text ?? "";
  const lang = normalizeLanguage(extracted?.className);

  function scheduleReset() {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopyState("idle"), 2_000);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    scheduleReset();
  }

  const label =
    copyState === "copied"
      ? mdText(locale, "copied")
      : copyState === "failed"
        ? mdText(locale, "copyFailed")
        : mdText(locale, "copy");

  const renderedCode =
    extracted && lang && lang.id !== "plain" ? (
      <code className={extracted.className}>
        {tokenizeCode(rawText, lang.id).map((token, index) =>
          token.kind === "plain" ? (
            token.text
          ) : (
            <span key={index} className={TOKEN_CLASS[token.kind]}>
              {token.text}
            </span>
          ),
        )}
      </code>
    ) : (
      children
    );

  return (
    <div className={styles.codeWrap}>
      <div className={styles.codeHead}>
        <span className={styles.codeLang}>{lang?.label ?? mdText(locale, "codeBlock")}</span>
        <button type="button" className={styles.copyBtn} onClick={() => void handleCopy()}>
          {label}
        </button>
        <span className="visually-hidden" role="status">
          {copyState === "idle" ? "" : label}
        </span>
      </div>
      <pre tabIndex={0} className={styles.codePre}>
        {renderedCode}
      </pre>
    </div>
  );
}
