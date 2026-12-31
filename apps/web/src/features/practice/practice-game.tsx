"use client";

import { useState } from "react";
import { PLAYS } from "@/features/play/lesson-play";
import playStyles from "@/features/play/play.module.css";
import type { PlayKey } from "@/features/play/play-keys";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { PracticeHeader } from "./practice-header";
import { practiceName, practiceText } from "./practice-texts";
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
      <PracticeHeader id={playKey} />
      <section className={playStyles.play} data-playing aria-label={practiceName(locale, playKey)}>
        <Game key={ride} startsAtOnce onFinish={() => {}}>
          {again}
        </Game>
      </section>
      <p className={styles.gameNote}>{practiceText(locale, "notCounted")}</p>
    </div>
  );
}
