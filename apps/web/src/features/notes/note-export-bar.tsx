"use client";

import { useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { isNoteContent, noteDraftKey, noteName, type NoteContent, type NoteDetail } from "./note-data";
import { buildNoteHtmlExport, buildNoteMarkdownExport, downloadTextFile, safeExportFilename } from "./note-io";
import { NOTE_IO_TEXTS } from "./note-io-texts";
import styles from "./note-io.module.css";

export function NoteExportBar({ id, fallback }: { id: string; fallback: NoteContent }) {
  const { locale } = usePreferences();
  const texts = NOTE_IO_TEXTS[locale];
  const drafts = useDrafts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolveLatest(): Promise<Pick<NoteContent, "title" | "contentMd"> | null> {
    const draft = await drafts.get(noteDraftKey(id));
    if (draft && isNoteContent(draft.content)) {
      return { title: draft.content.title, contentMd: draft.content.contentMd };
    }
    const res = await callApi<NoteDetail>("GET", `notes/${id}`, locale);
    if (res.ok) {
      return { title: res.data.title ?? "", contentMd: res.data.contentMd };
    }
    return { title: fallback.title, contentMd: fallback.contentMd };
  }

  async function handleExport(ext: "md" | "html") {
    setBusy(true);
    setError(null);
    try {
      const note = await resolveLatest();
      if (!note) {
        setError(texts.errors.export_failed);
        return;
      }
      const name = noteName(note) || texts.untitled;
      if (ext === "md") {
        downloadTextFile(
          safeExportFilename(name, "md"),
          buildNoteMarkdownExport(note),
          "text/markdown;charset=utf-8",
        );
      } else {
        downloadTextFile(
          safeExportFilename(name, "html"),
          buildNoteHtmlExport(note, locale),
          "text/html;charset=utf-8",
        );
      }
    } catch {
      setError(texts.errors.export_failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.ioActions} role="group" aria-label={texts.exportGroup}>
        <button type="button" className="quiet" disabled={busy} onClick={() => void handleExport("md")}>
          {busy ? texts.exporting : texts.exportMd}
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={() => void handleExport("html")}>
          {texts.exportHtml}
        </button>
        <button type="button" className="quiet" onClick={() => window.print()}>
          {texts.printPdf}
        </button>
      </div>
      {error && (
        <p role="alert" className={styles.ioError}>
          {error}
        </p>
      )}
    </>
  );
}
