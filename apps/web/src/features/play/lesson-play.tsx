"use client";

import dynamic from "next/dynamic";
import { useRef, useState, type ReactNode } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import { isPlayable, type PlayKey } from "./play-keys";
import styles from "./play.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const ToneTrack = dynamic(() => import("./tone-track").then((module) => module.ToneTrack), {
  ssr: false,
  loading: () => <div className={styles.canvas} aria-hidden="true" />,
});
const ToneResults = dynamic(() => import("./tone-track").then((module) => module.ToneResults));

const ErdStations = dynamic(() => import("./erd-stations").then((module) => module.ErdStations), {
  ssr: false,
  loading: () => <div className={styles.erdLoading} aria-hidden="true" />,
});
const ErdResults = dynamic(() => import("./erd-stations").then((module) => module.ErdResults));

const BugHunt = dynamic(() => import("@/features/bug-hunt/bug-hunt-game").then((module) => module.BugHuntLesson), { ssr: false });
const BugHuntResults = dynamic(() => import("@/features/bug-hunt/bug-hunt-game").then((module) => module.BugHuntResults));
const HttpLesson = dynamic(() => import("./http-lesson").then((module) => module.HttpLesson), { ssr: false });
const HttpResults = dynamic(() => import("./http-lesson").then((module) => module.HttpResults));
const LoadLesson = dynamic(() => import("./load-lesson").then((module) => module.LoadLesson), { ssr: false });
const LoadResults = dynamic(() => import("./load-lesson").then((module) => module.LoadResults));
const PromptLab = dynamic(() => import("@/features/bug-hunt/prompt-lab-game").then((module) => module.PromptLabLesson), { ssr: false });
const PromptLabResults = dynamic(() => import("@/features/bug-hunt/prompt-lab-game").then((module) => module.PromptLabResults));
const MinimalPairs = dynamic(() => import("./minimal-pairs-game").then((module) => module.MinimalPairsLesson), { ssr: false });
const MinimalPairsResults = dynamic(() => import("./minimal-pairs-game").then((module) => module.MinimalPairsResults));
const KanaMatch = dynamic(() => import("./kana-match-game").then((module) => module.KanaMatchLesson), { ssr: false });
const KanaMatchResults = dynamic(() => import("./kana-match-game").then((module) => module.KanaMatchResults));
const ToneSandhi = dynamic(() => import("./tone-sandhi-game").then((module) => module.ToneSandhiLesson), { ssr: false });
const ToneSandhiResults = dynamic(() => import("./tone-sandhi-game").then((module) => module.ToneSandhiResults));
const StrokeRace = dynamic(() => import("./stroke-race-game").then((module) => module.StrokeRaceLesson), { ssr: false });
const StrokeRaceResults = dynamic(() => import("./stroke-race-game").then((module) => module.StrokeRaceResults));
const ShadowingBeat = dynamic(() => import("./shadowing-beat-game").then((module) => module.ShadowingBeatLesson), { ssr: false });
const ShadowingBeatResults = dynamic(() => import("./shadowing-beat-game").then((module) => module.ShadowingBeatResults));
const SentenceSwitchyard = dynamic(() => import("./sentence-switchyard-game").then((module) => module.SentenceSwitchyardLesson), { ssr: false });
const SentenceSwitchyardResults = dynamic(() => import("./sentence-switchyard-game").then((module) => module.SentenceSwitchyardResults));
const GitConflict = dynamic(() => import("./git-conflict-game").then((module) => module.GitConflictLesson), { ssr: false });
const GitConflictResults = dynamic(() => import("./git-conflict-game").then((module) => module.GitConflictResults));
const SqlOptimizer = dynamic(() => import("./sql-optimizer-game").then((module) => module.SqlOptimizerLesson), { ssr: false });
const SqlOptimizerResults = dynamic(() => import("./sql-optimizer-game").then((module) => module.SqlOptimizerResults));
const CiDomino = dynamic(() => import("./ci-domino-game").then((module) => module.CiDominoLesson), { ssr: false });
const CiDominoResults = dynamic(() => import("./ci-domino-game").then((module) => module.CiDominoResults));

