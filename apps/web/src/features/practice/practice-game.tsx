"use client";

import Link from "next/link";
import { useState } from "react";
import { PLAYS } from "@/features/play/lesson-play";
import playStyles from "@/features/play/play.module.css";
import type { PlayKey } from "@/features/play/play-keys";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { practiceHint, practiceName, practiceText } from "./practice-texts";
import styles from "./practice.module.css";

/** Chơi một trò ngoài bài học. Không gửi kết quả, vì lượt chơi chỉ được ghi theo bài. */
export function PracticeGame({ playKey }: { playKey: PlayKey }) {
  const { locale } = usePreferences();
  const [ride, setRide] = useState(1);
  const { Game } = PLAYS[playKey];
  const again = (
    <button type="button" onClick={() => setRide(ride + 1)}>
      {practiceText(locale, "again")}
    </button>
  );

  return (
    <div className={styles.page}>
      <Link href="/practice">{practiceText(locale, "back")}</Link>
      <div className={styles.gameHead}>
        <div>
          <h1>{practiceName(locale, playKey)}</h1>
          <p>{practiceHint(locale, playKey)}</p>
        </div>
      </div>
      <section className={playStyles.play} data-playing aria-label={practiceName(locale, playKey)}>
        <Game key={ride} startsAtOnce onFinish={() => {}}>
          {again}
        </Game>
      </section>
      <p className={styles.gameNote}>{practiceText(locale, "notCounted")}</p>
    </div>
  );
}
