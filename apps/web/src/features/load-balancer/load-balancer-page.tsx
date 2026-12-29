"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import {
  applyControlProp,
  createInitialState,
  pauseSimulation,
  PROP_IDS,
  reachedResults,
  resetSimulation,
  startSimulation,
  stepSimulation,
  summarizeRound,
  TOTAL_DURATION_SECONDS,
  TOTAL_HEALTH,
  totalMisses,
  WAVES,
  type PlayResultItem,
  type PropId,
  type SimulationState,
} from "./load-balancer-data";
import type { LoadBalancerSceneHandle, SceneSnapshot } from "./load-balancer-scene";
import {
  loadBalancerText,
  propLabelKey,
  propTipKey,
  switchModeLabelKey,
  waveBriefKey,
  waveTitleKey,
  waveWhyKey,
  type LoadBalancerTextKey,
} from "./load-balancer-texts";
import styles from "./load-balancer.module.css";

function toSceneSnapshot(sim: SimulationState): SceneSnapshot {
  return {
    phase: sim.phase,
    controls: sim.controls,
    metrics: sim.metrics,
    waveIndex: sim.waveIndex,
  };
}

function healthTone(health: number): "good" | "warn" | "bad" {
  if (health >= 65) return "good";
  if (health >= 35) return "warn";
  return "bad";
}

function loadTone(load: number): "good" | "warn" | "bad" {
  if (load >= 0.9) return "bad";
  if (load >= 0.72) return "warn";
  return "good";
}

