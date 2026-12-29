export const PLAY_KEY = "load-balancer" as const;
export const MAX_MISSES = 99;
export const SERVER_BASE_CAPACITY = 60;
export const TOTAL_HEALTH = 100;

export const SWITCH_MODES = ["server-a", "round-robin", "server-b"] as const;
export type SwitchMode = (typeof SWITCH_MODES)[number];

export const PROP_IDS = ["switch", "cache", "index", "ratelimit"] as const;
export type PropId = (typeof PROP_IDS)[number];

export const WAVE_IDS = [
  "round-robin-split",
  "redis-cache-shield",
  "db-index-boost",
  "rate-limit-guard",
] as const;
export type WaveId = (typeof WAVE_IDS)[number];

export type SimPhase = "ready" | "running" | "paused" | "won" | "failed";

export interface ControlState {
  switchMode: SwitchMode;
  cacheEnabled: boolean;
  indexEnabled: boolean;
  rateLimitEnabled: boolean;
}

export interface WaveDefinition {
  id: WaveId;
  duration: number;
  readRps: number;
  duplicateReadRatio: number;
  writeRps: number;
  heavyQueryRatio: number;
  floodRps: number;
  recommended: ControlState;
}

export interface SimulationMetrics {
  incomingRps: number;
  throughputRps: number;
  latencyMs: number;
  error503Rps: number;
  blocked429Rps: number;
  cacheHitRps: number;
  serverALoad: number;
  serverBLoad: number;
  dbLoad: number;
  serverAOverloaded: boolean;
  serverBOverloaded: boolean;
  totalErrors503: number;
  totalBlocked429: number;
  totalCacheHits: number;
  totalServed: number;
}

export interface SimulationState {
  phase: SimPhase;
  controls: ControlState;
  waveIndex: number;
  waveElapsed: number;
  totalElapsed: number;
  health: number;
  waveMisses: Record<WaveId, number>;
  metrics: SimulationMetrics;
}

export interface PlayResultItem {
  key: WaveId;
  misses: number;
}

export interface PlaySubmission {
  playKey: typeof PLAY_KEY;
  results: PlayResultItem[];
}

export const WAVES: readonly WaveDefinition[] = [
  {
    id: "round-robin-split",
    duration: 16,
    readRps: 45,
    duplicateReadRatio: 0.15,
    writeRps: 50,
    heavyQueryRatio: 0.15,
    floodRps: 0,
    recommended: {
      switchMode: "round-robin",
      cacheEnabled: false,
      indexEnabled: false,
      rateLimitEnabled: false,
    },
  },
  {
    id: "redis-cache-shield",
    duration: 17,
    readRps: 140,
    duplicateReadRatio: 0.72,
    writeRps: 40,
    heavyQueryRatio: 0.15,
    floodRps: 0,
    recommended: {
      switchMode: "round-robin",
      cacheEnabled: true,
      indexEnabled: false,
      rateLimitEnabled: false,
    },
  },
  {
    id: "db-index-boost",
    duration: 17,
    readRps: 90,
    duplicateReadRatio: 0.65,
    writeRps: 70,
    heavyQueryRatio: 0.85,
    floodRps: 0,
    recommended: {
      switchMode: "round-robin",
      cacheEnabled: true,
      indexEnabled: true,
      rateLimitEnabled: false,
    },
  },
  {
    id: "rate-limit-guard",
    duration: 18,
    readRps: 95,
    duplicateReadRatio: 0.68,
    writeRps: 55,
    heavyQueryRatio: 0.75,
    floodRps: 130,
    recommended: {
      switchMode: "round-robin",
      cacheEnabled: true,
      indexEnabled: true,
      rateLimitEnabled: true,
    },
  },
];

export const TOTAL_DURATION_SECONDS = WAVES.reduce((sum, wave) => sum + wave.duration, 0);

export function createInitialControls(): ControlState {
  return {
    switchMode: "server-a",
    cacheEnabled: false,
    indexEnabled: false,
    rateLimitEnabled: false,
  };
}

function emptyWaveMisses(): Record<WaveId, number> {
  return {
    "round-robin-split": 0,
    "redis-cache-shield": 0,
    "db-index-boost": 0,
    "rate-limit-guard": 0,
  };
}

