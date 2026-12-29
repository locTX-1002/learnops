"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { callApi } from "@/features/api/api-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "@/features/roadmaps/actions-menu";
import { isNoteContent, noteDraftKey, noteName, type NoteContent, type NoteDetail } from "./note-data";
import { NoteDocument, buildNoteHtmlExport } from "./note-html";
import { buildNoteMarkdownExport, downloadTextFile, safeExportFilename } from "./note-io";
import { NOTE_IO_TEXTS } from "./note-io-texts";
import styles from "./note-io.module.css";

type NoteText = Pick<NoteContent, "title" | "contentMd">;

export function NoteExportBar({ id, fallback }: { id: string; fallback: NoteContent }) {
  const { locale } = usePreferences();
  const texts = NOTE_IO_TEXTS[locale];
  const drafts = useDrafts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [printing, setPrinting] = useState<NoteText | null>(null);

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);

  async function resolveLatest(): Promise<NoteText> {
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

  async function handleExport(ext: "md" | "html" | "print") {
    setBusy(true);
    setError(null);
    try {
      const note = await resolveLatest();
      if (ext === "print") return setPrinting(note);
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
          await buildNoteHtmlExport(note, locale),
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
      <div className={styles.download}>
      <ActionsMenu id="menu-note-export" label={texts.exportGroup} text={busy ? texts.exporting : texts.download}>
        <button type="button" disabled={busy} onClick={() => void handleExport("print")}>
          {texts.printPdf}
        </button>
        <button type="button" disabled={busy} onClick={() => void handleExport("md")}>
          {texts.exportMd}
        </button>
        <button type="button" disabled={busy} onClick={() => void handleExport("html")}>
          {texts.exportHtml}
        </button>
      </ActionsMenu>
      </div>
      {printing &&
        createPortal(
          <div className="print-note markdown">
            <NoteDocument note={printing} />
          </div>,
          document.body,
        )}
      {error && (
        <p role="alert" className={styles.ioError}>
          {error}
        </p>
      )}
    </>
  );
}
