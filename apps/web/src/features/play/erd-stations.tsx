"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ErdStationsScene } from "./erd-stations-scene";
import {
  advanceStage,
  availablePortsForStage,
  connectPorts,
  createInitialErdState,
  ERD_QUESTION_KEYS,
  placeJunctionStation,
  selectDeleteAction,
  toErdResults,
  type DeleteAction,
  type PortId,
} from "./erd-stations-rules";
import { ERD_TEXTS } from "./erd-stations-texts";
import { ResultList } from "./result-list";
import styles from "./play.module.css";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

const COMPACT_BREAKPOINT = 560;
const DELETE_ACTIONS: readonly DeleteAction[] = ["restrict", "cascade", "set-null"];

function watchReducedMotion(onChange: () => void): () => void {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  return () => {
    media.removeEventListener("change", onChange);
    observer.disconnect();
  };
}

function readReducedMotion(): boolean {
  return (
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.motion === "off"
  );
}

/** Màn chơi "Nối ga": nối bảng ERD bằng đường ray khóa ngoại, tách bảng giữa và chọn ON DELETE. */
export function ErdStations({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const { locale } = usePreferences();
  const texts = ERD_TEXTS[locale];
  const containerRef = useRef<HTMLDivElement>(null);
  const endHeadingRef = useRef<HTMLHeadingElement>(null);
  const finishRef = useRef(onFinish);
  const reportedRef = useRef(false);

  const [state, setState] = useState(createInitialErdState);
  const [compact, setCompact] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [pickedPort, setPickedPort] = useState<PortId | null>(null);

  const reducedMotion = useSyncExternalStore(watchReducedMotion, readReducedMotion, () => false);

  useEffect(() => {
    finishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => setCompact(el.clientWidth < COMPACT_BREAKPOINT);
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!state.finished) return;
    endHeadingRef.current?.focus({ preventScroll: true });
    if (!reportedRef.current) {
      reportedRef.current = true;
      finishRef.current({ results: toErdResults(state), track: null });
    }
  }, [state]);

  const stageText = texts.stages[state.stage];
  const stagePorts = availablePortsForStage(state.stage);

  function handleConnect(from: PortId, to: PortId) {
    setPickedPort(null);
    setState((prev) => connectPorts(prev, from, to));
  }

  function handlePlaceJunction() {
    setPickedPort(null);
    setState((prev) => placeJunctionStation(prev));
  }

  function handleDeleteAction(action: DeleteAction) {
    setState((prev) => selectDeleteAction(prev, action));
  }

  function handleAdvance() {
    setPickedPort(null);
    setState((prev) => advanceStage(prev));
  }

  function handlePortPick(port: PortId) {
    if (!pickedPort) {
      setPickedPort(port);
      return;
    }
    if (pickedPort === port) {
      setPickedPort(null);
      return;
    }
    handleConnect(pickedPort, port);
  }

  function handleLeverGroupKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const currentIndex = state.deleteChoice ? DELETE_ACTIONS.indexOf(state.deleteChoice) : 0;
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (currentIndex + delta + DELETE_ACTIONS.length) % DELETE_ACTIONS.length;
    handleDeleteAction(DELETE_ACTIONS[nextIndex]!);
  }

  const results = state.finished ? toErdResults(state) : null;
  const feedbackText = state.feedback ? texts.outcomes[state.feedback.code] : stageText.idleHint;

  return (
    <div ref={containerRef} className={styles.game}>
      {!results && (
        <>
          <div className={styles.erdHeader}>
            <span className={styles.erdBadge}>{stageText.badge}</span>
            {state.stage === 3 && <span className={styles.erdTag}>{texts.noHintTag}</span>}
            <strong className={styles.erdTitle}>{stageText.title}</strong>
            <p>{stageText.task}</p>
          </div>

          <div className={styles.erdBoard}>
            <ErdStationsScene
              state={state}
              compact={compact}
              reducedMotion={reducedMotion}
              texts={texts}
              selectedKeyboardPort={pickedPort}
              onConnectPorts={handleConnect}
              onPlaceJunction={handlePlaceJunction}
              onSelectDeleteAction={handleDeleteAction}
            />
          </div>

          <p
            className={styles.say}
            role="status"
            data-tone={state.feedback?.tone === "good" ? "right" : state.feedback?.tone === "bad" ? "wrong" : undefined}
          >
            {feedbackText}
          </p>

          <div className={styles.tools}>
            {state.stageSolved && (
              <button type="button" className="button" onClick={handleAdvance}>
                {state.stage === 3 ? texts.seeResults : texts.nextStage}
              </button>
            )}
            <button
              type="button"
              aria-expanded={keyboardOpen}
              onClick={() => {
                setPickedPort(null);
                setKeyboardOpen((open) => !open);
              }}
            >
              {texts.keyboardToggle}
            </button>
          </div>

          {keyboardOpen && (
            <div className={styles.erdKeyboard}>
              {stagePorts.length > 0 && state.stage !== 1 && (
                <>
                  <p className={styles.erdHint}>
                    {pickedPort ? texts.keyboardStepTo(pickedPort) : texts.keyboardStepFrom}
                  </p>
                  <div className={styles.erdPortGrid}>
                    {stagePorts.map((port) => {
                      const active = pickedPort === port;
                      return (
                        <button
                          key={port}
                          type="button"
                          aria-pressed={active}
                          disabled={state.stageSolved}
                          onClick={() => handlePortPick(port)}
                        >
                          {port}
                        </button>
                      );
                    })}
                    {pickedPort && (
                      <button type="button" onClick={() => setPickedPort(null)}>
                        {texts.keyboardCancel}
                      </button>
                    )}
                  </div>
                </>
              )}

              {state.stage === 1 && (
                <>
                  <p className={styles.erdHint}>{texts.keyboardHintStage2}</p>
                  <div className={styles.erdPortGrid}>
                    <button
                      type="button"
                      disabled={state.junctionPlaced}
                      onClick={handlePlaceJunction}
                    >
                      {texts.keyboardPlaceJunction}
                    </button>
                    <button
                      type="button"
                      disabled={state.junctionPlaced}
                      onClick={() => handleConnect("orders.id", "products.id")}
                    >
                      {texts.keyboardTryDirect}
                    </button>
                  </div>
                </>
              )}

              {state.stage === 2 && (
                <>
                  <p className={styles.erdHint}>{texts.keyboardHintStage3}</p>
                  <div
                    role="radiogroup"
                    aria-label={texts.leverTitle}
                    className={styles.erdPortGrid}
                    onKeyDown={handleLeverGroupKey}
                  >
                    {DELETE_ACTIONS.map((action) => (
                      <button
                        key={action}
                        type="button"
                        role="radio"
                        aria-checked={state.deleteChoice === action}
                        onClick={() => handleDeleteAction(action)}
                      >
                        {texts.deleteStops[action].label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {results && (
        <div className={styles.end}>
          <h3 ref={endHeadingRef} tabIndex={-1}>
            {texts.endTitle}
          </h3>
          <ErdResults results={results} />
          {children}
        </div>
      )}
    </div>
  );
}

/** Kết quả từng chặng ERD, dùng cả lúc chơi xong lẫn khi mở lại bài. */
export function ErdResults({ results }: { results: PlayResult[] }) {
  const { locale } = usePreferences();
  const texts = ERD_TEXTS[locale];
  const rows = ERD_QUESTION_KEYS.map((key) => ({
    key,
    label: texts.questions[key],
    misses: results.find((entry) => entry.key === key)?.misses ?? 0,
  }));
  const wrong = rows.filter((row) => row.misses > 0).map((row) => row.label);
  return (
    <>
      <p>{wrong.length > 0 ? texts.endReview(wrong.join(", ")) : texts.endAllRight}</p>
      <ResultList rows={rows} />
    </>
  );
}
