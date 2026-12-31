"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./practice-strip.module.css";

const TILES = [
  { href: "/practice/games", accent: "gold", nameKey: "practiceStrip.gamesTitle", descKey: "practiceStrip.gamesDesc" },
  { href: "/practice/writing", accent: "teal", nameKey: "practiceStrip.writingTitle", descKey: "practiceStrip.writingDesc" },
  { href: "/practice/speaking", accent: "rose", nameKey: "practiceStrip.speakingTitle", descKey: "practiceStrip.speakingDesc" },
  { href: "/practice/typing", accent: "blue", nameKey: "practiceStrip.typingTitle", descKey: "practiceStrip.typingDesc" },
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
      <div className={styles.grid}>
        {TILES.map((tile) => (
          <Link key={tile.href} href={tile.href} className={styles.tile} data-accent={tile.accent}>
            <span className={styles.tileName}>{t(tile.nameKey)}</span>
            <span className={styles.tileDesc}>{t(tile.descKey)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
