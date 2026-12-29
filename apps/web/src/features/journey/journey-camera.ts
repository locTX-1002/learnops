import { PerspectiveCamera, Vector3 } from "three";
import type { GroundPoint } from "./journey-layout";

/** Nhãn ga nằm trước đường ray từng này, tính trên mặt đất. */
export const LABEL_AHEAD = 1.75;

const FIELD_OF_VIEW = 30;
const PITCH = 0.88;
const PITCH_RANGE = [0.5, 1.3] as const;
const MOST_YAW = 0.7;
/** Chỗ trống quanh cảnh, tính theo phần của khung nhìn. */
const MARGIN = 0.94;

interface View {
  x: number;
  z: number;
  distance: number;
  yaw: number;
  pitch: number;
}

const KEYS = ["x", "z", "distance", "yaw", "pitch"] as const;
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** Camera nhìn xuống bản đồ. Phần bị tờ giấy che (`width - free`) không tính vào khung nhìn. */
export class JourneyCamera {
  readonly lens = new PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 320);
  size = { free: 1, width: 1, height: 1 };
  private view: View = { x: 0, z: 0, distance: 100, yaw: 0, pitch: PITCH };
  private goal: View = { ...this.view };

  /** Lùi tới khi mọi ga trong `shown` nằm gọn, kể cả nhãn, và chừa `edge` px trên dưới. Có `near` thì tiến lại gần ga đó. */
  aim(shown: readonly GroundPoint[], near: GroundPoint | null, label: { width: number; height: number }, edge: { top: number; bottom: number }) {
    const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    const base = { x: middleOf(shown.map(({ x }) => x)), z: middleOf(shown.map(({ z }) => z)) - 1.5, yaw: 0, pitch: PITCH };
    const corners = shown.flatMap(({ x, z }) => [new Vector3(x - 5, 0, z + 4), new Vector3(x + 5, 4, z - 6)]);
    const anchors = shown.map(({ x, z }) => new Vector3(x, 0, z + LABEL_AHEAD));
    const { free, height } = this.size;
    /** Khoảng trống còn lại ở bốn phía, âm là bị cắt. */
    const room = () => {
      const [tips, tags] = [corners.map((corner) => this.onScreen(corner)), anchors.map((anchor) => this.onScreen(anchor))];
      const side = (free * (1 - MARGIN)) / 2;
      const lefts = [...tips.map(({ left }) => left - side), ...tags.map(({ left }) => left - label.width / 2 - 8)];
      const rights = [...tips.map(({ left }) => left + side), ...tags.map(({ left }) => left + label.width / 2 + 8)];
      const lowest = Math.max(...tips.map(({ top }) => top), ...tags.map(({ top }) => top + label.height));
      return {
        sides: Math.min(...lefts, free - Math.max(...rights)),
        top: Math.min(...tips.map(({ top }) => top)) - edge.top,
        bottom: height - edge.bottom - lowest,
      };
    };
    let most = 220;
    // Nhãn chỉ nằm phía dưới ga nên cảnh lệch tâm: tìm khoảng cách rồi dời lại cho cân, vài lần là đứng yên.
    for (let round = 0; round < 4; round++) {
      let least = 20;
      most = 220;
      for (let i = 0; i < 12; i++) {
        const distance = (least + most) / 2;
        this.place({ ...base, distance });
        const { sides, top, bottom } = room();
        // Trên dưới tính chung vì phần thừa phía này dời được sang phía kia.
        if (sides > 0 && top + bottom > 0) most = distance;
        else least = distance;
      }
      this.place({ ...base, distance: most });
      const { top, bottom } = room();
      const perUnit = this.onScreen(new Vector3(base.x, 0, base.z + 1)).top - this.onScreen(new Vector3(base.x, 0, base.z)).top;
      base.z += (top - bottom) / 2 / perUnit;
    }
    const { yaw, pitch } = this.goal;
    this.goal = { ...base, yaw, pitch, distance: most };
    if (!near) return;
    this.goal.x += (near.x - base.x) * 0.35;
    this.goal.z += (near.z - base.z) * 0.35;
    this.goal.distance *= 0.82;
  }

  /** Xoay cả cảnh theo tay kéo, tính bằng px. */
  turn(right: number, down: number) {
    this.goal.yaw = clamp(this.goal.yaw - right * 0.004, -MOST_YAW, MOST_YAW);
    this.goal.pitch = clamp(this.goal.pitch + down * 0.003, ...PITCH_RANGE);
  }

  straighten() {
    this.goal.yaw = 0;
    this.goal.pitch = PITCH;
  }

  /** Trả true khi camera còn đang đi. */
  frame(share: number): boolean {
    let left = 0;
    for (const key of KEYS) left += Math.abs(this.goal[key] - this.view[key]);
    const settled = left < 0.01 || share === 1;
    for (const key of KEYS) this.view[key] = settled ? this.goal[key] : this.view[key] + (this.goal[key] - this.view[key]) * share;
    this.place(this.view);
    return !settled;
  }

  /** Một điểm trên bản đồ nằm ở đâu trong khung, tính bằng px. Gọi trước `crop`. */
  onScreen(at: Vector3): { left: number; top: number } {
    const { x, y } = at.clone().project(this.lens);
    return { left: ((x + 1) / 2) * this.size.free, top: ((1 - y) / 2) * this.size.height };
  }

  crop() {
    const { free, width, height } = this.size;
    this.lens.setViewOffset(free, height, 0, 0, width, height);
  }

  private place({ x, z, distance, yaw, pitch }: View) {
    const flat = distance * Math.cos(pitch);
    this.lens.aspect = this.size.free / this.size.height;
    this.lens.position.set(x + flat * Math.sin(yaw), distance * Math.sin(pitch), z + flat * Math.cos(yaw));
    this.lens.lookAt(x, 0, z);
    this.lens.clearViewOffset();
    this.lens.updateMatrixWorld();
  }
}