function zeroMetrics(): SimulationMetrics {
  return {
    incomingRps: 0,
    throughputRps: 0,
    latencyMs: 24,
    error503Rps: 0,
    blocked429Rps: 0,
    cacheHitRps: 0,
    serverALoad: 0,
    serverBLoad: 0,
    dbLoad: 0,
    serverAOverloaded: false,
    serverBOverloaded: false,
    totalErrors503: 0,
    totalBlocked429: 0,
    totalCacheHits: 0,
    totalServed: 0,
  };
}

export function createInitialState(): SimulationState {
  const wave = WAVES[0]!;
  const controls = createInitialControls();
  const sample = evaluateInstant(wave, controls);
  return {
    phase: "ready",
    controls,
    waveIndex: 0,
    waveElapsed: 0,
    totalElapsed: 0,
    health: TOTAL_HEALTH,
    waveMisses: emptyWaveMisses(),
    metrics: {
      ...zeroMetrics(),
      incomingRps: sample.incomingRps,
      latencyMs: sample.latencyMs,
      serverALoad: sample.serverALoad,
      serverBLoad: sample.serverBLoad,
      dbLoad: sample.dbLoad,
      serverAOverloaded: sample.serverAOverloaded,
      serverBOverloaded: sample.serverBOverloaded,
    },
  };
}

export function clampMisses(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_MISSES, Math.max(0, Math.round(value)));
}

export function cycleSwitchMode(mode: SwitchMode): SwitchMode {
  const index = SWITCH_MODES.indexOf(mode);
  return SWITCH_MODES[(index + 1) % SWITCH_MODES.length]!;
}

export function togglePropControl(controls: ControlState, propId: PropId): ControlState {
  switch (propId) {
    case "switch":
      return { ...controls, switchMode: cycleSwitchMode(controls.switchMode) };
    case "cache":
      return { ...controls, cacheEnabled: !controls.cacheEnabled };
    case "index":
      return { ...controls, indexEnabled: !controls.indexEnabled };
    case "ratelimit":
      return { ...controls, rateLimitEnabled: !controls.rateLimitEnabled };
  }
}

export function applyControlProp(state: SimulationState, propId: PropId): SimulationState {
  const controls = togglePropControl(state.controls, propId);
  const wave = WAVES[state.waveIndex]!;
  const instant = evaluateInstant(wave, controls);
  return {
    ...state,
    controls,
    metrics: {
      ...state.metrics,
      incomingRps: instant.incomingRps,
      throughputRps: state.phase === "running" ? instant.throughputRps : state.metrics.throughputRps,
      latencyMs: instant.latencyMs,
      error503Rps: instant.error503Rps,
      blocked429Rps: instant.blocked429Rps,
      cacheHitRps: instant.cacheHitRps,
      serverALoad: instant.serverALoad,
      serverBLoad: instant.serverBLoad,
      dbLoad: instant.dbLoad,
      serverAOverloaded: instant.serverAOverloaded,
      serverBOverloaded: instant.serverBOverloaded,
    },
  };
}

export function startSimulation(state: SimulationState): SimulationState {
  if (state.phase === "won" || state.phase === "failed") {
    return { ...createInitialState(), phase: "running" };
  }
  return { ...state, phase: "running" };
}

export function pauseSimulation(state: SimulationState): SimulationState {
  if (state.phase !== "running") return state;
  return { ...state, phase: "paused" };
}

export function resetSimulation(): SimulationState {
  return createInitialState();
}

export interface InstantTelemetry {
  incomingRps: number;
  throughputRps: number;
  latencyMs: number;
  error503Rps: number;
  blocked429Rps: number;
  cacheHitRps: number;
  serverALoad: number;
  serverBLoad: number;
  dbLoad: number;
  serverAOverloaded: boolean;
  serverBOverloaded: boolean;
}

