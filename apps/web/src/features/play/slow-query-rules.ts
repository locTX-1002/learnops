import { SQL_OPTIMIZER_KEYS } from "./six-games-data";

/** Luật của trò "Sửa truy vấn chậm": bốn truy vấn, chỗ đặt cách sửa, và điều xảy ra với từng cách. */
export type LevelKey = (typeof SQL_OPTIMIZER_KEYS)[number];

export type PieceId = "index" | "items" | "no-tracking" | "split-query" | "save-changes";
export type PlaceId = "id" | "user_id" | "created_at" | "total" | "include" | "before-loop" | "in-query" | "after-query";

/** Cách sửa đang đặt trên bàn. null là câu gốc. */
export type Move = { piece: PieceId; place: PlaceId } | { from: number; to: number } | null;

/** Điều người học nhìn thấy khi tàu chạy. */
export type Ride =
  | { kind: "scan" }
  | { kind: "jump"; wagons: readonly number[] }
  | { kind: "slice"; from: number; to: number }
  | { kind: "trips"; load: "one-by-one" | "everything" | "joined" }
  | { kind: "copies"; copies: boolean; compares: boolean }
  | { kind: "stuck" };

export interface Outcome {
  /** Tên của kết cục, dùng để tra lời giải thích. */
  id: string;
  isRight: boolean;
  /** Số ví dụ để so sánh, không phải số đo. null là câu lệnh không chạy được. */
  ms: number | null;
  /** Dòng đã đọc, chuyến đi về hoặc bản ghi trong bộ nhớ, tùy truy vấn. */
  count: number;
  /** Số dòng chở về, chỉ dùng cho truy vấn trong vòng lặp. */
  rows?: number;
  ride: Ride;
}

export const PIECES: Record<LevelKey, readonly PieceId[]> = {
  "add-fk-index": ["index"],
  "fix-n-plus-one-include": ["items"],
  "use-as-no-tracking": ["split-query", "save-changes", "no-tracking"],
  "sargable-date-range": [],
};
export const PLACES: Record<LevelKey, readonly PlaceId[]> = {
  "add-fk-index": ["id", "user_id", "created_at", "total"],
  "fix-n-plus-one-include": ["include", "before-loop"],
  "use-as-no-tracking": ["in-query", "after-query"],
  "sargable-date-range": [],
};

export const WAGONS = 50;
const ORDERS = 250_000;
const LOG_ROWS_PER_DAY = 1_200;
/** Đơn của khách 42 nằm rải trong bốn toa. */
export const MATCHING_WAGONS = [13, 27, 38, 46];

/** Sáu nửa đêm, là các mốc mà hai cọc dừng được. Ngày thứ i nằm giữa mốc i và mốc i + 1. */
export const MIDNIGHTS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"] as const;
export const LAST_MIDNIGHT = MIDNIGHTS.length - 1;
/** Ngày đầu tiên trên dải ngày là toa số 45: mỗi toa của bảng nhật ký là đúng một ngày. */
export const FIRST_DAY_WAGON = WAGONS - LAST_MIDNIGHT;
const WANTED_DAY = 2;
export const WANTED_DAY_WAGON = FIRST_DAY_WAGON + WANTED_DAY;

const STUCK: Omit<Outcome, "id"> = { isRight: false, ms: null, count: 0, ride: { kind: "stuck" } };

export function outcomeOf(level: LevelKey, move: Move): Outcome {
  switch (level) {
    case "add-fk-index": {
      const place = move && "place" in move ? move.place : null;
      if (place === "user_id") return { id: "user_id", isRight: true, ms: 9, count: 18, ride: { kind: "jump", wagons: MATCHING_WAGONS } };
      return { id: place ?? "start", isRight: false, ms: 840, count: ORDERS, ride: { kind: "scan" } };
    }
    case "fix-n-plus-one-include": {
      const place = move && "place" in move ? move.place : null;
      if (place === "include") return { id: "include", isRight: true, ms: 18, count: 1, rows: 600, ride: { kind: "trips", load: "joined" } };
      if (place === "before-loop") {
        return { id: "before-loop", isRight: false, ms: 490, count: 2, rows: 40_100, ride: { kind: "trips", load: "everything" } };
      }
      return { id: "start", isRight: false, ms: 620, count: 101, rows: 700, ride: { kind: "trips", load: "one-by-one" } };
    }
    case "use-as-no-tracking": {
      const tracked: Outcome = { id: "start", isRight: false, ms: 280, count: 10_000, ride: { kind: "copies", copies: true, compares: false } };
      if (!move || !("place" in move)) return tracked;
      const id = `${move.piece}@${move.place}`;
      if (id === "no-tracking@in-query") return { id, isRight: true, ms: 150, count: 5_000, ride: { kind: "copies", copies: false, compares: false } };
      if (id === "split-query@in-query") return { ...tracked, id };
      if (id === "save-changes@after-query") return { ...tracked, id, ms: 340, ride: { kind: "copies", copies: true, compares: true } };
      return { ...STUCK, id };
    }
    case "sargable-date-range": {
      if (!move || !("from" in move)) return { id: "start", isRight: false, ms: 510, count: WAGONS * LOG_ROWS_PER_DAY, ride: { kind: "scan" } };
      const { from, to } = move;
      const days = Math.max(0, to - from);
      const hasDay = from <= WANTED_DAY && to > WANTED_DAY;
      const id = days === 0 ? "empty" : !hasDay ? "other-days" : days === 1 ? "one-day" : "too-wide";
      return { id, isRight: id === "one-day", ms: days === 0 ? 1 : 8 + 3 * days, count: days * LOG_ROWS_PER_DAY, ride: { kind: "slice", from, to } };
    }
  }
}

/** Hai cách đặt giống nhau thì chỉ tính là một lần thử. */
export const moveId = (move: Move) => (move === null ? "start" : "place" in move ? `${move.piece}@${move.place}` : `${move.from}-${move.to}`);
