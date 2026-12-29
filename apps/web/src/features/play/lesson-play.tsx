"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import styles from "./play.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const ToneTrack = dynamic(() => import("./tone-track").then((module) => module.ToneTrack), {
  ssr: false,
  loading: () => <div className={styles.canvas} aria-hidden="true" />,
});
const ToneResults = dynamic(() => import("./tone-track").then((module) => module.ToneResults));

/** Màn đã dựng trên web. Bài gắn mã khác thì chỉ hiện bài giảng như cũ. */
const GAMES = { "tone-track": { title: "play.toneTrack", Game: ToneTrack, Results: ToneResults } } as const;
type GameKey = keyof typeof GAMES;
const isGame = (key: string | null | undefined): key is GameKey => !!key && Object.hasOwn(GAMES, key);

interface LessonPlayProps {
  itemId: string;
  playKey: string | null | undefined;
  lastResults: PlayResult[] | null;
  isDone: boolean;
  /** Nút đi tiếp hiện khi tàu tới ga. */
  children: ReactNode;
}

export const LessonPlay = ({ playKey, ...props }: LessonPlayProps) => (isGame(playKey) ? <Play {...props} playKey={playKey} /> : null);

function Play({ itemId, playKey, lastResults, isDone, children }: LessonPlayProps & { playKey: GameKey }) {
  const { t, locale } = usePreferences();
  const { title, Game, Results } = GAMES[playKey];
  const [isOpen, setOpen] = useState(!lastResults && !isDone);
  const [latest, setLatest] = useState(lastResults);
  /** Mỗi lượt có mã riêng do trình duyệt sinh, nên gửi lại không thành hai lượt (BR-62). */
  const [ride, setRide] = useState(1);
  const [unsaved, setUnsaved] = useState<{ id: string; play: FinishedPlay; problem: Problem | null } | null>(null);
  const [isSaved, setSaved] = useState(false);

  async function save(id: string, play: FinishedPlay) {
    setUnsaved({ id, play, problem: null });
    const saved = await callApi<object>("PUT", `items/${itemId}/plays/${id}`, locale, play);
    if (!saved.ok) return setUnsaved({ id, play, problem: saved.problem });
    setUnsaved(null);
    setSaved(true);
  }
  function finish(play: FinishedPlay) {
    setLatest(play.results);
    void save(crypto.randomUUID(), play);
  }
  function playAgain() {
    setSaved(false);
    setUnsaved(null);
    setRide(ride + 1);
    setOpen(true);
  }

  return (
    <section className={styles.play} aria-labelledby="play-title">
      <div className={styles.head}>
        <h2 id="play-title">{t(title)}</h2>
        {isOpen ? (
          !isSaved && !unsaved && (
            <button type="button" className="text-link" onClick={() => setOpen(false)}>
              {t("play.skip")}
            </button>
          )
        ) : (
          <button type="button" onClick={playAgain}>
            {t(latest ? "play.again" : "play.start")}
          </button>
        )}
      </div>
      {isOpen ? (
        <Game key={ride} onFinish={finish}>
          {unsaved && (
            <div role="status" className={styles.saving}>
              {unsaved.problem ? (
                <>
                  <p>{t("play.notSaved")}</p>
                  <ProblemMessage problem={unsaved.problem} />
                  <button type="button" onClick={() => void save(unsaved.id, unsaved.play)}>
                    {t("play.retry")}
                  </button>
                </>
              ) : (
                <p>{t("play.saving")}</p>
              )}
            </div>
          )}
          <div className={styles.tools}>
            {children}
            <button type="button" onClick={playAgain}>
              {t("play.again")}
            </button>
          </div>
        </Game>
      ) : (
        latest && (
          <details className={styles.last}>
            <summary>{t("play.last")}</summary>
            <Results results={latest} />
          </details>
        )
      )}
    </section>
  );
}
