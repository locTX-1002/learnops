"use client";

import { toResourceUrl } from "@/features/markdown/links";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { splitAnswers, splitGoal, splitOpening, splitVideo } from "./lesson-guide";
import { LessonVideo } from "./lesson-video";

/** Phần đọc của một bài, dùng chung cho bài đang học và bài xem thử. */
export function LessonText({ descriptionMd }: { descriptionMd: string }) {
  const { t } = usePreferences();
  const { video, markdown } = splitVideo(descriptionMd);
  const guide = splitGoal(markdown);
  const check = splitAnswers(guide.after);
  const lead = video ? splitOpening(guide.before) : { opening: guide.before, rest: "" };
  return (
    <>
      {lead.opening && <Markdown source={lead.opening} />}
      {video && <LessonVideo key={video.id} video={video} />}
      {lead.rest && <Markdown source={lead.rest} />}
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