/** Pure traffic model for a given wave & control state. */
export function evaluateInstant(wave: WaveDefinition, controls: ControlState): InstantTelemetry {
  const blocked429Rps = controls.rateLimitEnabled ? wave.floodRps * 0.98 : 0;
  const leakedFloodRps = wave.floodRps - blocked429Rps;

  const cacheHitRps = controls.cacheEnabled ? wave.readRps * wave.duplicateReadRatio : 0;
  const originReadRps = wave.readRps - cacheHitRps;

  const appRps = originReadRps + wave.writeRps + leakedFloodRps;
  const incomingRps = wave.readRps + wave.writeRps + wave.floodRps;

  // Heavy SQL queries saturate PostgreSQL without an index, slowing servers via connection backpressure.
  const heavyRps = wave.writeRps * wave.heavyQueryRatio;
  const normalDbRps = wave.writeRps - heavyRps + originReadRps * 0.25 + leakedFloodRps * 0.15;
  const heavyCost = controls.indexEnabled ? 1.15 : 5.4;
  const dbPressureUnits = normalDbRps + heavyRps * heavyCost;
  const dbCapacity = 160;
  const dbLoad = Math.max(0, Math.min(2, dbPressureUnits / dbCapacity));

  const backpressure = dbLoad > 1 ? Math.max(0.45, 1 / (0.65 + dbLoad * 0.45)) : 1;
  const serverCapacity = SERVER_BASE_CAPACITY * backpressure;

  let toA = 0;
  let toB = 0;
  if (controls.switchMode === "server-a") {
    toA = appRps;
  } else if (controls.switchMode === "server-b") {
    toB = appRps;
  } else {
    toA = appRps * 0.5;
    toB = appRps * 0.5;
  }

  const serverALoad = serverCapacity > 0 ? Math.max(0, Math.min(2, toA / serverCapacity)) : 0;
  const serverBLoad = serverCapacity > 0 ? Math.max(0, Math.min(2, toB / serverCapacity)) : 0;

  const servedA = Math.min(toA, serverCapacity);
  const servedB = Math.min(toB, serverCapacity);
  const error503Rps = Math.max(0, toA - servedA) + Math.max(0, toB - servedB);
  const throughputRps = cacheHitRps + servedA + servedB;

  const peakServerLoad = Math.max(serverALoad, serverBLoad);
  const serverPenaltyMs =
    peakServerLoad <= 0.8 ? peakServerLoad * 24 : 20 + (peakServerLoad - 0.8) * 290;
  const dbPenaltyMs = dbLoad <= 0.7 ? dbLoad * 28 : 20 + (dbLoad - 0.7) * 340;
  const cacheBonus = throughputRps > 0 ? cacheHitRps / throughputRps : 0;
  const rawLatency = 16 + serverPenaltyMs + dbPenaltyMs;
  const latencyMs = Math.round(rawLatency * (1 - cacheBonus * 0.42) + cacheBonus * 8);

  return {
    incomingRps,
    throughputRps,
    latencyMs: Math.min(1800, Math.max(8, latencyMs)),
    error503Rps,
    blocked429Rps,
    cacheHitRps,
    serverALoad,
    serverBLoad,
    dbLoad,
    serverAOverloaded: serverALoad >= 0.9 || toA > serverCapacity + 0.5,
    serverBOverloaded: serverBLoad >= 0.9 || toB > serverCapacity + 0.5,
  };
}

