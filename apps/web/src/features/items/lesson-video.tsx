"use client";

import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonVideoInfo } from "./lesson-guide";
import styles from "./lesson-video.module.css";

/** Khung chiếu clip YouTube: tự vẽ khung chờ, chỉ kết nối YouTube khi người học bấm phát. */
export function LessonVideo({ video }: { video: LessonVideoInfo }) {
  const { t } = usePreferences();
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (playing) frameRef.current?.focus();
  }, [playing]);

  const embedUrl = `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`;
  // Bài viết "[tên clip](link) của <kênh>": đứng riêng một dòng thì cần thêm chủ ngữ.
  const note = /^(của|by) /.test(video.note) ? `Video ${video.note}` : video.note;
  const metaText = [video.duration, video.language].filter(Boolean).join(", ");

  return (
    <figure className={styles.wrap}>
      <div className={styles.stage}>
        {playing ? (
          <iframe
            ref={frameRef}
            className={styles.frame}
            src={embedUrl}
            title={video.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button
            type="button"
            className={styles.poster}
            onClick={() => setPlaying(true)}
          >
            <svg
              className={styles.backdrop}
              aria-hidden="true"
              viewBox="0 0 640 360"
              preserveAspectRatio="xMidYMid slice"
              fill="none"
            >
              <g stroke="currentColor" strokeWidth="1.2">
                <path d="M0 90H640M0 180H640M0 270H640" />
                <path d="M128 0V360M256 0V360M384 0V360M512 0V360" />
                <circle cx="320" cy="180" r="88" strokeDasharray="6 8" />
                <path d="M40 320L600 40" strokeDasharray="4 10" />
              </g>
            </svg>
            <span className={styles.metaRow}>
              <span className={styles.eyebrow}>{t("item.video")}</span>
              {video.duration && (
                <span className={`${styles.chip} ${styles.duration}`}>{video.duration}</span>
              )}
              {video.language && <span className={styles.chip}>{video.language}</span>}
            </span>
            <span className={styles.playPill}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                <path d="M7.5 5.2v13.6a1 1 0 0 0 1.52.85l10.9-6.8a1 1 0 0 0 0-1.7L9.02 4.35a1 1 0 0 0-1.52.85Z" />
              </svg>
              <span>{t("item.videoPlay")}</span>
            </span>
            <span className={styles.title}>{video.title}</span>
          </button>
        )}
      </div>
      <figcaption className={styles.caption}>
        <div className={styles.captionText}>
          {playing && (
            <p className={styles.playingTitle}>
              {video.title}
              {metaText ? ` (${metaText})` : ""}
            </p>
          )}
          {note && <p className={styles.note}>{note}</p>}
          <p className={styles.notice}>{t("item.videoNotice")}</p>
        </div>
        <a
          className={styles.external}
          href={video.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>{t("item.videoWatchOnYouTube")}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 5h5v5" />
            <path d="M10 14 19 5" />
            <path d="M19 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4" />
          </svg>
        </a>
      </figcaption>
    </figure>
  );
}
