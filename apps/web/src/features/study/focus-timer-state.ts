export type FocusMode = "focus15" | "focus" | "focus45" | "short" | "long";

export const FOCUS_DURATIONS_SEC: Record<FocusMode, number> = {
  focus15: 15 * 60,
  focus: 25 * 60,
  focus45: 45 * 60,
  short: 5 * 60,
  long: 15 * 60,
};

export const FOCUS_STORAGE_KEY = "learnops.focusTimer.v1";
export const FOCUS_META_STORAGE_KEY = "learnops.focusMeta.v1";

/** Giờ Việt Nam đi trước UTC 7 tiếng (BR-44). */
const VIETNAM_OFFSET_MS = 7 * 3_600_000;

export interface FocusTimerState {
  mode: FocusMode;
  remainingSec: number;
  running: boolean;
  /** Mốc thời gian kết thúc (ms epoch) khi đang chạy. */
  endsAtMs: number | null;
}

export interface FocusMetaState {
  date: string;
  completedCount: number;
  soundEnabled: boolean;
}

export function isFocusWorkMode(mode: FocusMode): boolean {
  return mode === "focus15" || mode === "focus" || mode === "focus45";
}

export function todayVietnamDate(nowMs: number = Date.now()): string {
  return new Date(nowMs + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

export function initialTimerState(mode: FocusMode = "focus"): FocusTimerState {
  return {
    mode,
    remainingSec: FOCUS_DURATIONS_SEC[mode],
    running: false,
    endsAtMs: null,
  };
}

export function initialFocusMeta(date: string = todayVietnamDate()): FocusMetaState {
  return {
    date,
    completedCount: 0,
    soundEnabled: false,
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

export function recordFocusCompletion(
  meta: FocusMetaState,
  mode: FocusMode,
  todayDate: string = todayVietnamDate(),
): FocusMetaState {
  const baseCount = meta.date === todayDate ? meta.completedCount : 0;
  if (!isFocusWorkMode(mode)) {
    return meta.date === todayDate ? meta : { ...meta, date: todayDate, completedCount: 0 };
  }
  return {
    ...meta,
    date: todayDate,
    completedCount: baseCount + 1,
  };
}

export function toggleFocusSound(meta: FocusMetaState): FocusMetaState {
  return { ...meta, soundEnabled: !meta.soundEnabled };
}

/**
 * Hoàn tất phiên đã hết giờ khi mở lại trang.
 * Tính ngày theo `stored.endsAtMs`: phiên kết thúc ở ngày cũ (theo giờ Việt Nam)
 * thì chỉ dừng đồng hồ về 00:00, không cộng nhầm vào số phiên hôm nay.
 */
export function resolveExpiredTimerOnLoad(
  stored: FocusTimerState,
  storedMeta: FocusMetaState,
  nowMs: number,
): { state: FocusTimerState; meta: FocusMetaState; completed: boolean } {
  const today = todayVietnamDate(nowMs);
  const normalizedMeta = storedMeta.date === today ? storedMeta : { ...storedMeta, date: today, completedCount: 0 };
  if (!stored.running || stored.endsAtMs === null || nowMs < stored.endsAtMs) {
    return { state: stored, meta: normalizedMeta, completed: false };
  }
  const finishedState: FocusTimerState = { ...stored, remainingSec: 0, running: false, endsAtMs: null };
  const endedDate = todayVietnamDate(stored.endsAtMs);
  const nextMeta = endedDate === today ? recordFocusCompletion(normalizedMeta, stored.mode, today) : normalizedMeta;
  return { state: finishedState, meta: nextMeta, completed: true };
}

function isFocusMode(value: unknown): value is FocusMode {
  return (
    value === "focus15" ||
    value === "focus" ||
    value === "focus45" ||
    value === "short" ||
    value === "long"
  );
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

export function parseStoredFocusMeta(raw: string | null, todayDate: string = todayVietnamDate()): FocusMetaState {
  if (!raw) return initialFocusMeta(todayDate);
  try {
    const parsed = JSON.parse(raw) as Partial<FocusMetaState> | null;
    if (!parsed || typeof parsed !== "object") return initialFocusMeta(todayDate);
    const soundEnabled = typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : false;
    const sameDay = parsed.date === todayDate;
    const count =
      sameDay && typeof parsed.completedCount === "number" && Number.isFinite(parsed.completedCount)
        ? Math.max(0, Math.floor(parsed.completedCount))
        : 0;
    return {
      date: todayDate,
      completedCount: count,
      soundEnabled,
    };
  } catch {
    return initialFocusMeta(todayDate);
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

export function readStoredFocusMeta(nowMs: number = Date.now()): FocusMetaState {
  const today = todayVietnamDate(nowMs);
  try {
    return parseStoredFocusMeta(localStorage.getItem(FOCUS_META_STORAGE_KEY), today);
  } catch {
    return initialFocusMeta(today);
  }
}

export function writeStoredFocusMeta(meta: FocusMetaState): void {
  try {
    localStorage.setItem(FOCUS_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Trình duyệt ẩn danh hoặc đầy bộ nhớ: bỏ qua không làm hỏng trang học.
  }
}
