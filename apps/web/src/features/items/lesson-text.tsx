"use client";

import { toResourceUrl } from "@/features/markdown/links";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonRecord } from "./in-lesson-types";
import type { LessonSectionBlocks, MarkdownBlock } from "./lesson-blocks";
import { splitAnswers, splitGoal, splitOpening, splitVideo } from "./lesson-guide";
import { MarginClipButton, MarginStubList } from "./lesson-margin-stub";
import styles from "./lesson-notes.module.css";
import { LessonVideo } from "./lesson-video";

export interface LessonMarginProps {
  blocks: LessonSectionBlocks;
  byBlock: ReadonlyMap<string, LessonRecord[]>;
  onOpenClip: (blockId: string, trigger: HTMLButtonElement) => void;
}

function MarginBlocks({
  items,
  byBlock,
  onOpenClip,
}: {
  items: readonly MarkdownBlock[];
  byBlock: ReadonlyMap<string, LessonRecord[]>;
  onOpenClip: (blockId: string, trigger: HTMLButtonElement) => void;
}) {
  return items.map((block) => (
    <div key={block.id} className={styles.lessonBlock} data-lesson-block={block.id} data-heading={block.isHeading || undefined}>
      <div className={styles.blockContent} data-block-content="">
        <Markdown source={block.markdown} />
      </div>
      <div className={styles.marginGutter} data-margin-gutter="">
        {!block.isHeading && <MarginClipButton blockId={block.id} onOpenClip={onOpenClip} />}
        <MarginStubList records={byBlock.get(block.id) ?? []} />
      </div>
    </div>
  ));
}

/** Phần đọc của một bài, dùng chung cho bài đang học và bài xem thử. */
export function LessonText({ descriptionMd, margin }: { descriptionMd: string; margin?: LessonMarginProps }) {
  const { t } = usePreferences();

  if (margin) {
    const { blocks, byBlock, onOpenClip } = margin;
    return (
      <>
        <MarginBlocks items={blocks.opening} byBlock={byBlock} onOpenClip={onOpenClip} />
        {blocks.video && <LessonVideo key={blocks.video.id} video={blocks.video} />}
        <MarginBlocks items={blocks.rest} byBlock={byBlock} onOpenClip={onOpenClip} />
        {blocks.goal && (
          <div className={styles.lessonBlock} data-lesson-block={blocks.goal.id}>
            <div className={styles.blockContent} data-block-content="">
              <div className="lesson-goal">
                <h3>{t("item.goal")}</h3>
                <Markdown source={blocks.goal.markdown} />
              </div>
            </div>
            <div className={styles.marginGutter} data-margin-gutter="">
              <MarginClipButton blockId={blocks.goal.id} onOpenClip={onOpenClip} />
              <MarginStubList records={byBlock.get(blocks.goal.id) ?? []} />
            </div>
          </div>
        )}
        <MarginBlocks items={blocks.beforeAnswers} byBlock={byBlock} onOpenClip={onOpenClip} />
        {blocks.answers && (
          <details className="lesson-answers">
            <summary>{t("item.answers")}</summary>
            <Markdown source={blocks.answers} />
          </details>
        )}
        <MarginBlocks items={blocks.afterAnswers} byBlock={byBlock} onOpenClip={onOpenClip} />
      </>
    );
  }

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
