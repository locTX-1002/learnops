"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useId, useState } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { NEW_PATH } from "@/features/error-logs/error-log-data";
import { toResourceUrl } from "@/features/markdown/links";
import { useCreateNote } from "@/features/notes/use-create-note";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import type { ItemDetail } from "./item-detail";

// Bộ đọc markdown nặng, chỉ tải khi có người mở một mục.
const Markdown = dynamic(() => import("@/features/markdown/markdown").then((module) => module.Markdown));

/** Nút và phần nội dung mở ra tại chỗ của một mục học. Tách đôi để mỗi danh sách tự xếp chỗ (TC-210). */
export function useItemDetails({ id, title }: { id: string; title: string }) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const label = t(open ? "item.hideDetails" : "item.showDetails");
  return {
    toggle: (
      <button
        type="button"
        className="text-link item-toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${label}: ${title}`}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
    ),
    panel: open && (
      <div className="item-details" id={panelId}>
        <ItemDetails id={id} />
      </div>
    ),
  };
}

function ItemDetails({ id }: { id: string }) {
  const { t } = usePreferences();
  const { data: item, problem, load } = useApiData<ItemDetail>(`items/${id}`);
  const { create, busy, problem: createProblem } = useCreateNote();
  if (problem) return <ProblemMessage problem={problem} onReload={() => void load()} />;
  if (!item) return <p role="status">{t("item.loading")}</p>;

  const link = item.resourceUrl && toResourceUrl(item.resourceUrl);
  const records = [
    ...item.notes.map((note) => ({ href: `/notes/${note.id}`, kind: t("item.oneNote"), name: note.displayTitle || t("notes.blank") })),
    ...item.errorLogs.map((log) => ({ href: `/error-logs/${log.id}`, kind: t("item.oneError"), name: log.symptom })),
  ];
  return (
    <>
      {link && (
        <p>
          <strong>{t("item.mainResource")}</strong>{" "}
          <a href={link} target="_blank" rel="noopener noreferrer">
            {new URL(link).hostname.replace(/^www\./, "")}
          </a>
        </p>
      )}
      {item.descriptionMd && <Markdown source={item.descriptionMd} />}
      {!link && !item.descriptionMd && <p className="note">{t("item.noGuide")}</p>}
      {records.length > 0 && (
        <ul className="linked">
          {records.map(({ href, kind, name }) => (
            <li key={href}>
              {kind}: <Link href={href}>{name}</Link>
            </li>
          ))}
        </ul>
      )}
      {createProblem && <ProblemMessage problem={createProblem} />}
      <p className="item-actions">
        <button type="button" className="text-link" aria-disabled={busy} onClick={() => create(id)}>
          {t("notes.add")}
        </button>
        <Link href={`${NEW_PATH}?itemId=${id}`}>{t("errorLogs.add")}</Link>
        <Link href={`/items/${id}`}>{t("item.openPage")}</Link>
      </p>
    </>
  );
}
