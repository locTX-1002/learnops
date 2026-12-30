"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./shortcuts-help.module.css";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

const SHORTCUTS = [
  { keys: ["Ctrl", "K"], labelKey: "shortcuts.search" },
  { keys: ["?"], labelKey: "shortcuts.help" },
  { keys: ["Esc"], labelKey: "shortcuts.dialogClose" },
  { keys: ["Space"], labelKey: "shortcuts.reviewFlip" },
  { keys: ["1–4"], labelKey: "shortcuts.reviewGrade" },
] as const;

export function ShortcutsHelp() {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const close = useCallback(() => {
    dialogRef.current?.close();
    setOpen(false);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== "?" || isEditableTarget(event.target)) return;
      if (document.querySelector("dialog[open]") && !open) return;
      event.preventDefault();
      if (open) close();
      else setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="shortcuts-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
    >
      <div className={styles.head}>
        <h2 id="shortcuts-title">{t("shortcuts.title")}</h2>
        <button type="button" className={styles.closeBtn} onClick={close} aria-label={t("shortcuts.close")}>
          ×
        </button>
      </div>
      <ul className={styles.list}>
        {SHORTCUTS.map((item) => (
          <li key={item.labelKey} className={styles.row}>
            <span>{t(item.labelKey)}</span>
            <span className={styles.keys}>
              {item.keys.map((key) => (
                <kbd key={key} className={styles.kbd}>
                  {key}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