/** opensItself: vào bài là mở sẵn. Trò tính giờ thì phải chờ bấm, để đồng hồ không chạy khi bạn còn đang đọc. */
export const PLAYS = {
  "tone-track": { title: "play.toneTrack", invite: "play.toneTrackInvite", Game: ToneTrack, Results: ToneResults, opensItself: true },
  "erd-stations": { title: "play.erd", invite: "play.erdInvite", Game: ErdStations, Results: ErdResults, opensItself: true },
  "bug-hunt": { title: "play.bugHunt", invite: "play.bugHuntInvite", Game: BugHunt, Results: BugHuntResults, opensItself: false },
  "http-microscope": { title: "play.http", invite: "play.httpInvite", Game: HttpLesson, Results: HttpResults, opensItself: false },
  "load-balancer": { title: "play.load", invite: "play.loadInvite", Game: LoadLesson, Results: LoadResults, opensItself: false },
  "prompt-lab": { title: "play.promptLab", invite: "play.promptLabInvite", Game: PromptLab, Results: PromptLabResults, opensItself: false },
  "minimal-pairs": { title: "play.minimalPairs", invite: "play.minimalPairsInvite", Game: MinimalPairs, Results: MinimalPairsResults, opensItself: false },
  "kana-match": { title: "play.kanaMatch", invite: "play.kanaMatchInvite", Game: KanaMatch, Results: KanaMatchResults, opensItself: false },
  "tone-sandhi": { title: "play.toneSandhi", invite: "play.toneSandhiInvite", Game: ToneSandhi, Results: ToneSandhiResults, opensItself: false },
  "stroke-race": { title: "play.strokeRace", invite: "play.strokeRaceInvite", Game: StrokeRace, Results: StrokeRaceResults, opensItself: false },
  "shadowing-beat": { title: "play.shadowingBeat", invite: "play.shadowingBeatInvite", Game: ShadowingBeat, Results: ShadowingBeatResults, opensItself: false },
  "sentence-switchyard": { title: "play.sentenceSwitchyard", invite: "play.sentenceSwitchyardInvite", Game: SentenceSwitchyard, Results: SentenceSwitchyardResults, opensItself: false },
  "git-conflict": { title: "play.gitConflict", invite: "play.gitConflictInvite", Game: GitConflict, Results: GitConflictResults, opensItself: false },
  "sql-optimizer": { title: "play.sqlOptimizer", invite: "play.sqlOptimizerInvite", Game: SqlOptimizer, Results: SqlOptimizerResults, opensItself: false },
  "ci-domino": { title: "play.ciDomino", invite: "play.ciDominoInvite", Game: CiDomino, Results: CiDominoResults, opensItself: false },
} as const satisfies Record<PlayKey, object>;

interface LessonPlayProps {
  itemId: string;
  playKey: string | null | undefined;
  lastResults: PlayResult[] | null;
  isDone: boolean;
  /** Nút đi tiếp hiện khi tàu tới ga. */
  children: ReactNode;
}

export const LessonPlay = ({ playKey, ...props }: LessonPlayProps) => (isPlayable(playKey) ? <Play {...props} playKey={playKey} /> : null);

function Play({ itemId, playKey, lastResults, isDone, children }: LessonPlayProps & { playKey: PlayKey }) {
  const { t, locale } = usePreferences();
  const { title, invite, Game, Results, opensItself } = PLAYS[playKey];
  const sectionRef = useRef<HTMLElement>(null);
  const [isOpen, setOpen] = useState(opensItself && !lastResults && !isDone);
  const [latest, setLatest] = useState(lastResults);
  /** Mỗi lượt có mã riêng do trình duyệt sinh, nên gửi lại không thành hai lượt (BR-62). */
  const [ride, setRide] = useState(1);
  /** Đã bấm nút chơi thì tàu chạy luôn, không bắt bấm thêm lần nữa. */
  const [startsAtOnce, setStartsAtOnce] = useState(false);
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
    setStartsAtOnce(true);
    setOpen(true);
    // Chờ tờ bài học giãn ra rồi mới đưa trò chơi lên đầu màn hình.
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: "start" }));
  }

  return (
    <section
      ref={sectionRef}
      className={styles.play}
      data-lesson-play=""
      data-playing={isOpen || undefined}
      data-saved={isSaved || undefined}
      aria-labelledby="play-title"
    >
      <div className={styles.head}>
        <h2 id="play-title">{t(title)}</h2>
        {isOpen ? (
          !isSaved && !unsaved && (
            <button type="button" className="text-link" onClick={() => setOpen(false)}>
              {t("play.skip")}
            </button>
          )
        ) : (
          <button type="button" className={latest ? undefined : "button"} onClick={playAgain}>
            {t(latest ? "play.again" : "play.start")}
          </button>
        )}
        {!isOpen && !latest && <p>{t(invite)}</p>}
      </div>
      {isOpen ? (
        <Game key={ride} startsAtOnce={startsAtOnce} onFinish={finish}>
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
