"use client";

import { useEffect, useRef } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";

export function LogoutDialog({
  count,
  onConfirm,
  onClose,
}: {
  count: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="logout-title" onCancel={onClose}>
      <h2 id="logout-title">{t("logout.unsavedTitle", { count })}</h2>
      <p>{t("logout.unsavedBody")}</p>
      <div className="dialog-actions">
        <button type="button" className="quiet" onClick={onConfirm}>
          {t("dashboard.logout")}
        </button>
        <button type="button" className="button" onClick={onClose}>
          {t("logout.stay")}
        </button>
      </div>
    </dialog>
  );
}