export function LoadBalancerPage({
  onComplete,
  lessonFooter,
}: {
  onComplete?: (results: PlayResultItem[]) => void;
  /** Có mặt khi trò chơi nằm trong bài học: phần này thay cho tiêu đề, nút và link của trang riêng. */
  lessonFooter?: ReactNode;
} = {}) {
  const { locale } = usePreferences();
  const inLesson = lessonFooter !== undefined;
  const isOver = (phase: SimulationState["phase"]) => phase === "won" || phase === "failed";
  const sentRef = useRef(false);
  const tx = useCallback(
    (key: LoadBalancerTextKey, params?: Record<string, string | number>) =>
      loadBalancerText(locale, key, params),
    [locale],
  );

  const [sim, setSim] = useState<SimulationState>(() => createInitialState());
  const [hoveredProp, setHoveredProp] = useState<PropId | null>(null);
  const [webglReady, setWebglReady] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LoadBalancerSceneHandle | null>(null);
  const simRef = useRef<SimulationState>(sim);

  useEffect(() => {
    simRef.current = sim;
    sceneRef.current?.update(toSceneSnapshot(sim));
  }, [sim]);

  useEffect(() => {
    if ((sim.phase !== "won" && sim.phase !== "failed") || sentRef.current) return;
    sentRef.current = true;
    onComplete?.(reachedResults(sim));
  }, [sim, onComplete]);

  const handleToggleProp = useCallback((propId: PropId) => {
    setSim((prev) => applyControlProp(prev, propId));
    sceneRef.current?.pulseProp(propId);
  }, []);

  const handleStartOrTogglePause = useCallback(() => {
    setSim((prev) => {
      if (prev.phase === "running") return pauseSimulation(prev);
      return startSimulation(prev);
    });
  }, []);

  const handleReplay = useCallback(() => {
    sentRef.current = false;
    setSim(startSimulation(resetSimulation()));
  }, []);

  // Dynamically import the pure Three.js scene so non-WebGL tests & routes stay light.
  useEffect(() => {
    if (!webglReady) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let localHandle: LoadBalancerSceneHandle | null = null;

    import("./load-balancer-scene")
      .then((mod) => {
        if (cancelled) return;
        const handle = mod.startLoadBalancerScene({
          canvas,
          initial: toSceneSnapshot(simRef.current),
          onToggleProp: (propId) => handleToggleProp(propId),
          onHoverProp: (propId) => setHoveredProp(propId),
          onUnavailable: () => {
            if (!cancelled) setWebglReady(false);
          },
        });
        if (cancelled) {
          handle?.stop();
          return;
        }
        localHandle = handle;
        sceneRef.current = handle;
      })
      .catch(() => {
        if (!cancelled) setWebglReady(false);
      });

    return () => {
      cancelled = true;
      localHandle?.stop();
      sceneRef.current = null;
    };
  }, [webglReady, handleToggleProp]);

  // Nhịp mô phỏng ~10 Hz cho React để cảnh 3D vẽ mượt 60 FPS; tab ẩn thì tạm ngừng đếm.
  useEffect(() => {
    if (sim.phase !== "running") return;
    let raf = 0;
    let lastTick = performance.now();
    let acc = 0;

    const tick = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = Math.min(0.1, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;
      acc += dt;
      if (acc >= 0.1) {
        const chunk = acc;
        acc = 0;
        const next = stepSimulation(simRef.current, chunk);
        simRef.current = next;
        sceneRef.current?.update(toSceneSnapshot(next));
        setSim(next);
        if (next.phase !== "running") return;
      }
      raf = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (raf !== 0 || document.hidden) return;
      lastTick = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
        acc = 0;
      } else {
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    startLoop();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      cancelAnimationFrame(raf);
    };
  }, [sim.phase]);

  // Keyboard shortcuts: 1-4 toggle props, Space toggles play/pause.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (event.key === "1") {
        event.preventDefault();
        handleToggleProp("switch");
      } else if (event.key === "2") {
        event.preventDefault();
        handleToggleProp("cache");
      } else if (event.key === "3") {
        event.preventDefault();
        handleToggleProp("index");
      } else if (event.key === "4") {
        event.preventDefault();
        handleToggleProp("ratelimit");
      } else if (event.key === " " && tag !== "button" && tag !== "a") {
        event.preventDefault();
        handleStartOrTogglePause();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleProp, handleStartOrTogglePause]);

  const currentWave = WAVES[sim.waveIndex]!;
  const waveLeft = Math.max(0, Math.ceil(currentWave.duration - sim.waveElapsed));
  const healthRounded = Math.round(sim.health);
  const errorsRounded = Math.round(sim.metrics.error503Rps);
  const blockedRounded = Math.round(sim.metrics.blocked429Rps);
  const cacheHitRounded = Math.round(sim.metrics.cacheHitRps);
  const throughputRounded = Math.round(sim.metrics.throughputRps);
  const summary = useMemo(() => summarizeRound(sim), [sim]);
  const missesSum = useMemo(() => totalMisses(sim), [sim]);

  const summarySentence =
    sim.phase === "failed" && summary.failedWaveId
      ? tx("resultSummaryFailed", {
          passed: summary.passedCount,
          total: summary.totalWaves,
          wave: tx(waveTitleKey(summary.failedWaveId)),
        })
      : summary.missedCount === 0
        ? tx("resultSummaryAllGood", {
            passed: summary.passedCount,
            total: summary.totalWaves,
          })
        : tx("resultSummaryWonWithMisses", {
            passed: summary.passedCount,
            total: summary.totalWaves,
            missed: summary.missedCount,
          });

  const briefTone =
    sim.metrics.error503Rps > 0.5 || sim.metrics.latencyMs > 320
      ? "bad"
      : sim.phase === "running"
        ? "good"
        : "neutral";

  const statusText =
    sim.phase === "ready"
      ? tx("statusReady")
      : sim.phase === "paused"
        ? tx("statusPaused")
        : sim.phase === "won"
          ? tx("statusWon")
          : sim.phase === "failed"
            ? tx("statusFailed")
            : tx(waveTitleKey(currentWave.id));

  const primaryActionLabel =
    sim.phase === "running"
      ? tx("pause")
      : sim.phase === "paused"
        ? tx("resume")
        : sim.phase === "won" || sim.phase === "failed"
          ? tx("replay")
          : tx("start");

  const getPropStatus = (propId: PropId): { active: boolean; text: string } => {
    switch (propId) {
      case "switch":
        return {
          active: sim.controls.switchMode === "round-robin",
          text: tx(switchModeLabelKey(sim.controls.switchMode)),
        };
      case "cache":
        return {
          active: sim.controls.cacheEnabled,
          text: sim.controls.cacheEnabled ? tx("on") : tx("off"),
        };
      case "index":
        return {
          active: sim.controls.indexEnabled,
          text: sim.controls.indexEnabled ? tx("on") : tx("off"),
        };
      case "ratelimit":
        return {
          active: sim.controls.rateLimitEnabled,
          text: sim.controls.rateLimitEnabled ? tx("on") : tx("off"),
        };
    }
  };

  return (
    <div className={styles.page}>
      {!inLesson && <title>{`${tx("pageTitle")}, LearnOps`}</title>}

      <header className={styles.header}>
        {!inLesson && (
          <div className={styles.headerCopy}>
            <h1>{tx("heading")}</h1>
            <p>{tx("subtitle")}</p>
          </div>
        )}
        <div className={styles.actions}>
          {!(inLesson && isOver(sim.phase)) && (
            <button
              type="button"
              className={`button ${styles.primaryAction}`}
              onClick={handleStartOrTogglePause}
            >
              {primaryActionLabel}
            </button>
          )}
          {(sim.phase === "running" || sim.phase === "paused") && (
            <button type="button" className={styles.secondaryBtn} onClick={handleReplay}>
              {tx("replay")}
            </button>
          )}
          {!inLesson && (
            <Link href="/dashboard" className={styles.secondaryBtn}>
              {tx("backToDashboard")}
            </Link>
          )}
        </div>
      </header>

      {webglReady ? (
        <section className={styles.arena} aria-label={tx("sceneLabel")}>
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            role="img"
            aria-label={tx("sceneLabel")}
            data-testid="lb-canvas"
          />
          {hoveredProp && (
            <div className={styles.hudHover} data-testid="lb-hover-chip">
              <strong>{tx(propLabelKey(hoveredProp))}</strong>
              <span>{tx(propTipKey(hoveredProp))}</span>
            </div>
          )}
        </section>
      ) : (
        <section
          className={styles.fallbackWrap}
          aria-label={tx("fallbackLabel")}
          data-testid="lb-fallback-board"
        >
          <p className={styles.fallbackNote}>{tx("fallbackNotice")}</p>
          <div className={styles.fallbackGrid}>
            {PROP_IDS.map((propId) => {
              const status = getPropStatus(propId);
              return (
                <button
                  key={propId}
                  type="button"
                  className={styles.nodeCard}
                  data-active={status.active}
                  aria-pressed={status.active}
                  onClick={() => handleToggleProp(propId)}
                >
                  <span className={styles.nodeTitle}>{tx(propLabelKey(propId))}</span>
                  <span className={styles.nodeMeta}>{status.text}</span>
                </button>
              );
            })}
          </div>
          <div className={styles.serversRow}>
            <div className={styles.nodeCard} data-overloaded={sim.metrics.serverAOverloaded}>
              <span className={styles.nodeTitle}>
                {tx("serverA")} {sim.metrics.serverAOverloaded ? `(${tx("overloaded")})` : ""}
              </span>
              <span className={styles.nodeMeta}>{Math.round(sim.metrics.serverALoad * 100)}%</span>
              <progress
                className={styles.meter}
                data-tone={loadTone(sim.metrics.serverALoad)}
                max={100}
                value={Math.min(100, Math.round(sim.metrics.serverALoad * 100))}
                aria-label={tx("serverA")}
              />
            </div>
            <div className={styles.nodeCard} data-overloaded={sim.metrics.serverBOverloaded}>
              <span className={styles.nodeTitle}>
                {tx("serverB")} {sim.metrics.serverBOverloaded ? `(${tx("overloaded")})` : ""}
              </span>
              <span className={styles.nodeMeta}>{Math.round(sim.metrics.serverBLoad * 100)}%</span>
              <progress
                className={styles.meter}
                data-tone={loadTone(sim.metrics.serverBLoad)}
                max={100}
                value={Math.min(100, Math.round(sim.metrics.serverBLoad * 100))}
                aria-label={tx("serverB")}
              />
            </div>
          </div>
        </section>
      )}

      <div className={styles.brief} data-tone={briefTone}>
        <p className={styles.briefText} role="status" aria-live="polite">
          <strong>{tx(waveTitleKey(currentWave.id))}:</strong>{" "}
          {tx(waveBriefKey(currentWave.id))}
        </p>
        <div className={styles.waveMeta}>
          <span className={styles.hudChip} data-testid="lb-wave-badge">
            {tx("waveBadge", { current: sim.waveIndex + 1, total: WAVES.length })} ·{" "}
            {tx("timerLabel", { left: waveLeft })}
          </span>
          <progress
            className={styles.meter}
            max={TOTAL_DURATION_SECONDS}
            value={Math.min(TOTAL_DURATION_SECONDS, Math.round(sim.totalElapsed))}
            aria-label={tx("waveBadge", { current: sim.waveIndex + 1, total: WAVES.length })}
          />
        </div>
      </div>

      <div className={styles.controls} role="group" aria-label={tx("sceneLabel")}>
        {PROP_IDS.map((propId, index) => {
          const status = getPropStatus(propId);
          return (
            <button
              key={propId}
              type="button"
              className={styles.controlBtn}
              data-active={status.active}
              data-prop={propId}
              aria-pressed={status.active}
              onClick={() => handleToggleProp(propId)}
            >
              <span className={styles.controlHead}>
                <kbd className={styles.kbd}>{index + 1}</kbd>
                <span className={styles.stateTag}>{status.text}</span>
              </span>
              <span className={styles.controlName}>{tx(propLabelKey(propId))}</span>
            </button>
          );
        })}
      </div>

      <section className={styles.telemetry} aria-label={statusText}>
        <div className={styles.metric}>
          <span className={styles.metricLabel}>{tx("throughputLabel")}</span>
          <span className={styles.metricValue}>
            {throughputRounded} {tx("rpsUnit")}
          </span>
          {cacheHitRounded > 0 && (
            <span className={styles.metricLabel}>
              {tx("cacheHitLabel")}: {cacheHitRounded} {tx("rpsUnit")}
            </span>
          )}
        </div>

        <div
          className={styles.metric}
          data-tone={sim.metrics.latencyMs > 320 ? "bad" : sim.metrics.latencyMs > 120 ? "warn" : "good"}
        >
          <span className={styles.metricLabel}>{tx("latencyLabel")}</span>
          <span className={styles.metricValue}>
            {sim.metrics.latencyMs} {tx("msUnit")}
          </span>
        </div>

        <div className={styles.metric} data-tone={errorsRounded > 0 ? "bad" : "good"}>
          <span className={styles.metricLabel}>{tx("errorsLabel")}</span>
          <span className={styles.metricValue}>
            {errorsRounded} {tx("rpsUnit")}
          </span>
          {blockedRounded > 0 && (
            <span className={styles.metricLabel}>
              {tx("blockedLabel")}: {blockedRounded} {tx("rpsUnit")}
            </span>
          )}
        </div>

        <div className={styles.metric} data-tone={healthTone(sim.health)}>
          <span className={styles.metricLabel}>{tx("healthLabel")}</span>
          <span className={styles.metricValue}>{healthRounded}%</span>
          <progress
            className={styles.meter}
            data-tone={healthTone(sim.health)}
            max={TOTAL_HEALTH}
            value={healthRounded}
            aria-label={tx("healthLabel")}
          />
        </div>
      </section>

      {(sim.phase === "won" || sim.phase === "failed") && (
        <section
          className={styles.resultCard}
          data-phase={sim.phase}
          data-testid="lb-result-card"
          aria-labelledby="lb-result-heading"
        >
          <h2 id="lb-result-heading">
            {sim.phase === "won" ? tx("resultWinTitle") : tx("resultFailTitle")}
          </h2>
          <p className={styles.resultSummary}>{summarySentence}</p>
          <div className={styles.resultStats}>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>{tx("resultMissesLabel")}</span>
              <span className={styles.metricValue}>{missesSum}</span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>{tx("resultServedLabel")}</span>
              <span className={styles.metricValue}>{Math.round(sim.metrics.totalServed)}</span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>{tx("resultCacheLabel")}</span>
              <span className={styles.metricValue}>{Math.round(sim.metrics.totalCacheHits)}</span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>{tx("resultBlockedLabel")}</span>
              <span className={styles.metricValue}>{Math.round(sim.metrics.totalBlocked429)}</span>
            </div>
          </div>

          <h3>{tx("resultWaveHeader")}</h3>
          <ul className={styles.resultList}>
            {summary.waves.map((wave) => {
              const statusLabel =
                wave.status === "passed"
                  ? tx("resultWavePassed")
                  : wave.status === "unreached"
                    ? tx("resultWaveUnreached")
                    : wave.misses > 0
                      ? tx("resultWaveMissed", { count: wave.misses })
                      : tx("resultWaveStopped");
              return (
                <li key={wave.id} className={styles.resultItem} data-status={wave.status}>
                  <div className={styles.resultItemHead}>
                    <span>{tx(waveTitleKey(wave.id))}</span>
                    <strong className={styles.resultStatus} data-status={wave.status}>
                      {statusLabel}
                    </strong>
                  </div>
                  {wave.status === "missed" && (
                    <p className={styles.resultWhy}>{tx(waveWhyKey(wave.id))}</p>
                  )}
                </li>
              );
            })}
          </ul>

          {inLesson ? (
            lessonFooter
          ) : (
            <div className={styles.actions}>
              <button type="button" className={`button ${styles.primaryAction}`} onClick={handleReplay}>
                {tx("replay")}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