/** Advances simulation deterministically by dtSeconds (clamped for tab-switch safety). */
export function stepSimulation(state: SimulationState, rawDtSeconds: number): SimulationState {
  if (state.phase !== "running" || !Number.isFinite(rawDtSeconds)) return state;
  const dt = Math.min(0.25, Math.max(0, rawDtSeconds));
  if (dt === 0) return state;

  let waveIndex = state.waveIndex;
  let waveElapsed = state.waveElapsed;
  let totalElapsed = state.totalElapsed;
  let health = state.health;
  const waveMisses: Record<WaveId, number> = { ...state.waveMisses };
  let totalErrors503 = state.metrics.totalErrors503;
  let totalBlocked429 = state.metrics.totalBlocked429;
  let totalCacheHits = state.metrics.totalCacheHits;
  let totalServed = state.metrics.totalServed;
  let phase: SimPhase = state.phase;

  // Step through sub-chunks so wave transitions stay exact even with larger dt.
  let remaining = dt;
  let lastInstant = evaluateInstant(WAVES[waveIndex]!, state.controls);

  while (remaining > 0 && phase === "running") {
    const wave = WAVES[waveIndex]!;
    const slice = Math.min(remaining, wave.duration - waveElapsed);
    const instant = evaluateInstant(wave, state.controls);
    lastInstant = instant;

    const errorsInSlice = instant.error503Rps * slice;
    const blockedInSlice = instant.blocked429Rps * slice;
    const cacheHitsInSlice = instant.cacheHitRps * slice;
    const servedInSlice = instant.throughputRps * slice;

    totalErrors503 += errorsInSlice;
    totalBlocked429 += blockedInSlice;
    totalCacheHits += cacheHitsInSlice;
    totalServed += servedInSlice;

    // 1 miss per ~18 dropped 503 requests, so brief reactions stay forgiving while neglect fails clearly.
    waveMisses[wave.id] += errorsInSlice / 18;

    // Drain health on 503 drops or severe DB latency spikes; slowly recover when smooth.
    const latencyDrain = instant.latencyMs > 320 ? (instant.latencyMs - 320) * 0.015 : 0;
    const errorDrain = instant.error503Rps * 0.24;
    if (errorDrain > 0.2 || latencyDrain > 0.2) {
      health = Math.max(0, health - (errorDrain + latencyDrain) * slice);
    } else {
      health = Math.min(TOTAL_HEALTH, health + 2.4 * slice);
    }

    waveElapsed += slice;
    totalElapsed += slice;
    remaining -= slice;

    if (health <= 0) {
      health = 0;
      phase = "failed";
      break;
    }

    if (waveElapsed >= wave.duration - 1e-6) {
      if (waveIndex + 1 < WAVES.length) {
        waveIndex += 1;
        waveElapsed = 0;
      } else {
        waveElapsed = wave.duration;
        phase = "won";
        break;
      }
    }
  }

  return {
    phase,
    controls: state.controls,
    waveIndex,
    waveElapsed,
    totalElapsed,
    health,
    waveMisses,
    metrics: {
      incomingRps: lastInstant.incomingRps,
      throughputRps: lastInstant.throughputRps,
      latencyMs: lastInstant.latencyMs,
      error503Rps: lastInstant.error503Rps,
      blocked429Rps: lastInstant.blocked429Rps,
      cacheHitRps: lastInstant.cacheHitRps,
      serverALoad: lastInstant.serverALoad,
      serverBLoad: lastInstant.serverBLoad,
      dbLoad: lastInstant.dbLoad,
      serverAOverloaded: lastInstant.serverAOverloaded,
      serverBOverloaded: lastInstant.serverBOverloaded,
      totalErrors503,
      totalBlocked429,
      totalCacheHits,
      totalServed,
    },
  };
}

export function buildPlaySubmission(state: SimulationState): PlaySubmission {
  return {
    playKey: PLAY_KEY,
    results: WAVES.map((wave) => ({
      key: wave.id,
      misses: clampMisses(state.waveMisses[wave.id]),
    })),
  };
}

/** Kết quả gửi về bài học: bỏ đợt chưa tới, và đợt làm ga dừng luôn tính ít nhất một lần lỡ. */
export function reachedResults(state: SimulationState): PlayResultItem[] {
  return summarizeRound(state)
    .waves.filter((wave) => wave.status !== "unreached")
    .map(({ id, misses, stoppedHere }) => ({ key: id, misses: stoppedHere ? Math.max(1, misses) : misses }));
}

export function totalMisses(state: SimulationState): number {
  return buildPlaySubmission(state).results.reduce((sum, item) => sum + item.misses, 0);
}

export type WaveOutcomeStatus = "passed" | "missed" | "unreached";

export interface WaveOutcome {
  id: WaveId;
  status: WaveOutcomeStatus;
  misses: number;
  stoppedHere: boolean;
}

export interface RoundSummary {
  passedCount: number;
  missedCount: number;
  totalWaves: number;
  failedWaveId: WaveId | null;
  waves: WaveOutcome[];
}

/** Tóm tắt kết quả từng đợt cho người học, tách riêng đợt chưa tới để không tính nhầm là đạt. */
export function summarizeRound(state: SimulationState): RoundSummary {
  const failed = state.phase === "failed";
  const waves: WaveOutcome[] = WAVES.map((wave, index) => {
    if (failed && index > state.waveIndex) {
      return { id: wave.id, status: "unreached", misses: 0, stoppedHere: false };
    }
    const misses = clampMisses(state.waveMisses[wave.id]);
    const stoppedHere = failed && index === state.waveIndex;
    // Dừng vì độ trễ vẫn tính là đợt nghẽn dù số lượt lỡ 503 bằng 0.
    if (stoppedHere || misses > 0) {
      return { id: wave.id, status: "missed", misses, stoppedHere };
    }
    return { id: wave.id, status: "passed", misses: 0, stoppedHere: false };
  });

  return {
    passedCount: waves.filter((wave) => wave.status === "passed").length,
    missedCount: waves.filter((wave) => wave.status === "missed").length,
    totalWaves: WAVES.length,
    failedWaveId: failed ? WAVES[state.waveIndex]!.id : null,
    waves,
  };
}
