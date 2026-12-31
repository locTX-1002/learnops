"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./practice-strip.module.css";

function TileIcon({ id }: { id: "games" | "writing" | "speaking" | "typing" }) {
  if (id === "games") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="6" width="20" height="12" rx="4" />
        <path d="M8 10v4M6 12h4" />
        <circle cx="15.5" cy="11" r="1" />
        <circle cx="18" cy="13" r="1" />
      </svg>
    );
  }
  if (id === "writing") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
        <path d="M13.5 6.5l4 4" />
      </svg>
    );
  }
  if (id === "speaking") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="6" width="20" height="12" rx="2.5" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </svg>
  );
}

function AiIcon({ id }: { id: "pdf" | "quiz" }) {
  if (id === "pdf") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z" />
      <path d="M18 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
    </svg>
  );
}

const AI_TILES = [
  { id: "pdf", href: "/roadmaps/import-pdf", nameKey: "practiceStrip.aiPdfTitle", descKey: "practiceStrip.aiPdfDesc" },
  { id: "quiz", href: "/notes", nameKey: "practiceStrip.aiQuizTitle", descKey: "practiceStrip.aiQuizDesc" },
] as const;

const TILES = [
  { id: "games", href: "/practice/games", accent: "gold", nameKey: "practiceStrip.gamesTitle", descKey: "practiceStrip.gamesDesc" },
  { id: "writing", href: "/practice/writing", accent: "teal", nameKey: "practiceStrip.writingTitle", descKey: "practiceStrip.writingDesc" },
  { id: "speaking", href: "/practice/speaking", accent: "rose", nameKey: "practiceStrip.speakingTitle", descKey: "practiceStrip.speakingDesc" },
  { id: "typing", href: "/practice/typing", accent: "blue", nameKey: "practiceStrip.typingTitle", descKey: "practiceStrip.typingDesc" },
] as const;

export function PracticeStrip() {
  const { t } = usePreferences();

  return (
    <section className={styles.strip} aria-labelledby="practice-strip-title">
      <div className={styles.head}>
        <h2 id="practice-strip-title" className={styles.title}>
          {t("practiceStrip.heading")}
        </h2>
        <p className={styles.sub}>{t("practiceStrip.sub")}</p>
      </div>
      <div className={styles.aiGrid} aria-label={t("practiceStrip.aiHeading")}>
        {AI_TILES.map((tile) => (
          <Link key={tile.href} href={tile.href} className={styles.aiTile}>
            <span className={styles.aiIconBox}>
              <AiIcon id={tile.id} />
            </span>
            <span className={styles.copy}>
              <span className={styles.aiBadge}>AI</span>
              <span className={styles.aiTitle}>{t(tile.nameKey)}</span>
              <span className={styles.aiDesc}>{t(tile.descKey)}</span>
            </span>
          </Link>
        ))}
      </div>
      <div className={styles.grid}>
        {TILES.map((tile) => (
          <Link key={tile.href} href={tile.href} className={styles.tile} data-accent={tile.accent}>
            <span className={styles.iconBox}>
              <TileIcon id={tile.id} />
            </span>
            <span className={styles.copy}>
              <span className={styles.tileName}>{t(tile.nameKey)}</span>
              <span className={styles.tileDesc}>{t(tile.descKey)}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
