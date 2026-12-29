"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent } from "react";
import { callApi } from "@/features/api/api-client";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { sendNote } from "./note-data";
import { parseImportedTextFile } from "./note-io";
import { NOTE_IO_TEXTS } from "./note-io-texts";
import styles from "./note-io.module.css";

export function NoteImportButton({
  itemId,
  onError,
}: {
  itemId: string | null;
  onError: (message: string | null) => void;
}) {
  const { locale, t } = usePreferences();
  const texts = NOTE_IO_TEXTS[locale];
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    onError(null);
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = parseImportedTextFile(file.name, bytes);
      if (!parsed.ok) {
        onError(texts.errors[parsed.error]);
        return;
      }

      const created = await callApi<{ id: string; version: number }>("POST", "notes", locale, { itemId });
      if (!created.ok) {
        onError(t(problemKey(created.problem), problemParams(created.problem, locale, t("error.later"))));
        return;
      }

      const saved = await sendNote(
        created.data.id,
        { title: parsed.title, contentMd: parsed.contentMd, itemId, itemTitle: null },
        created.data.version,
        false,
        locale,
      );
      if (saved.kind === "saved") {
        router.push(`/notes/${created.data.id}`);
        return;
      }
      onError(texts.errors.export_failed);
    } catch {
      onError(t("error.network"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.importWrap}>
      <input
        ref={inputRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        className={styles.hiddenInput}
        tabIndex={-1}
        aria-label={texts.importHint}
        onChange={(event) => void handleFileChange(event)}
      />
      <button
        type="button"
        className="quiet"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? texts.importing : texts.importButton}
      </button>
    </div>
  );
}
