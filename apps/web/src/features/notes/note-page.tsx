"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { backToList } from "@/features/api/list-place";
import type { Problem } from "@/features/auth/auth-client";
import type { DraftBox } from "@/features/drafts/draft-box";
import { useDrafts } from "@/features/drafts/drafts-provider";
import type { Opened } from "@/features/drafts/open-saved";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { GonePage } from "@/features/shell/gone-page";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { noteDraftKey, openNote, type NoteContent, type NoteDetail } from "./note-data";
import { NoteEditor } from "./note-editor";
import { NoteExportBar } from "./note-export-bar";
import styles from "./note-io.module.css";

async function fetchNote(drafts: DraftBox, id: string) {
  const key = noteDraftKey(id);
  await drafts.settled(key);
  // Đọc nháp trước: nếu nháp vừa được lưu và xóa thì bản lấy từ máy chủ ngay sau đó đã có đủ chữ.
  const draft = await drafts.get(key);
  const result = await callApi<NoteDetail>("GET", `notes/${id}`, drafts.locale);
  return { note: openNote(result, draft), result };
}

export function NotePage({ id }: { id: string }) {
  const { t } = usePreferences();
  const drafts = useDrafts();
  const [opened, setOpened] = useState<Opened<NoteContent> | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = useCallback(
    () =>
      fetchNote(drafts, id).then(({ note, result }) => {
        setOpened(note);
        setProblem(note || result.ok ? null : result.problem);
      }),
    [drafts, id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const back = backToList("/notes");
  if (problem?.code === "not_found") return <GonePage href="/notes" back={t("note.back")} />;
  return (
    <article className="note-page">
      <div className={styles.ioBar}>
        <p>
          <Link href={back.href} onClick={back.goingBack}>
            {t("note.back")}
          </Link>
        </p>
        {opened && <NoteExportBar id={id} fallback={opened.content} />}
      </div>
      {opened ? (
        <NoteEditor id={id} opened={opened} />
      ) : problem ? (
        <ProblemMessage problem={problem} onReload={load} />
      ) : (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("note.loading")}</span>
        </div>
      )}
    </article>
  );
}
