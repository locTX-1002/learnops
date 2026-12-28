import { PerspectiveCamera, Vector3 } from "three";
import type { GroundPoint } from "./journey-layout";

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

  /** Lùi tới khi mọi ga trong `shown` nằm gọn. Có `near` thì tiến lại gần ga đó. */
  aim(shown: readonly GroundPoint[], near: GroundPoint | null) {
    const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    const base = { x: middleOf(shown.map(({ x }) => x)), z: middleOf(shown.map(({ z }) => z)) - 1.5, yaw: 0, pitch: PITCH };
    const corners = shown.flatMap(({ x, z }) => [new Vector3(x - 5, 0, z + 4), new Vector3(x + 5, 4, z - 6)]);
    let least = 20;
    let most = 220;
    for (let i = 0; i < 12; i++) {
      const distance = (least + most) / 2;
      this.place({ ...base, distance });
      const fits = corners.every((corner) => {
        const { x, y } = corner.clone().project(this.lens);
        return Math.abs(x) < MARGIN && Math.abs(y) < MARGIN;
      });
      if (fits) most = distance;
      else least = distance;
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
