export type FocusMode = "focus" | "short" | "long";

export const FOCUS_DURATIONS_SEC: Record<FocusMode, number> = {
  focus: 25 * 60,
  short: 5 * 60,
  long: 15 * 60,
};

export const FOCUS_STORAGE_KEY = "learnops.focusTimer.v1";

export interface FocusTimerState {
  mode: FocusMode;
  remainingSec: number;
  running: boolean;
  /** Mốc thời gian kết thúc (ms epoch) khi đang chạy. */
  endsAtMs: number | null;
}

export function initialTimerState(mode: FocusMode = "focus"): FocusTimerState {
  return {
    mode,
    remainingSec: FOCUS_DURATIONS_SEC[mode],
    running: false,
    endsAtMs: null,
  };
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function remainingSeconds(state: FocusTimerState, nowMs: number): number {
  if (!state.running || state.endsAtMs === null) return Math.max(0, state.remainingSec);
  return Math.max(0, Math.ceil((state.endsAtMs - nowMs) / 1000));
}

export function startTimer(state: FocusTimerState, nowMs: number): FocusTimerState {
  const base = state.remainingSec > 0 ? state.remainingSec : FOCUS_DURATIONS_SEC[state.mode];
  return { ...state, remainingSec: base, running: true, endsAtMs: nowMs + base * 1000 };
}

export function pauseTimer(state: FocusTimerState, nowMs: number): FocusTimerState {
  return { ...state, remainingSec: remainingSeconds(state, nowMs), running: false, endsAtMs: null };
}

export function resetTimer(state: FocusTimerState): FocusTimerState {
  return initialTimerState(state.mode);
}

export function switchMode(mode: FocusMode): FocusTimerState {
  return initialTimerState(mode);
}

function isFocusMode(value: unknown): value is FocusMode {
  return value === "focus" || value === "short" || value === "long";
}

export function parseStoredTimer(raw: string | null): FocusTimerState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FocusTimerState> | null;
    if (!parsed || !isFocusMode(parsed.mode)) return null;
    if (typeof parsed.remainingSec !== "number" || !Number.isFinite(parsed.remainingSec)) return null;
    const running = parsed.running === true && typeof parsed.endsAtMs === "number" && Number.isFinite(parsed.endsAtMs);
    return {
      mode: parsed.mode,
      remainingSec: Math.max(0, Math.min(FOCUS_DURATIONS_SEC[parsed.mode], Math.floor(parsed.remainingSec))),
      running,
      endsAtMs: running ? parsed.endsAtMs! : null,
    };
  } catch {
    return null;
  }
}

export function readStoredTimer(): FocusTimerState {
  try {
    return parseStoredTimer(localStorage.getItem(FOCUS_STORAGE_KEY)) ?? initialTimerState("focus");
  } catch {
    return initialTimerState("focus");
  }
}

export function writeStoredTimer(state: FocusTimerState): void {
  try {
    localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Trình duyệt ẩn danh hoặc đầy bộ nhớ: bỏ qua không làm hỏng trang học.
  }
}
