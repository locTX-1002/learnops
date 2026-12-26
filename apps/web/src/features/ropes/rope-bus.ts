export type RopeScene = "landing" | "coil" | "code" | "braid";

/** Trạng thái form mà dây diễn tả lại. Không bao giờ chứa mật khẩu hay email. */
export interface RopeState {
  scene: RopeScene;
  /** Độ chắc của mật khẩu, 0 đến 1. */
  strength: number;
  /** Khe hở giữa hai đầu dây: 0 là hai lần nhập đã khớp. */
  gap: number;
  /** Số chữ số của mã đã gõ. */
  digits: string;
  /** Tăng sau mỗi lần gõ để cuộn dây quay thêm một chút. */
  keystrokes: number;
  /** Tăng sau mỗi lần gửi sai để dây rung. */
  mistakes: number;
}

export const OPEN_GAP = 0.13;

const initial: RopeState = {
  scene: "coil",
  strength: 0,
  gap: OPEN_GAP,
  digits: "",
  keystrokes: 0,
  mistakes: 0,
};

let state = initial;
const listeners = new Set<() => void>();

export const ropeBus = {
  get: () => state,
  set(patch: Partial<RopeState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  },
  enter(scene: RopeScene) {
    if (state.scene === scene) return;
    this.set({ scene, strength: 0, gap: OPEN_GAP, digits: "" });
  },
  typed() {
    this.set({ keystrokes: state.keystrokes + 1 });
  },
  mistake() {
    this.set({ mistakes: state.mistakes + 1 });
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
