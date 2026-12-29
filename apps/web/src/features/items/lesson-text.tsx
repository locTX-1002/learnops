"use client";

import { toResourceUrl } from "@/features/markdown/links";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { splitAnswers, splitGoal } from "./lesson-guide";

/** Phần đọc của một bài, dùng chung cho bài đang học và bài xem thử. */
export function LessonText({ descriptionMd }: { descriptionMd: string }) {
  const { t } = usePreferences();
  const guide = splitGoal(descriptionMd);
  const check = splitAnswers(guide.after);
  return (
    <>
      {guide.before && <Markdown source={guide.before} />}
      {guide.goal && (
        <div className="lesson-goal">
          <h3>{t("item.goal")}</h3>
          <Markdown source={guide.goal} />
        </div>
      )}
      {check.before && <Markdown source={check.before} />}
      {check.answers && (
        <details className="lesson-answers">
          <summary>{t("item.answers")}</summary>
          <Markdown source={check.answers} />
        </details>
      )}
      {check.after && <Markdown source={check.after} />}
    </>
  );
}

export function LessonResource({ url }: { url: string }) {
  const link = toResourceUrl(url);
  return link ? (
    <a className="main-resource" href={link} target="_blank" rel="noopener noreferrer">
      <strong>{new URL(link).hostname.replace(/^www\./, "")}</strong> <span>{link}</span>
    </a>
  ) : (
    <p>{url}</p>
  );
}
