"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { Lever } from "./lever";
import styles from "./play.module.css";
import { TONE_WORDS, TRACK_TEXTS } from "./tone-texts";
import { STEPS, toneLevel, TONES, toneSpan, toResults, toTrack, type PlayResult, type Tone } from "./tones";
import { hasVoice, watchVoices } from "./word-voice";
import type { Message, TrackView } from "./track-game";
import { startTrack, type TrackStage } from "./track-runner";

export interface FinishedPlay {
  results: PlayResult[];
  track: number[] | null;
}

/** Màn "Kẻ đường ray": kẻ nét theo thanh điệu, tàu chạy trên đúng nét đó. */
export function ToneTrack({
  startsAtOnce,
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const texts = TRACK_TEXTS[locale];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<TrackStage | null>(null);
  const finishRef = useRef(onFinish);
  const [view, setView] = useState<TrackView | null>(null);
  const [results, setResults] = useState<PlayResult[] | null>(null);
  const [isMuted, setMuted] = useState(false);
  const [isPicking, setPicking] = useState(false);
  const canSpeak = useSyncExternalStore(watchVoices, () => hasVoice("zh-CN"), () => true);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    const { high, low5: low, firstStation, lastStation } = TRACK_TEXTS[locale];
    const stage = startTrack(canvasRef.current!, { high, low, firstStation, lastStation }, (next) => {
      setView(next);
      if (next.mode !== "end") return;
      const play = { results: toResults(stage.game.misses), track: toTrack(stage.game.rounds) };
      setResults(play.results);
      finishRef.current(play);
    });
    stageRef.current = stage;
    if (startsAtOnce) {
      stage.sound.wake();
      stage.game.start();
    }
    return () => stage.stop();
  }, [locale, startsAtOnce]);

  const isDrawing = view?.mode === "draw";
  function depart(byKeyboard: boolean) {
    stageRef.current?.sound.wake();
    stageRef.current?.game.start();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
    requestAnimationFrame(() =>
      canvasRef.current?.closest("section")?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" }),
    );
    // Cần gạt và nút Bắt đầu biến mất, nên trao tiêu điểm cho nút kế tiếp mà không kéo cuộn đè lên scrollIntoView.
    if (byKeyboard) requestAnimationFrame(() => pickRef.current?.focus({ preventScroll: true }));
  }
  const choose = (tone: Tone) => {
    stageRef.current?.sound.wake();
    stageRef.current?.game.choose(tone);
  };
  function onKeyDown(event: KeyboardEvent) {
    const tone = TONES.find((value) => String(value) === event.key);
    // Trò chơi tự bỏ qua phím bấm sai lúc. Không hỏi isDrawing vì React vẽ lại chậm hơn trò chơi, phím bấm nhanh sẽ bị mất.
    if (tone) choose(tone);
  }

  return (
    <div className={styles.game} onKeyDown={onKeyDown}>
      {view && !results && <Task view={view} isMuted={isMuted} />}
      <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label={texts.scene} />
      {!view && (
        <div className={styles.start}>
          <Lever
            label={texts.lever}
            onTouch={() => stageRef.current?.sound.wake()}
            onPush={depart}
          />
          <div>
            <p>{texts.intro}</p>
            {/* detail bằng 0 là bấm bằng bàn phím. */}
            <button type="button" className="button" onClick={(event) => depart(event.detail === 0)}>
              {texts.begin}
            </button>
          </div>
        </div>
      )}
      {view && !results && (
        <>
          <p className={styles.say} role="status" data-tone={view.message?.key}>
            {view.message && messageText(view.message, texts)}
          </p>
          <div className={styles.tools}>
            {(view.round.kind !== "recall" || view.helped) && (
              <button type="button" aria-disabled={!isDrawing || isMuted} onClick={() => isDrawing && !isMuted && stageRef.current?.game.hear()}>
                {texts.hear}
              </button>
            )}
            <button ref={pickRef} type="button" aria-expanded={isPicking} onClick={() => setPicking(!isPicking)}>
              {texts.pick}
            </button>
            <button
              type="button"
              aria-pressed={isMuted}
              onClick={() => {
                stageRef.current?.sound.mute(!isMuted);
                setMuted(!isMuted);
              }}
            >
              {isMuted ? texts.unmute : texts.mute}
            </button>
            {!canSpeak && !isMuted && <p className={styles.noVoice}>{texts.noVoice}</p>}
            {isPicking && (
              <div className={styles.shapes}>
                {TONES.map((tone) => (
                  <button key={tone} type="button" aria-disabled={!isDrawing} aria-label={texts.shapeButton(texts.tones[tone].shape)} onClick={() => choose(tone)}>
                    <ToneShape tone={tone} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {results && (
        <div className={styles.end}>
          <h3 tabIndex={-1} ref={(title) => title?.focus({ preventScroll: true })}>
            {texts.arrived}
          </h3>
          <ToneResults results={results} />
          {children}
        </div>
      )}
    </div>
  );
}

function Task({ view: { round }, isMuted }: { view: TrackView; isMuted: boolean }) {
  const texts = TRACK_TEXTS[usePreferences().locale];
  const { pinyin, han } = TONE_WORDS[round.tone];
  const { meaning, who, how } = texts.tones[round.tone];
  // Tắt tiếng thì khe nghe không thể trả lời, nên hiện chữ như khe tự nhớ.
  const kind = round.kind === "hear" && isMuted ? "muted" : round.kind;
  const shown = {
    learn: [pinyin, texts.mean(han, meaning), how],
    recall: [han, texts.pickUp(who), texts.recallHow],
    hear: ["?", texts.hearTitle, texts.hearHow],
    muted: [han, texts.pickUp(who), texts.hearMuted],
  }[kind];
  return (
    <div className={styles.task}>
      <b lang={kind === "hear" ? undefined : "zh"}>{shown[0]}</b>
      <div>
        <strong>{shown[1]}</strong>
        <p>{shown[2]}</p>
      </div>
    </div>
  );
}

/** Kết quả từng thanh, dùng cả lúc vừa tới ga và lúc mở lại bài. */
export function ToneResults({ results }: { results: PlayResult[] }) {
  const texts = TRACK_TEXTS[usePreferences().locale];
  const rows = TONES.map((tone) => ({ tone, misses: results.find(({ key }) => key === `ma${tone}`)?.misses ?? 0 }));
  const wrong = rows.filter(({ misses }) => misses > 0).map(({ tone }) => `${TONE_WORDS[tone].pinyin} (${texts.tones[tone].meaning})`);
  return (
    <>
      <p>{wrong.length > 0 ? texts.review(wrong.join(", ")) : texts.allRight}</p>
      <ul className={styles.results}>
        {rows.map(({ tone, misses }) => (
          <li key={tone}>
            <span>
              <b lang="zh">{TONE_WORDS[tone].pinyin}</b> {texts.tones[tone].meaning}
            </span>
            <span>{misses > 0 ? texts.again(misses) : texts.rightAway}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function ToneShape({ tone }: { tone: Tone }) {
  const [from, to] = toneSpan(tone);
  const points = Array.from({ length: STEPS / 4 + 1 }, (_, index) => {
    const x = from + ((to - from) * index * 4) / STEPS;
    return `${(3 + x * 28).toFixed(1)},${(25 - (toneLevel(tone, x) - 1) * 5.5).toFixed(1)}`;
  });
  return (
    <svg width="34" height="28" viewBox="0 0 34 28" aria-hidden="true">
      <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function messageText(message: Message, texts: (typeof TRACK_TEXTS)["vi"]) {
  if (message.key === "right") return texts.right(TONE_WORDS[message.want].pinyin, texts.tones[message.want].who);
  if (message.key === "wrong") {
    return texts.wrong(TONE_WORDS[message.got].pinyin, texts.tones[message.got].who, TONE_WORDS[message.want].pinyin, texts.tones[message.want].shape);
  }
  return texts[message.key];
}
