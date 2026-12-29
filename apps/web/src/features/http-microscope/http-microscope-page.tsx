"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  buildPlayPayload,
  getScenario,
  getStation,
  isCorrectPrediction,
  SCENARIO_IDS,
  SCENARIOS,
  STATIONS,
  type PlayResultEntry,
  type ScenarioId,
  type StationId,
} from "./http-microscope-data";
import type { HttpMicroscopeSceneHandle, SceneFlightPhase } from "./http-microscope-scene";
import { hmText } from "./http-microscope-texts";
import styles from "./http-microscope.module.css";

type Mode = "explore" | "predict";

interface FeedbackState {
  kind: "correct" | "wrong" | "info";
  message: string;
}

export function HttpMicroscopePage({
  onComplete,
  lessonFooter,
}: {
  onComplete?: (results: PlayResultEntry[]) => void;
  /** Có mặt khi trò chơi nằm trong bài học: phần này thay cho tiêu đề, nút và link của trang riêng. */
  lessonFooter?: ReactNode;
} = {}) {
  const { locale } = usePreferences();
  const inLesson = lessonFooter !== undefined;
  // Trong bài học thì đoán trước rồi mới xem đáp án.
  const [mode, setMode] = useState<Mode>(inLesson ? "predict" : "explore");
  const sentRef = useRef(false);
  const [scenarioId, setScenarioId] = useState<ScenarioId>("valid-201");
  const [selectedStation, setSelectedStation] = useState<StationId>("browser");
  const [scenePhase, setScenePhase] = useState<SceneFlightPhase>("idle");
  const [activeHopStation, setActiveHopStation] = useState<StationId>("browser");
  const [webglReady, setWebglReady] = useState(true);
  const [solved, setSolved] = useState<ReadonlySet<ScenarioId>>(() => new Set());
  const [misses, setMisses] = useState<Partial<Record<ScenarioId, number>>>({});
  const [wrongGuesses, setWrongGuesses] = useState<Partial<Record<ScenarioId, StationId[]>>>({});
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HttpMicroscopeSceneHandle | null>(null);

  const scenario = getScenario(scenarioId);
  const station = getStation(selectedStation);
  const hop = scenario.hops[selectedStation];
  const isRevealed = mode === "explore" || solved.has(scenarioId) || scenePhase === "done";

  const stationLabels = useMemo<Record<StationId, string>>(
    () => ({
      browser: hmText(locale, "stationBrowser"),
      bff: hmText(locale, "stationBff"),
      api: hmText(locale, "stationApi"),
      db: hmText(locale, "stationDb"),
    }),
    [locale],
  );

  const latestRef = useRef({
    mode,
    scenarioId,
    locale,
    stationLabels,
    selectedStation,
    solved,
  });

  useEffect(() => {
    latestRef.current = {
      mode,
      scenarioId,
      locale,
      stationLabels,
      selectedStation,
      solved,
    };
  }, [mode, scenarioId, locale, stationLabels, selectedStation, solved]);

  const handleStationInteract = useCallback((stationId: StationId) => {
    const current = latestRef.current;
    const currentScenario = getScenario(current.scenarioId);
    setSelectedStation(stationId);

    if (current.mode !== "predict") {
      return;
    }

    if (current.solved.has(current.scenarioId)) {
      return;
    }

    const guessedName = current.stationLabels[stationId];
    if (isCorrectPrediction(currentScenario, stationId)) {
      setSolved((prev) => new Set(prev).add(current.scenarioId));
      setFeedback({
        kind: "correct",
        message: hmText(current.locale, "predictCorrect", {
          station: guessedName,
          status: currentScenario.statusText,
        }),
      });
      sceneRef.current?.celebrateStation(stationId);
      sceneRef.current?.fire(current.scenarioId);
    } else {
      setMisses((prev) => ({
        ...prev,
        [current.scenarioId]: (prev[current.scenarioId] ?? 0) + 1,
      }));
      setWrongGuesses((prev) => {
        const list = prev[current.scenarioId] ?? [];
        if (list.includes(stationId)) return prev;
        return { ...prev, [current.scenarioId]: [...list, stationId] };
      });
      setFeedback({
        kind: "wrong",
        message: hmText(current.locale, "predictWrong", { guess: guessedName }),
      });
      sceneRef.current?.shakeStation(stationId);
    }
  }, []);

  const handleStationInteractRef = useRef(handleStationInteract);
  useEffect(() => {
    handleStationInteractRef.current = handleStationInteract;
  }, [handleStationInteract]);

  useEffect(() => {
    if (!webglReady || !canvasRef.current) return;
    let cancelled = false;

    import("./http-microscope-scene")
      .then((mod) => {
        if (cancelled || !canvasRef.current) return;
        // Dọn cảnh cũ trước khi tạo cảnh mới để tránh rò ngữ cảnh WebGL.
        sceneRef.current?.stop();
        sceneRef.current = mod.startHttpMicroscopeScene({
          canvas: canvasRef.current,
          labels: latestRef.current.stationLabels,
          initialStation: latestRef.current.selectedStation,
          initialScenario: latestRef.current.scenarioId,
          onStationClick: (id) => handleStationInteractRef.current(id),
          onPhaseChange: (phase, hopStation) => {
            if (cancelled) return;
            setScenePhase(phase);
            setActiveHopStation(hopStation);
          },
          onUnavailable: () => {
            if (!cancelled) setWebglReady(false);
          },
        });
      })
      .catch(() => {
        if (!cancelled) setWebglReady(false);
      });

    return () => {
      cancelled = true;
      sceneRef.current?.stop();
      sceneRef.current = null;
    };
  }, [webglReady]);

  useEffect(() => {
    sceneRef.current?.setSelectedStation(selectedStation);
  }, [selectedStation]);

  useEffect(() => {
    sceneRef.current?.updateLabels(stationLabels);
  }, [stationLabels]);

  useEffect(() => {
    sceneRef.current?.setScenario(scenarioId, false);
  }, [scenarioId]);

  const totalMisses = useMemo(
    () => SCENARIO_IDS.reduce((sum, id) => sum + (misses[id] ?? 0), 0),
    [misses],
  );

  useEffect(() => {
    if (solved.size < SCENARIOS.length || sentRef.current) return;
    sentRef.current = true;
    onComplete?.(buildPlayPayload(misses).results);
  }, [solved, misses, onComplete]);

  const missedScenarios = useMemo(
    () => SCENARIOS.filter((item) => (misses[item.id] ?? 0) > 0),
    [misses],
  );
  const firstTryCount = SCENARIOS.length - missedScenarios.length;

  const handleModeChange = (nextMode: Mode) => {
    setMode(nextMode);
    setFeedback(null);
    setScenePhase("idle");
    sceneRef.current?.reset();
    if (nextMode === "predict") {
      setSelectedStation("browser");
    }
  };

  const handleScenarioSelect = (nextId: ScenarioId) => {
    setScenarioId(nextId);
    setFeedback(null);
    setScenePhase("idle");
    setActiveHopStation("browser");
    if (mode === "explore") {
      const nextScenario = getScenario(nextId);
      setSelectedStation(nextScenario.stopStation);
      if (webglReady && sceneRef.current) {
        sceneRef.current.fire(nextId);
      } else {
        setScenePhase("done");
        setActiveHopStation(nextScenario.stopStation);
      }
    } else {
      sceneRef.current?.reset();
    }
  };

  const handleFire = () => {
    if (webglReady && sceneRef.current) {
      sceneRef.current.fire(scenarioId);
    } else {
      setScenePhase("done");
      setActiveHopStation(scenario.stopStation);
    }
    setSelectedStation(scenario.stopStation);
    setFeedback({
      kind: "info",
      message: hmText(locale, scenario.summaryText),
    });
  };

  const handleReset = () => {
    setScenePhase("idle");
    setActiveHopStation("browser");
    setFeedback(null);
    sceneRef.current?.reset();
  };

  const phaseText =
    scenePhase === "sending"
      ? hmText(locale, "phaseSending", { station: stationLabels[activeHopStation] })
      : scenePhase === "returning"
        ? hmText(locale, "phaseReturning", { status: scenario.statusText })
        : scenePhase === "done"
          ? hmText(locale, "phaseDone", { status: scenario.statusText })
          : hmText(locale, "phaseIdle");

  const getHopState = (id: StationId): "stopped" | "passed" | "skipped" => {
    if (!isRevealed) return "skipped";
    const info = scenario.hops[id];
    if (info.stoppedHere) return "stopped";
    if (info.reached) return "passed";
    return "skipped";
  };

  return (
    <div className={styles.page}>
      {!inLesson && (
        <>
          <title>{`${hmText(locale, "pageTitle")}, LearnOps`}</title>
          <header className={styles.head}>
            <h1>{hmText(locale, "heading")}</h1>
            <p className={styles.subtitle}>{hmText(locale, "subtitle")}</p>
          </header>
        </>
      )}

      <div className={styles.toolbar}>
        <div className={styles.segmented} role="group" aria-label={hmText(locale, "modeLabel")}>
          <button
            type="button"
            className={styles.segButton}
            aria-pressed={mode === "explore"}
            onClick={() => handleModeChange("explore")}
          >
            {hmText(locale, "modeExplore")}
          </button>
          <button
            type="button"
            className={styles.segButton}
            aria-pressed={mode === "predict"}
            onClick={() => handleModeChange("predict")}
          >
            {hmText(locale, "modePredict")}
          </button>
        </div>

        {(mode === "predict" || solved.size > 0 || totalMisses > 0) && (
          <span className={styles.scoreBadge} data-testid="hm-score">
            {hmText(locale, "scoreSummary", {
              solved: solved.size,
              total: SCENARIOS.length,
              misses: totalMisses,
            })}
          </span>
        )}
      </div>

      <section className={styles.stageCard} aria-label={hmText(locale, "stageLabel")}>
        <div className={styles.stageHeader}>
          <span
            className={styles.phaseChip}
            data-tone={isRevealed && scenePhase === "done" ? scenario.tone : undefined}
            role="status"
            aria-live="polite"
          >
            {phaseText}
          </span>
        </div>

        <div className={styles.viewport}>
          {webglReady ? (
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              aria-hidden="true"
              data-testid="hm-canvas"
            />
          ) : (
            <div className={styles.fallback} data-testid="hm-fallback">
              <p className={styles.fallbackNote}>{hmText(locale, "fallbackNote")}</p>
              <div className={styles.fallbackRail}>
                {STATIONS.map((item) => {
                  const hopState = getHopState(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={styles.fallbackNode}
                      data-selected={selectedStation === item.id}
                      data-state={hopState}
                      data-tone={scenario.tone}
                      aria-pressed={selectedStation === item.id}
                      onClick={() => handleStationInteract(item.id)}
                    >
                      <strong>{item.shortCode}</strong>
                      <span>{stationLabels[item.id]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {webglReady && (
          <p className={styles.hudHint}>
            {mode === "predict" ? hmText(locale, "stageHintPredict") : hmText(locale, "stageHint")}
          </p>
        )}

        <div className={styles.stationRow} role="group" aria-label={hmText(locale, "stationsLabel")}>
          {STATIONS.map((item) => {
            const hopState = getHopState(item.id);
            const stateLabel = !isRevealed
              ? hmText(locale, "stationActive")
              : hopState === "stopped"
                ? hmText(locale, "hopStopped")
                : hopState === "passed"
                  ? hmText(locale, "hopPassed")
                  : hmText(locale, "hopSkipped");

            return (
              <button
                key={item.id}
                type="button"
                className={styles.stationButton}
                aria-pressed={selectedStation === item.id}
                data-state={hopState}
                data-tone={scenario.tone}
                data-station={item.id}
                onClick={() => handleStationInteract(item.id)}
                onPointerEnter={() => sceneRef.current?.setHoveredStation(item.id)}
                onPointerLeave={() => sceneRef.current?.setHoveredStation(null)}
              >
                <span className={styles.stationButtonTop}>
                  <span>{stationLabels[item.id]}</span>
                  <span className={styles.stationCode}>{item.shortCode}</span>
                </span>
                <span className={styles.stationState}>{stateLabel}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={styles.controlsPanel} aria-label={hmText(locale, "scenariosLabel")}>
        <div className={styles.scenarioRow} role="group" aria-label={hmText(locale, "scenariosLabel")}>
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.scenarioButton}
              data-tone={item.tone}
              aria-pressed={item.id === scenarioId}
              onClick={() => handleScenarioSelect(item.id)}
            >
              {mode === "predict" && !solved.has(item.id)
                ? hmText(locale, item.labelText).replace(/^\d{3}\s+/, "")
                : hmText(locale, item.labelText)}
            </button>
          ))}
        </div>

        <div className={styles.actionRow}>
          <button type="button" className="button" onClick={handleFire}>
            {scenePhase === "done" ? hmText(locale, "replay") : hmText(locale, "fire")}
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={handleReset}>
            {hmText(locale, "reset")}
          </button>
          {webglReady && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => sceneRef.current?.resetCamera()}
            >
              {hmText(locale, "resetCamera")}
            </button>
          )}
        </div>

        {mode === "predict" && (
          <div className={styles.feedback} data-kind="info">
            <strong>{hmText(locale, "predictPrompt")}</strong>
            <span>
              {hmText(locale, "predictHintLabel")}: {hmText(locale, scenario.hintText)}
            </span>
          </div>
        )}

        {feedback && (
          <div className={styles.feedback} data-kind={feedback.kind} role="status" aria-live="polite">
            <span>{feedback.message}</span>
          </div>
        )}

        {solved.size === SCENARIOS.length && (
          <div className={styles.summaryBox} data-testid="hm-summary" role="status" aria-live="polite">
            <h3>{hmText(locale, "predictSolvedAll")}</h3>
            {totalMisses === 0 ? (
              <>
                <p>{hmText(locale, "summaryPerfect", { total: SCENARIOS.length })}</p>
                <p className={styles.summaryNote}>{hmText(locale, "summaryPerfectWhy")}</p>
              </>
            ) : (
              <>
                <p>
                  {hmText(locale, "summaryWithMisses", {
                    firstTry: firstTryCount,
                    total: SCENARIOS.length,
                    misses: totalMisses,
                  })}
                </p>
                <p className={styles.summaryHeading}>{hmText(locale, "summaryMissedHeading")}</p>
                <ul className={styles.summaryList}>
                  {missedScenarios.map((item) => {
                    const count = misses[item.id] ?? 0;
                    const guessed = (wrongGuesses[item.id] ?? []).map((id) => stationLabels[id]).join(", ");
                    return (
                      <li key={item.id}>
                        {hmText(locale, count === 1 ? "summaryMissOne" : "summaryMissMany", {
                          scenario: hmText(locale, item.labelText),
                          count,
                          guessed,
                          correct: stationLabels[item.stopStation],
                          reason: hmText(locale, item.summaryText),
                        })}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {lessonFooter}
          </div>
        )}
      </section>

      <section className={styles.inspector} aria-label={hmText(locale, "inspectorHeading", { station: stationLabels[station.id] })}>
        <div className={styles.inspectorHead}>
          <h2>{hmText(locale, "inspectorHeading", { station: stationLabels[station.id] })}</h2>
          <span className={styles.statusBadge} data-tone={isRevealed ? scenario.tone : undefined}>
            {isRevealed ? scenario.statusText : hmText(locale, "inspectorHiddenStatus")}
          </span>
        </div>

        <div className={styles.metaGrid}>
          <div className={styles.metaBox}>
            <span className={styles.metaLabel}>{hmText(locale, "inspectorRole")}</span>
            <span>{hmText(locale, station.roleText)}</span>
          </div>
          <div className={styles.metaBox}>
            <span className={styles.metaLabel}>{hmText(locale, "inspectorNote")}</span>
            <span>
              {isRevealed
                ? hmText(locale, hop.noteText)
                : hmText(locale, scenario.hintText)}
            </span>
          </div>
        </div>

        {isRevealed && !hop.reached ? (
          <div className={styles.feedback} data-kind="info">
            <strong>{hmText(locale, "inspectorNotReached")}</strong>
            <span>{hmText(locale, "inspectorNotReachedBody", { station: stationLabels[station.id] })}</span>
          </div>
        ) : (
          <div className={styles.codeGrid}>
            <div className={styles.codePanel}>
              <span className={styles.metaLabel}>
                {hmText(locale, "inspectorRequest")} ({hop.method} {hop.path})
              </span>
              <pre className={styles.codeBox} tabIndex={0}>
                {`${hop.requestHeaders}\n\n${hop.requestBody}`}
              </pre>
            </div>
            <div className={styles.codePanel}>
              <span className={styles.metaLabel}>{hmText(locale, "inspectorResponse")}</span>
              <pre className={styles.codeBox} tabIndex={0}>
                {isRevealed
                  ? `${hop.responseHeaders}\n\n${hop.responseBody}`
                  : hmText(locale, "inspectorHiddenStatus")}
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
