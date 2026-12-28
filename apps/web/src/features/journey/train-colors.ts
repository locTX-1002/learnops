import type { TrainColors } from "./journey-train";

/** Bốn màu đầu cùng thứ tự với màu lộ trình (ropeColor); sân ga dùng cả sáu. */
export const TRAIN_COLORS: readonly TrainColors[] = [
  { body: "#a81f12", roof: "#7d1a10", skirt: "#f1ece0", line: "#e2a93b" },
  { body: "#0b5a58", roof: "#083f40", skirt: "#eef0ea", line: "#ee7d2b" },
  { body: "#0d4391", roof: "#0a2d61", skirt: "#eceef2", line: "#6fd0e4" },
  { body: "#dc9a14", roof: "#a8740f", skirt: "#f6f0e1", line: "#a8241a" },
  { body: "#efe9dc", roof: "#26343b", skirt: "#26343b", line: "#c33324" },
  { body: "#c2577d", roof: "#7c3350", skirt: "#f7ecef", line: "#2f6f73" },
];
