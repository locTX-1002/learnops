/** Kiến thức của màn "Kẻ đường ray": hình từng thanh, cách nhận nét kẻ, thứ tự các khe. */

/** 1 đến 4 là bốn thanh, 5 là thanh nhẹ. */
export type Tone = 1 | 2 | 3 | 4 | 5;
export const TONES: readonly Tone[] = [1, 2, 3, 4, 5];

/** Nét không thuộc thanh nào: lên rồi xuống, hoặc ngang nhưng thấp. */
export type Reading = Tone | "hump" | "low";

/** learn có nét mẫu, recall chỉ có chữ, hear chỉ có tiếng. */
export type RoundKind = "learn" | "recall" | "hear";
export interface Round {
  tone: Tone;
  kind: RoundKind;
  /** Độ cao đường ray từ trái sang phải, bậc 1 đến 5. */
  line: number[] | null;
}
export type Point = readonly [x: number, y: number];

/** Một nét gồm 41 điểm cách đều. */
export const STEPS = 40;
const FEWEST_TRACK_WIDTH = 0.45;
const LIGHT_LEVEL = 3;
const MAX_ROUNDS = 12;
/** Máy chủ nhận tối đa 400 điểm cho cả chuyến, nên mỗi khe lưu 21 điểm. */
const SAVED_STEP = 2;

/** Đường cao độ của từng thanh theo thang 5 bậc: 55, 35, 214, 51. */
const CONTOURS: Record<Tone, readonly Point[]> = {
  1: [[0, 5], [1, 5]],
  2: [[0, 3], [0.35, 3.4], [1, 5]],
  3: [[0, 2.4], [0.42, 1], [0.6, 1.1], [1, 4]],
  4: [[0, 5], [0.3, 4.2], [1, 1]],
  5: [[0, LIGHT_LEVEL], [1, LIGHT_LEVEL]],
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function contourAt(points: readonly Point[], x: number) {
  const next = points.findIndex(([end]) => x <= end);
  if (next < 1) return next === 0 ? points[0][1] : points[points.length - 1][1];
  const [from, to] = [points[next - 1], points[next]];
  return from[1] + ((to[1] - from[1]) * (x - from[0])) / (to[0] - from[0]);
}

/** Độ cao của thanh tại x (0 đến 1), đã làm tròn góc để tàu chạy êm. */
export const toneLevel = (tone: Tone, x: number) =>
  mean([-3, -2, -1, 0, 1, 2, 3].map((step) => contourAt(CONTOURS[tone], clamp(x + step * 0.03, 0, 1))));

export const toneLine = (tone: Tone) => Array.from({ length: STEPS + 1 }, (_, index) => toneLevel(tone, index / STEPS));

/** Thanh nhẹ chỉ là một nét ngắn ở giữa khe. */
export const toneSpan = (tone: Tone): readonly [number, number] => (tone === 5 ? [0.4, 0.6] : [0, 1]);

export function readLine(line: number[]): Reading {
  const start = mean(line.slice(0, 5));
  const end = mean(line.slice(-5));
  const lowest = Math.min(...line);
  const highest = Math.max(...line);
  const lowestAt = line.indexOf(lowest) / STEPS;
  if (lowestAt > 0.12 && lowestAt < 0.88 && start - lowest > 0.5 && end - lowest > 0.7) return 3;
  if (highest - Math.max(start, end) > 0.8) return "hump";
  if (Math.abs(end - start) < 0.9 && highest - lowest < 1.3) return mean(line) > 3.1 ? 1 : "low";
  return end > start ? 2 : 4;
}

/** Đổi nét kẻ tự do (x theo điểm, y là bậc 1 đến 5) thành 41 điểm đều. Trả null khi nét chưa qua nửa khe. */
export function lineFromStroke(points: Point[], gapWidth: number): number[] | null {
  const xs = points.map(([x]) => x);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  if (!(right - left >= gapWidth * FEWEST_TRACK_WIDTH)) return null;
  const raw = Array.from({ length: STEPS + 1 }, (_, index) => clamp(levelAt(points, left + ((right - left) * index) / STEPS), 1, 5));
  return raw.map((_, index) => mean(raw.slice(Math.max(0, index - 3), index + 4)));
}

function levelAt(points: Point[], x: number) {
  for (let index = points.length - 1; index > 0; index--) {
    const [from, to] = [points[index - 1], points[index]];
    if ((from[0] - x) * (to[0] - x) <= 0 && from[0] !== to[0]) {
      return from[1] + ((to[1] - from[1]) * (x - from[0])) / (to[0] - from[0]);
    }
  }
  return points[0][1];
}

export function firstRounds(): Round[] {
  const plan: [Tone, RoundKind][] = [
    [1, "learn"], [2, "learn"], [3, "learn"], [4, "learn"], [5, "learn"],
    [3, "recall"], [2, "hear"], [4, "recall"],
  ];
  return plan.map(([tone, kind]) => ({ tone, kind, line: null }));
}

/** Thanh vừa sai phải được hỏi lại ở phía sau, trừ khi phía sau đã có sẵn. */
export function askAgain(rounds: Round[], current: number): Round[] {
  const { tone } = rounds[current];
  const isAhead = rounds.some((round, index) => index > current && round.tone === tone);
  return isAhead || rounds.length >= MAX_ROUNDS ? rounds : [...rounds, { tone, kind: "recall", line: null }];
}

export interface PlayResult {
  key: string;
  misses: number;
}
export const toneKey = (tone: Tone) => `ma${tone}`;

export const toResults = (misses: Partial<Record<Tone, number>>): PlayResult[] =>
  TONES.map((tone) => ({ key: toneKey(tone), misses: Math.min(99, misses[tone] ?? 0) }));

/** Nối ray của các khe thành một dãy, mỗi điểm 0 đến 100. */
export const toTrack = (rounds: Round[]): number[] =>
  rounds.flatMap(({ line }) => (line ?? []).filter((_, index) => index % SAVED_STEP === 0).map((level) => Math.round((level - 1) * 25)));
