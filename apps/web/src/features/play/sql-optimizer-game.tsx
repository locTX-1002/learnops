"use client";

import { useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import playStyles from "./play.module.css";
import { ResultList } from "./result-list";
import { buildOrderedResults, SQL_OPTIMIZER_KEYS } from "./six-games-data";
import { Home, Piece, Slot, TurnoutIcon, type Bench } from "./slow-query-pieces";
import { isStill, useRide } from "./slow-query-ride";
import {
  LAST_MIDNIGHT,
  MATCHING_WAGONS,
  MIDNIGHTS,
  moveId,
  outcomeOf,
  PIECES,
  PLACES,
  WANTED_DAY_WAGON,
  type LevelKey,
  type Move,
  type PieceId,
  type PlaceId,
} from "./slow-query-rules";
import { CopyScene, DayStrip, TripScene, YardScene } from "./slow-query-scene";
import { SLOW_QUERY_TEXTS, type SlowQueryTexts } from "./slow-query-texts";
import styles from "./slow-query.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

/** Trò "Sửa truy vấn chậm": đặt cách sửa vào đúng chỗ rồi cho tàu chạy để thấy PostgreSQL phải làm gì. */
export function SqlOptimizerLesson({ onFinish, children }: { startsAtOnce: boolean; onFinish: (play: FinishedPlay) => void; children?: ReactNode }) {
  const texts = SLOW_QUERY_TEXTS[usePreferences().locale];
  const [index, setIndex] = useState(0);
  const [misses, setMisses] = useState<Record<string, number>>({});
  const [results, setResults] = useState<PlayResult[] | null>(null);

  if (results) {
    return (
      <div className={playStyles.end}>
        <h3 tabIndex={-1} ref={focusOnce}>
          {texts.done}
        </h3>
        <SqlOptimizerResults results={results} />
        <div className={playStyles.tools}>{children}</div>
      </div>
    );
  }

  const level = SQL_OPTIMIZER_KEYS[index]!;
  function goOn() {
    if (index + 1 < SQL_OPTIMIZER_KEYS.length) return setIndex(index + 1);
    const done = buildOrderedResults(SQL_OPTIMIZER_KEYS, misses);
    setResults(done);
    onFinish({ results: done, track: null });
  }
  return (
    <Level
      key={level}
      level={level}
      index={index}
      onMiss={() => setMisses((before) => ({ ...before, [level]: (before[level] ?? 0) + 1 }))}
      onNext={goOn}
    />
  );
}

const focusOnce = (element: HTMLElement | null) => element?.focus({ preventScroll: true });

function Level({ level, index, onMiss, onNext }: { level: LevelKey; index: number; onMiss: () => void; onNext: () => void }) {
  const { locale } = usePreferences();
  const texts = SLOW_QUERY_TEXTS[locale];
  const text = texts.levels[level];
  const number = (value: number) => value.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");

  const [move, setMove] = useState<Move>(null);
  const [held, setHeld] = useState<PieceId | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  /** Các cách đã cho chạy, theo thứ tự. Câu gốc luôn đứng đầu. */
  const [tried, setTried] = useState<Move[]>([null]);
  const outcome = outcomeOf(level, move);
  const { stage, share, start, finish, park } = useRide(outcome.ride);
  const runRef = useRef<HTMLButtonElement>(null);
  const yardRef = useRef<HTMLDivElement>(null);
  const isSolved = stage === "done" && outcome.isRight;

  function change(next: Move) {
    setMove(next);
    setHeld(null);
    setHint(next === null ? null : "from" in next ? texts.readyRange : texts.ready);
    park();
  }
  function run() {
    if (!tried.some((before) => moveId(before) === moveId(move))) {
      setTried([...tried, move]);
      if (!outcome.isRight) onMiss();
    }
    setHint(null);
    setHeld(null);
    start(outcome.ride);
    yardRef.current?.scrollIntoView({ block: "nearest", behavior: isStill() ? "auto" : "smooth" });
  }
  /** Đặt bằng cách chạm hoặc bằng bàn phím thì trao tiêu điểm cho nút chạy, vì mảnh vừa đổi chỗ. */
  function placeByTap(piece: PieceId, place: PlaceId) {
    change({ piece, place });
    runRef.current?.focus({ preventScroll: true });
  }

  const placed = move && "place" in move ? move : null;
  const pieces = PIECES[level];
  const bench: Bench = {
    placed,
    held,
    isLocked: isSolved,
    pick(piece) {
      // Đang cầm mảnh khác mà chạm vào mảnh nằm trong ô thì thay mảnh đó.
      if (held && held !== piece && placed?.piece === piece) return placeByTap(held, placed.place);
      setHeld(held === piece ? null : piece);
      setHint(held === piece ? null : texts.held);
    },
    choose(place) {
      const piece = held ?? (pieces.length === 1 ? pieces[0]! : null);
      if (piece) placeByTap(piece, place);
      else setHint(texts.pickFirst);
    },
    drop: (piece, place) => change(place ? { piece, place } : null),
  };

  const [what, why] = text.outcomes[outcome.id]!;
  const count = (value: number, rows = 0) => texts.count[level](number(Math.round(value)), number(Math.round(rows)));
  const scene = { ride: outcome.ride, share, texts };

  return (
    <div className={styles.game} data-bench onKeyDown={(event) => event.key === "Escape" && (setHeld(null), setHint(null))}>
      <div className={styles.head}>
        <Progress now={index} all={SQL_OPTIMIZER_KEYS.length} label={texts.step(index + 1, SQL_OPTIMIZER_KEYS.length)} />
        <h3 tabIndex={-1} ref={index > 0 ? focusOnce : undefined}>
          {text.title}
        </h3>
        <p>{text.task}</p>
      </div>

      <div className={styles.query}>
        <Query level={level} move={move} bench={bench} texts={texts} />
        {level !== "fix-n-plus-one-include" && pieces.length > 0 && <Tray level={level} bench={bench} texts={texts} />}
        <p className={styles.how}>{text.how}</p>
      </div>

      <div className={styles.yard} ref={yardRef}>
        {level === "add-fk-index" && (
          <div className={styles.columns} role="group" aria-label={texts.columns}>
            {PLACES[level].map((place) => (
              <Slot key={place} place={place} label={texts.places[place]} bench={bench}>
                {(piece) => (
                  <>
                    <span>{texts.places[place]}</span>
                    <Piece id={piece} bench={bench}>
                      <TurnoutIcon />
                      {texts.pieces[piece]}
                    </Piece>
                  </>
                )}
              </Slot>
            ))}
          </div>
        )}
        <p className={styles.meter} data-tone={isSolved ? "good" : undefined}>
          <span>{outcome.ms === null ? texts.cannotRun : count(outcome.count * share, (outcome.rows ?? 0) * share)}</span>
          {outcome.ms !== null && <span>{number(Math.round(outcome.ms * share))} ms</span>}
        </p>
        {level === "add-fk-index" && <YardScene {...scene} index={placed && { isUsed: placed.place === "user_id" }} wanted={MATCHING_WAGONS} />}
        {level === "fix-n-plus-one-include" && <TripScene {...scene} />}
        {level === "use-as-no-tracking" && <CopyScene {...scene} />}
        {level === "sargable-date-range" && (
          <YardScene {...scene} index={{ isUsed: move !== null }} wanted={[WANTED_DAY_WAGON]}>
            <DayStrip move={move} isLocked={isSolved} texts={texts} onMove={(from, to) => change({ from, to })} />
          </YardScene>
        )}
        <p className={styles.legend}>{text.legend}</p>
      </div>

      <div className={styles.talk}>
        <div className={styles.actions}>
          {isSolved ? (
            <button type="button" className="button" onClick={onNext}>
              {index + 1 < SQL_OPTIMIZER_KEYS.length ? texts.next : texts.finish}
            </button>
          ) : (
            <button ref={runRef} type="button" className="button" onClick={stage === "running" ? finish : run}>
              {stage === "running" ? texts.skip : stage === "done" ? texts.runAgain : texts.run}
            </button>
          )}
          {move !== null && !isSolved && (
            <button type="button" className={styles.quiet} onClick={() => change(null)}>
              {texts.reset}
            </button>
          )}
        </div>
        <p className={styles.say} role="status" data-tone={hint || stage !== "done" ? undefined : outcome.isRight ? "good" : "bad"}>
          {hint ??
            (stage === "done" && (
              <>
                <strong>{what}</strong> {why}
              </>
            ))}
        </p>
        <Runs level={level} tried={tried.filter((before) => stage !== "running" || moveId(before) !== moveId(move))} texts={texts} count={count} number={number} />
      </div>
    </div>
  );
}

/** Đường ray nhỏ cho biết đang ở truy vấn thứ mấy. */
function Progress({ now, all, label }: { now: number; all: number; label: string }) {
  return (
    <p className={styles.progress}>
      <svg width={all * 22 - 6} height="16" viewBox={`0 0 ${all * 22 - 6} 16`} aria-hidden="true">
        <path d={`M8 8H${all * 22 - 14}`} />
        {Array.from({ length: all }, (_, stop) => (
          <circle key={stop} cx={8 + stop * 22} cy="8" r={stop === now ? 6 : 4.5} data-state={stop < now ? "done" : stop === now ? "now" : undefined} />
        ))}
      </svg>
      {label}
    </p>
  );
}

function Tray({ level, bench, texts }: { level: LevelKey; bench: Bench; texts: SlowQueryTexts }) {
  return (
    <Home className={styles.tray}>
      {PIECES[level].map((piece) =>
        bench.placed?.piece === piece ? (
          <span key={piece} className={styles.empty} aria-hidden="true">
            {texts.pieces[piece]}
          </span>
        ) : (
          <Piece key={piece} id={piece} bench={bench}>
            {piece === "index" && <TurnoutIcon />}
            {texts.pieces[piece]}
          </Piece>
        ),
      )}
    </Home>
  );
}

/** Câu lệnh đang sửa. Chữ đổi theo cách sửa vừa đặt. */
function Query({ level, move, bench, texts }: { level: LevelKey; move: Move; bench: Bench; texts: SlowQueryTexts }) {
  const slot = (place: PlaceId, code: (piece: PieceId) => string) => (
    <Slot place={place} label={texts.places[place]} bench={bench}>
      {(piece) => (
        <Piece id={piece} bench={bench}>
          {code(piece)}
        </Piece>
      )}
    </Slot>
  );

  if (level === "add-fk-index") {
    return (
      <code className={styles.code}>
        <b>SELECT</b> * <b>FROM</b> orders <b>WHERE</b> <mark>user_id = 42</mark>;
      </code>
    );
  }
  if (level === "sargable-date-range") {
    const range = move && "from" in move ? move : null;
    return (
      <code className={styles.code}>
        <span>
          <b>SELECT</b> id <b>FROM</b> review_logs
        </span>
        {range ? (
          <>
            <span>
              <b>WHERE</b> reviewed_at &gt;= <mark>&apos;{MIDNIGHTS[range.from]}&apos;</mark>
            </span>
            <span data-indent="1">
              <b>AND</b> reviewed_at &lt; <mark>&apos;{MIDNIGHTS[Math.min(LAST_MIDNIGHT, range.to)]}&apos;</mark>;
            </span>
          </>
        ) : (
          <span>
            <b>WHERE</b> <mark>DATE(reviewed_at)</mark> = &apos;2026-12-31&apos;;
          </span>
        )}
      </code>
    );
  }
  if (level === "use-as-no-tracking") {
    return (
      <code className={styles.code}>
        <span>
          <b>var</b> cards = <b>await</b> db.ReviewCards
        </span>
        <span data-indent="1">.Where(c =&gt; c.DueAt &lt;= now)</span>
        {slot("in-query", (piece) => (piece === "no-tracking" ? ".AsNoTracking()" : piece === "split-query" ? ".AsSplitQuery()" : ".SaveChangesAsync()"))}
        <span data-indent="1">.ToListAsync();</span>
        {slot("after-query", (piece) =>
          piece === "no-tracking" ? "cards.AsNoTracking();" : piece === "split-query" ? "cards.AsSplitQuery();" : "await db.SaveChangesAsync();",
        )}
      </code>
    );
  }
  const place = bench.placed?.place;
  return (
    <code className={styles.code}>
      <span>
        <b>var</b> roadmaps = db.Roadmaps
      </span>
      {slot("include", () => ".Include(r => r.Items)")}
      <span data-indent="1">.ToList();</span>
      {slot("before-loop", () => "var items = db.Items.ToList();")}
      {place === "include" ? (
        <Home className={styles.comment}>{texts.loopGone}</Home>
      ) : (
        <>
          <span>
            <b>foreach</b> (<b>var</b> r <b>in</b> roadmaps)
          </span>
          <span data-indent="1">r.Items =</span>
          <Home className={styles.loop}>
            {place ? (
              "items.Where(i => i.RoadmapId == r.Id)"
            ) : (
              <Piece id="items" bench={bench}>
                {"db.Items.Where(i => i.RoadmapId == r.Id)"}
              </Piece>
            )}
          </Home>
          <span data-indent="2">.ToList();</span>
        </>
      )}
    </code>
  );
}

/** Danh sách các lần chạy, vạch dài theo thời gian ví dụ để so trước và sau. */
function Runs({
  level,
  tried,
  texts,
  count,
  number,
}: {
  level: LevelKey;
  tried: Move[];
  texts: SlowQueryTexts;
  count: (value: number, rows?: number) => string;
  number: (value: number) => string;
}) {
  if (tried.length === 0) return null;
  const rows = tried.map((move) => ({ move, outcome: outcomeOf(level, move) }));
  const slowest = Math.max(...rows.map(({ outcome }) => outcome.ms ?? 0));
  const nameOf = (move: Move) => {
    if (move === null) return texts.original;
    if ("from" in move) return texts.between(dayAndMonth(move.from), dayAndMonth(move.to));
    return texts.tried[moveId(move)] ?? texts.tried[move.place]!;
  };
  return (
    <div className={styles.runs}>
      <h4>{texts.runs}</h4>
      <ul>
        {rows.map(({ move, outcome }) => (
          <li key={moveId(move)} data-tone={outcome.isRight ? "good" : undefined}>
            <span>{nameOf(move)}</span>
            <span>{outcome.ms === null ? texts.cannotRun : `${number(outcome.ms)} ms`}</span>
            {outcome.ms !== null && (
              <>
                <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                  <rect width="100" height="6" data-part="rail" />
                  <rect width={Math.max(1, (outcome.ms / slowest) * 100)} height="6" data-part="bar" />
                </svg>
                <small>{count(outcome.count, outcome.rows)}</small>
              </>
            )}
          </li>
        ))}
      </ul>
      <p>{texts.example}</p>
    </div>
  );
}
const dayAndMonth = (midnight: number) => {
  const [, month, day] = MIDNIGHTS[midnight]!.split("-").map(Number);
  return `${day}/${month}`;
};

/** Kết quả từng truy vấn, dùng cả lúc vừa chơi xong và lúc mở lại bài. */
export function SqlOptimizerResults({ results }: { results: PlayResult[] }) {
  const texts = SLOW_QUERY_TEXTS[usePreferences().locale];
  const rows = SQL_OPTIMIZER_KEYS.flatMap((key) => {
    const found = results.find((result) => result.key === key);
    return found ? [{ key, label: texts.levels[key].title, misses: found.misses }] : [];
  });
  const wrong = rows.filter(({ misses }) => misses > 0).map(({ label }) => label);
  return (
    <>
      <p>{wrong.length > 0 ? texts.review(wrong.join(", ")) : texts.allRight}</p>
      <ResultList rows={rows} />
    </>
  );
}
