"use client";

import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { MessageKey } from "@/i18n";
import type { SaveStatus as Status } from "./autosave";

const STATUS_TEXT: Record<Status, MessageKey> = {
  saved: "note.saved",
  unsaved: "note.unsaved",
  saving: "note.saving",
  retrying: "note.retrying",
  conflict: "note.notSaved",
  rejected: "note.notSaved",
  gone: "note.notSaved",
};

/** text thay cho câu mặc định, ví dụ khi bản mới chưa đủ để lưu. */
export function SaveStatus({ status, text }: { status: Status; text?: string }) {
  const { t } = usePreferences();
  return (
    <p role="status" className="note" data-tone={["saved", "saving", "unsaved"].includes(status) ? undefined : "bad"}>
      {text ?? t(STATUS_TEXT[status])}
    </p>
  );
}

/** Hai tình huống máy chủ không lưu được và gửi lại cũng vô ích: đã bị xóa, hoặc bị từ chối. */
export function SaveBlocked({
  status,
  problem,
  goneText,
  tooLargeText,
  onDiscard,
}: {
  status: Status;
  problem: Problem | null;
  goneText: string;
  tooLargeText: string;
  onDiscard: () => void;
}) {
  const { t } = usePreferences();
  if (status === "gone") {
    return (
      <div role="alert" className="form-message">
        <p>{goneText}</p>
        <button type="button" className="text-link" onClick={onDiscard}>
          {t("note.discard")}
        </button>
      </div>
    );
  }
  if (status !== "rejected" || !problem) return null;
  return (
    <div role="alert" className="form-message">
      <p>{problem.code === "payload_too_large" ? tooLargeText : t("note.refused")}</p>
    </div>
  );
}
