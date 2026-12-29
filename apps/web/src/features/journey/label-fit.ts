/** Nhãn đầy đủ, chỉ còn dòng đầu, hoặc nhường chỗ hẳn. */
export type LabelFit = "full" | "short" | "hidden";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
type Size = Pick<Box, "width" | "height">;

export interface LabelSpot {
  /** Giữa mép trên của nhãn. */
  center: number;
  top: number;
  full: Size;
  short: Size;
}

const GAP = 4;

function overlaps(a: Box, b: Box): boolean {
  return (
    a.left < b.left + b.width + GAP &&
    b.left < a.left + a.width + GAP &&
    a.top < b.top + b.height + GAP &&
    b.top < a.top + a.height + GAP
  );
}

function boxOf({ center, top, ...sizes }: LabelSpot, fit: "full" | "short"): Box {
  return { left: center - sizes[fit].width / 2, top, ...sizes[fit] };
}

/**
 * Chọn cỡ cho từng nhãn để không nhãn nào đè lên nhau hay lên `taken`.
 * Đủ chỗ thì mọi nhãn đều đầy đủ; thiếu chỗ thì chỉ các nhãn trong `first` giữ tên, còn lại chỉ ghi số tuần.
 * `spots` có thể khuyết: ga ngoài tầm nhìn thì không có nhãn.
 */
export function fitLabels(spots: readonly (LabelSpot | null)[], first: readonly number[], taken: readonly Box[]): LabelFit[] {
  const order = [...new Set([...first, ...spots.keys()])].filter((index) => spots[index]);
  const place = (wanted: (index: number) => readonly ("full" | "short")[]): LabelFit[] => {
    const used = [...taken];
    const fits: LabelFit[] = spots.map(() => "hidden");
    for (const index of order) {
      const fit = wanted(index).find((size) => !used.some((box) => overlaps(box, boxOf(spots[index]!, size))));
      if (!fit) continue;
      fits[index] = fit;
      used.push(boxOf(spots[index]!, fit));
    }
    return fits;
  };
  const roomy = place(() => ["full"]);
  if (order.every((index) => roomy[index] === "full")) return roomy;
  return place((index) => (first.includes(index) ? ["full", "short"] : ["short"]));
}

/** Nhãn nào cũng phải bấm được: nhãn đè lên nhãn trước thì lùi xuống dưới nó. Trả mép trên của từng nhãn. */
export function stackLabels(boxes: readonly Box[]): number[] {
  const placed: Box[] = [];
  for (const box of boxes) {
    let top = box.top;
    for (let blocker; (blocker = placed.find((other) => overlaps(other, { ...box, top }))); ) {
      top = blocker.top + blocker.height + GAP;
    }
    placed.push({ ...box, top });
  }
  return placed.map(({ top }) => top);
}

/** Đo cả hai cỡ của mọi nhãn. Gom việc ghi rồi mới đọc để trình duyệt chỉ dàn trang hai lần. */
export function measureLabels(labels: readonly HTMLElement[]): Pick<LabelSpot, "full" | "short">[] {
  const measure = (fit: LabelFit): Size[] => {
    for (const label of labels) {
      label.hidden = false;
      label.dataset.fit = fit;
    }
    return labels.map(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight }));
  };
  const short = measure("short");
  return measure("full").map((full, index) => ({ full, short: short[index]! }));
}
