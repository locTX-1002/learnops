import { Color, Vector3 } from "three";
import type { RopeState } from "./rope-bus";
import type { Car, Frame, RopeEngine, Station } from "./rope-engine";
import { clamp, lerp, POINTS, Pose, segment, separate, smooth, smoothPath, tilt } from "./rope-math";

export const SENTENCES = [
  "System.NullReferenceException: Object reference not set to an instance of an object.   ",
  "Blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present.   ",
  'ERROR 23505: duplicate key value violates unique constraint "tags_user_id_name_ix"   ',
  "CONFLICT (content): Merge conflict in Program.cs. Automatic merge failed.   ",
] as const;

/** Mỗi tuyến đi qua ba cột, số là hàng của ga ở cột đó. */
const ROWS = [
  [0, 1, 1],
  [1, 0, 0],
  [2, 2, 3],
  [3, 3, 2],
] as const;

/** Ga cuối mỗi tuyến đã chạy tới, tính từ 0; phần lẻ là đoạn đi quá ga. Các tuyến dừng khác nhau như lộ trình thật. */
const JOURNEY_START = -0.55;
const JOURNEY_ENDS = [1.4, 2.45, 2.4, 1.36] as const;

const NARROW_WIDTH = 900;
/** Thanh đầu trang cao 4.5rem. Cuộn dây nằm dưới nó, để không chui qua tên app và các nút. */
export const HEADER_HEIGHT = 72;

export interface Palette {
  ropes: Color[];
  text: Color[];
  track: Color;
  ink: Color;
  paper: Color;
  shadow: number;
  car: Color;
  window: Color;
}

/** Chữ chạy theo chiều sợi dây, nên sợi nào đi từ phải sang trái là chữ lộn ngược. Đảo đầu sợi nào ngược nhiều hơn xuôi. */
export function readLeftToRight({ position }: Pose) {
  let forward = 0;
  for (let i = 1; i < POINTS; i++) {
    const [dx, z] = [position[i * 3]! - position[i * 3 - 3]!, position[i * 3 + 2]!];
    // Đoạn nằm phía trước mới dễ đọc, đoạn khuất phía sau tính ít hơn.
    forward += dx * (z < 0 ? 0.3 : 1);
  }
  if (forward >= 0) return;
  for (let i = 0, k = POINTS - 1; i < k; i++, k--) {
    for (let axis = 0; axis < 3; axis++) {
      const [a, b] = [i * 3 + axis, k * 3 + axis];
      [position[a], position[b]] = [position[b]!, position[a]!];
    }
  }
}

const colors = (values: string[]) => values.map((value) => new Color(value));

export const LIGHT: Palette = {
  ropes: colors(["#ff4f86", "#3a32e0", "#ffb21a", "#14b39a"]),
  text: colors(["#17123a", "#f3f1ff", "#17123a", "#17123a"]),
  track: new Color("#c9cfda"),
  ink: new Color("#17123a"),
  paper: new Color("#ffffff"),
  shadow: 0.17,
  car: new Color("#17123a"),
  window: new Color("#ffb21a"),
};

export const DARK: Palette = {
  ropes: colors(["#ff5f91", "#6d64ff", "#ffb21a", "#1cc2a7"]),
  text: colors(["#17123a", "#ffffff", "#17123a", "#17123a"]),
  track: new Color("#4a4866"),
  ink: new Color("#0c0a1d"),
  paper: new Color("#eceaf8"),
  shadow: 0.42,
  car: new Color("#eceaf8"),
  window: new Color("#17123a"),
};

/** Giá trị đã được làm mượt theo thời gian, cập nhật trong vòng vẽ. */
export interface Motion {
  time: number;
  intro: number;
  scroll: number;
  spin: number;
  tangle: number;
  shake: number;
  strength: number;
  gap: number;
  still: boolean;
}

interface Table {
  pitch: number;
  turn: number;
  x: number;
  y: number;
  width: number;
  columns: number[];
  rows: number[];
  lines: Pose[];
}

/** Dựng sẵn các thế dây tốn công tính, chỉ làm lại khi đổi cỡ màn hình. */
export class RopeScenes {
  readonly narrow: boolean;
  readonly radius: number;
  private readonly w: number;
  private readonly h: number;
  private knotPoses?: Pose[];
  /** Tính theo toạ độ màn hình. */
  private readonly knotCenter: { x: number; y: number; size: number };
  private readonly lines: Pose[];
  private readonly table: Table;

  constructor(private readonly engine: RopeEngine) {
    this.w = engine.width;
    this.h = engine.height;
    this.narrow = this.w < NARROW_WIDTH;
    this.radius = this.narrow ? 12.5 : clamp(this.w * 0.0148, 15, 26);
    const below = this.h - HEADER_HEIGHT;
    this.knotCenter = this.narrow
      ? { x: this.w * 0.5, y: this.h * 0.73, size: Math.min(this.w * 0.4, this.h * 0.22) }
      : { x: this.w * 0.7, y: HEADER_HEIGHT + below * 0.53, size: Math.min(this.w * 0.235, below * 0.37) };
    this.lines = this.buildLines();
    this.table = this.buildTable();
  }

  frame(state: RopeState, motion: Motion, palette: Palette): Frame {
    switch (state.scene) {
      case "landing":
        return this.landing(motion, palette);
      case "code":
        return this.braid(motion, palette, 0.55, null, this.codeStations(state.digits, palette));
      case "braid":
        return this.braid(motion, palette, 1 - motion.strength, motion.gap, []);
      default:
        return this.coil(motion, palette);
    }
  }

  /** Tính lâu nhất trong các thế dây và chỉ trang giới thiệu dùng, nên trang khác không phải chờ. */
  private get knot() {
    return (this.knotPoses ??= this.buildKnot());
  }

  private buildKnot() {
    const { x: cx, y: cy, size } = this.knotCenter;
    const shapes = [
      { waves: [1, 2, 3], from: this.narrow ? [0.5, -0.2] : [0.56, 1.2], to: [1.15, 0.3] },
      { waves: [2, 1, 3], from: [1.15, 0.16], to: [1.15, 0.97] },
      { waves: [2, 3, 1], from: [1.15, 0.78], to: [0.62, 1.22] },
      { waves: [1, 2, 2], from: [0.44, 1.2], to: this.narrow ? [0.78, -0.2] : [1.15, 0.52] },
    ];
    const poses = shapes.map(({ waves, from, to }, s) => {
      const pose = new Pose();
      const phase = s * 1.7 + 0.6;
      const [a, b, c] = waves as [number, number, number];
      let [startX, startY] = from as [number, number];
      let [endX, endY] = to as [number, number];
      if (this.narrow) {
        startX = startX > 1 ? 1.4 : -0.4;
        startY = 0.5 + startY * 0.5;
        const upward = endY < 0.5;
        endX = endX > 1 ? 1.4 : 0.2;
        endY = upward ? 1.25 : 0.5 + endY * 0.5;
      }
      for (let i = 0; i < POINTS; i++) {
        const u = i / (POINTS - 1);
        const g = u * Math.PI * 2;
        const head = 1 - smooth(clamp(u / 0.13));
        const tail = 1 - smooth(clamp((1 - u) / 0.13));
        const x = cx + size * (0.72 * Math.sin(a * g + phase) + 0.4 * Math.cos(c * g + phase * 2.1));
        const y =
          cy +
          size * (0.66 * Math.cos(b * g + phase * 1.3) + 0.4 * Math.sin((a + c) * 0.5 * g + phase));
        const z =
          size * (0.55 * Math.sin((b + 1) * g + phase * 2.7) + 0.2 * Math.cos(3 * g + s));
        pose.set(
          i,
          this.engine.worldX(lerp(lerp(x, startX * this.w, head), endX * this.w, tail)),
          this.engine.worldY(lerp(lerp(y, startY * this.h, head), endY * this.h, tail)),
          z * (1 - head) * (1 - tail),
        );
      }
      return pose;
    });
    separate(poses, this.radius * 2.25, 26);
    if (!this.narrow) poses.forEach((pose) => this.keepBelowHeader(pose));
    poses.forEach(readLeftToRight);
    return poses;
  }

  /** Ép dần phần nhô cao xuống, thay vì cắt ngang, để đường cong vẫn trơn. Chừa thêm chỗ cho lúc cuộn dây đung đưa. */
  private keepBelowHeader({ position }: Pose) {
    const top = this.engine.worldY(HEADER_HEIGHT + this.radius * 2.6);
    const room = this.radius * 3;
    for (let j = 1; j < position.length; j += 3) {
      const over = position[j]! - (top - room);
      if (over > 0) position[j] = top - room + room * (1 - Math.exp(-over / room));
    }
  }

  private buildLines() {
    const top = this.h * (this.narrow ? 0.46 : 0.47);
    const spacing = (this.h * 0.9 - top) / 3.2;
    return SENTENCES.map((_, s) => {
      const pose = new Pose();
      for (let i = 0; i < POINTS; i++) {
        const u = i / (POINTS - 1);
        pose.set(
          i,
          this.engine.worldX(-420 + (this.w + 560) * u),
          this.engine.worldY(top + spacing * s + Math.sin(u * 5 + s * 2) * 3),
          Math.sin(u * Math.PI * 2 + s) * 10,
        );
      }
      return pose;
    });
  }

  private buildTable(): Table {
    const { w, h, narrow, radius } = this;
    const width = w * (narrow ? 1.7 : 1.35);
    const depth = h * (narrow ? 0.56 : 0.46);
    const columns = [-0.27, 0, 0.27].map((c) => c * w * (narrow ? 0.94 : 0.96));
    const table: Table = {
      pitch: narrow ? -0.9 : -0.84,
      turn: narrow ? 0.05 : 0.14,
      x: this.engine.worldX(w * (narrow ? 0.5 : 0.52)),
      y: this.engine.worldY(h * (narrow ? 0.62 : 0.555)),
      width,
      columns,
      rows: [1.5, 0.5, -0.5, -1.5].map((k) => (k * depth) / 3.1),
      lines: [],
    };
    table.lines = ROWS.map((stops, s) => {
      const pose = new Pose();
      const heights = stops.map((row) => table.rows[row]!);
      const half = (columns[1]! - columns[0]!) * 0.5;
      const bridge = half * 0.8;
      for (let i = 0; i < POINTS; i++) {
        const x = -width / 2 + (width * i) / (POINTS - 1);
        let y = heights[0]!;
        let lift = 0;
        for (let j = 0; j < 2; j++) {
          const rise = heights[j + 1]! - heights[j]!;
          const middle = (columns[j]! + columns[j + 1]!) / 2;
          const run = Math.min(Math.abs(rise) / 2, half * 0.8) || 1;
          y = lerp(y, heights[j + 1]!, clamp((x - middle + run) / (2 * run)));
          // Hai tuyến cắt nhau thì tuyến chẵn đi cầu vượt, và phải xuống sát mặt đất trước khi tới ga.
          if (rise !== 0 && s % 2 === 0) lift += smooth(clamp(1 - Math.abs(x - middle) / bridge));
        }
        pose.set(i, x, y, lift * radius * 2.6);
      }
      smoothPath(pose.position, 6);
      for (let i = 0; i < POINTS; i++) {
        const p = pose.position;
        const [x, y, z] = tilt(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, table.pitch, table.turn);
        pose.set(i, table.x + x, table.y + y, z);
      }
      return pose;
    });
    return table;
  }

  private landing(motion: Motion, palette: Palette): Frame {
    const { table, radius, knotCenter } = this;
    const p = motion.scroll;
    const straighten = clamp((p - 0.06) / 0.22);
    const map = segment(p, 0.38, 0.52);
    const ride = clamp((p - 0.56) / 0.18);
    const rails = clamp((p - 0.76) / 0.16);
    const flat = map * (1 - smooth(rails));
    const cars =
      rails > 0.35
        ? this.finalRailCars(p, rails, palette)
        : map < 0.95 || rails > 0.08
          ? []
          : this.mapCars(ride, palette);
    return {
      radius,
      interactive: !motion.still,
      textOpacity: 1 - map * 0.999 + (rails > 0.2 ? clamp((rails - 0.2) * 1.4) : 0),
      backdrop: {
        pitch: table.pitch * flat,
        turn: table.turn * flat,
        depth:
          lerp(-knotCenter.size * 1.05, -radius * 1.2, map) * (1 - rails) - radius * 7 * rails,
        x: table.x * flat,
        y: table.y * flat,
      },
      pose: (pose, s) => this.poseLanding(pose, s, motion, { straighten, map, rails }, palette),
      stations: map < 0.7 || rails > 0.12 ? [] : this.mapStations(ride, palette),
      cars,
    };
  }

  private finalTrackY(s: number) {
    const { h, narrow } = this;
    const base = h * (narrow ? 0.69 : 0.65);
    const gap = h * (narrow ? 0.055 : 0.062);
    return this.engine.worldY(base + s * gap);
  }

  private poseLanding(
    pose: Pose,
    s: number,
    motion: Motion,
    phase: { straighten: number; map: number; rails: number },
    palette: Palette,
  ) {
    const { radius, w } = this;
    const center = { x: this.engine.worldX(this.knotCenter.x), y: this.engine.worldY(this.knotCenter.y) };
    const { straighten, map, rails } = phase;
    const yaw = Math.sin(motion.time * 0.16) * 0.22 + (motion.still ? 0 : straighten * 0.5);
    const nod = Math.sin(motion.time * 0.11 + 1) * 0.1;
    const introEase = motion.still ? 1 : 1 - (1 - clamp(motion.intro)) ** 3;
    const scatter = 1 - introEase;
    const knot = this.knot[s]!.position;
    const line = this.lines[s]!.position;
    const track = this.table.lines[s]!.position;
    const railY = this.finalTrackY(s);
    const thickness = radius * lerp(1, 0.62, map * (1 - smooth(rails))) * lerp(1, 0.76, smooth(rails));
    for (let i = 0; i < POINTS; i++) {
      const j = i * 3;
      const u = i / (POINTS - 1);
      const hold = smooth(clamp(u / 0.16)) * smooth(clamp((1 - u) / 0.16));
      const x0 = knot[j]! - center.x;
      const y0 = knot[j + 1]! - center.y;
      const z0 = knot[j + 2]!;
      const x1 = x0 * Math.cos(yaw) + z0 * Math.sin(yaw);
      const z1 = z0 * Math.cos(yaw) - x0 * Math.sin(yaw);
      let x = center.x + lerp(x0, x1, hold);
      let y = center.y + lerp(y0, y0 * Math.cos(nod) - z1 * Math.sin(nod), hold);
      let z = lerp(z0, z1 * Math.cos(nod) + y0 * Math.sin(nod), hold);

      // Opening untangle (0s-1.1s): ropes briskly settle from slightly tensioned scatter into the knot.
      if (scatter > 0.001) {
        const spread = (s - 1.5) * radius * 5.2 * scatter;
        const wave = Math.sin(u * Math.PI * 3 + s * 1.4) * radius * 3.4 * scatter;
        x += (s % 2 ? -1 : 1) * radius * 3.8 * scatter * (1 - hold * 0.4);
        y += spread + wave;
        z += Math.cos(u * Math.PI * 2 + s) * radius * 3.2 * scatter;
      }

      const pull = smooth(clamp(straighten * 1.6 - (s % 2 ? 1 - u : u) * 0.6));
      x = lerp(x, lerp(line[j]!, track[j]!, map), pull);
      y = lerp(y, lerp(line[j + 1]!, track[j + 1]!, map), pull);
      z =
        lerp(z, lerp(line[j + 2]!, track[j + 2]!, map), pull) +
        Math.sin(Math.PI * pull) * radius * 4 * (s - 1.5) * (1 - map);

      if (rails > 0) {
        const q = smooth(clamp(rails * 1.45 - (s % 2 ? 1 - u : u) * 0.45));
        const sleeperZ = (s % 2 ? -1 : 1) * radius * 0.25;
        x = lerp(x, this.engine.worldX(-140 + (w + 280) * u), q);
        y = lerp(y, railY, q);
        z = lerp(z, sleeperZ, q);
      }
      pose.set(i, x, y, z);
      pose.radius[i] = thickness;
    }
    pose.paint(palette.ropes[s]!);
  }

  /** Parallel railway tracks mini-train crossing smoothly left-to-right at the final landing stop. */
  private finalRailCars(scroll: number, rails: number, palette: Palette): Car[] {
    const { radius, narrow, w } = this;
    const size = radius * (narrow ? 0.9 : 1.08);
    const along = new Vector3(1, 0, 0);
    const up = new Vector3(0, 1, 0);
    const railPairs = [
      { rope: 0, start: 0.14, speed: 0.56, cars: narrow ? 2 : 3 },
      { rope: 2, start: 0.72, speed: -0.44, cars: 2 },
    ];
    const gold = new Color("#f5b700");
    const charcoal = new Color("#1b1d1c");
    const travel = clamp((scroll - 0.8) / 0.2);

    return railPairs.flatMap(({ rope, start, speed, cars }) => {
      const headRatio = start + speed * travel;
      const trackY = this.finalTrackY(rope);
      const dir = speed >= 0 ? 1 : -1;
      const carGap = size * 3.1;
      return Array.from({ length: cars }, (_, idx) => {
        const x = this.engine.worldX(w * headRatio) - dir * idx * carGap;
        const u = clamp((x + 140) / (w + 280));
        const at = u * (POINTS - 1);
        const position = new Vector3(x, trackY + radius * 1.18, radius * 0.9);
        return {
          on: { rope, at },
          position,
          along: along.clone().multiplyScalar(dir),
          up: up.clone(),
          size: size * smooth(clamp((rails - 0.35) / 0.4)),
          body: idx === 0 ? gold : charcoal,
          glass: idx === 0 ? charcoal : palette.window,
        };
      });
    });
  }

  private mapStations(ride: number, palette: Palette): Station[] {
    const { table, radius } = this;
    const lift = tilt(0, 0, radius * 0.36, table.pitch, 0);
    return ROWS.flatMap((stops, s) =>
      stops.map((row, i) => {
        const [x, y, z] = tilt(table.columns[i]!, table.rows[row]!, 0, table.pitch, table.turn);
        const passed = this.journey(s, ride) >= i;
        return {
          on: { rope: s, at: this.pointAt(i) },
          x: table.x + x + lift[0],
          y: table.y + y + lift[1],
          z: z + lift[2],
          pitch: table.pitch,
          turn: table.turn,
          size: radius * (passed ? 1.75 : 1.5),
          label: String(i + 1),
          shell: passed ? palette.ropes[s]! : palette.ink,
          face: palette.paper,
        };
      }),
    );
  }

  /** Đầu tàu đang ở đâu trên tuyến, tính theo số ga: 1 là đúng ga thứ hai. Ga sáng lên theo giá trị này. */
  private journey(line: number, ride: number) {
    return lerp(JOURNEY_START, JOURNEY_ENDS[line]!, smooth(ride));
  }

  private pointAt(station: number) {
    const { columns, width } = this.table;
    const x = columns[0]! + station * (columns[1]! - columns[0]!);
    return (x / width + 0.5) * (POINTS - 1);
  }

  private mapCars(ride: number, palette: Palette): Car[] {
    const { table, radius, narrow } = this;
    const size = radius * (narrow ? 0.8 : 0.92);
    const normal = new Vector3(...tilt(0, 0, 1, table.pitch, 0));
    return table.lines.flatMap(({ position: path }, rope) => {
      const point = (at: number) => {
        const i = Math.min(POINTS - 2, Math.floor(at));
        const from = new Vector3().fromArray(path, i * 3);
        return from.lerp(new Vector3().fromArray(path, i * 3 + 3), at - i);
      };
      let at = this.pointAt(this.journey(rope, ride));
      return Array.from({ length: narrow ? 2 : 3 }, (_, car) => {
        // Lùi theo độ dài thật của ray, nếu không các toa dồn vào nhau trên đoạn dốc.
        for (let left = car ? size * 3.1 : 0; left > 0 && at > 1; ) {
          const step = point(at).distanceTo(point(at - 1));
          at -= Math.min(1, left / step);
          left -= step;
        }
        const along = point(at + 2).sub(point(at - 2)).normalize();
        const up = normal.clone().addScaledVector(along, -normal.dot(along)).normalize();
        const position = point(at).addScaledVector(up, radius * 1.32);
        return { on: { rope, at }, position, along, up, size, body: palette.car, glass: palette.window };
      });
    });
  }

  private coil(motion: Motion, palette: Palette): Frame {
    const { narrow, w, h, engine } = this;
    const radius = this.radius * 0.8;
    const turns = 2.6;
    const cx = engine.worldX(w * (narrow ? 0.5 : 0.73));
    const cy = engine.worldY(h * (narrow ? 0.2 : 0.47));
    const size = narrow ? Math.min(w * 0.21, h * 0.07) : Math.min(w * 0.17, h * 0.29);
    const tighten = 1 - motion.tangle * 0.32;
    const shake = Math.sin(motion.time * 34) * motion.shake * radius * 0.8;
    return {
      radius,
      interactive: !motion.still,
      textOpacity: 1,
      backdrop: { pitch: 0, turn: 0, depth: -this.radius * 9, x: 0, y: 0 },
      stations: [],
      cars: [],
      pose: (pose, s) => {
        const edge = s * radius * 2.6;
        for (let i = 0; i < POINTS; i++) {
          const u = i / (POINTS - 1);
          const g = -Math.PI * 0.5 + u * Math.PI * 2 * turns + motion.spin;
          const reach = (size + (s - 1.5) * radius * 2.25) * tighten;
          const [a, b, c] = tilt(
            Math.cos(g) * reach + Math.sin(g * 1.7 + s * 2) * size * 0.5 * motion.tangle,
            Math.sin(g) * reach + Math.cos(g * 2.3 + s) * size * 0.45 * motion.tangle,
            (u - 0.5) * turns * radius * 2.5 + Math.sin(g * 2 + s * 1.6) * radius * 5 * motion.tangle,
            -0.62 + Math.sin(motion.time * 0.3) * 0.05,
            0,
          );
          const head = 1 - smooth(clamp(u / 0.17));
          const tail = 1 - smooth(clamp((1 - u) / 0.17));
          const outside = engine.worldX(w + 140);
          const x = cx + a * Math.cos(0.42) + c * Math.sin(0.42) + shake;
          const topY = engine.worldY((narrow ? 0.12 : -0.02) * h + edge);
          const bottomY = engine.worldY((narrow ? 0.24 : 0.98) * h + edge);
          pose.set(
            i,
            lerp(lerp(x, outside, head), outside, tail),
            lerp(lerp(cy + b, topY, head), bottomY, tail),
            (c * Math.cos(0.42) - a * Math.sin(0.42)) * (1 - head) * (1 - tail),
          );
          pose.radius[i] = radius;
        }
        pose.paint(palette.ropes[s]!);
      },
    };
  }

  private braidAxis(u: number) {
    const { narrow, w, h, engine } = this;
    return narrow
      ? ([engine.worldX(-60 + (w + 120) * u), engine.worldY(h * 0.155 + Math.sin(u * 4) * 8)] as const)
      : ([
          engine.worldX(w * 0.74 + Math.sin(u * 3.2 + 0.4) * w * 0.035),
          engine.worldY(-60 + (engine.canvasHeight + 120) * u),
        ] as const);
  }

  /** gap = null: dây liền. Có gap: hai đầu dây hở, xích lại khi hai lần nhập mật khẩu khớp dần. */
  private braid(
    motion: Motion,
    palette: Palette,
    looseness: number,
    gap: number | null,
    stations: Station[],
  ): Frame {
    const { narrow } = this;
    const radius = this.radius * 0.8;
    const shake = Math.sin(motion.time * 34) * motion.shake * radius;
    const open = gap !== null && gap > 0.004 ? gap : null;
    return {
      radius,
      interactive: !motion.still,
      textOpacity: 1,
      backdrop: { pitch: 0, turn: 0, depth: -this.radius * 7, x: 0, y: 0 },
      stations,
      cars: [],
      pose: (pose, s) => {
        for (let i = 0; i < POINTS; i++) {
          const u = i / (POINTS - 1);
          const fromMiddle = Math.abs(u - 0.5);
          const flare =
            open === null
              ? 0
              : Math.exp(-(((fromMiddle - open) / 0.045) ** 2)) * Math.min(1, open * 14);
          const angle =
            u * Math.PI * 2 * (narrow ? 2.4 : 3.4) + (s * Math.PI) / 2 - motion.time * 0.3;
          const reach = radius * (1.62 + looseness * 2.6 + flare * 2.4);
          const sway = looseness * radius * 1.3 * Math.sin(u * 9 + s * 2.1 + motion.time * 0.7);
          const across = Math.cos(angle) * reach + sway + shake * (u < 0.5 ? 1 : -1);
          const [x, y] = this.braidAxis(u);
          pose.set(i, x + (narrow ? 0 : across), y + (narrow ? across : 0), Math.sin(angle) * reach);
          pose.radius[i] =
            open === null ? radius : radius * smooth(clamp((fromMiddle - open) / 0.02));
        }
        pose.paint(palette.ropes[s]!);
      },
    };
  }

  private codeStations(digits: string, palette: Palette): Station[] {
    return Array.from({ length: 6 }, (_, i) => {
      const [x, y] = this.braidAxis(this.narrow ? 0.2 + i * 0.12 : 0.17 + i * 0.132);
      const digit = digits[i];
      return {
        x,
        y,
        z: this.radius * 5,
        pitch: -0.5,
        turn: 0,
        size: this.radius * (digit ? 1.75 : 1.35),
        label: digit ?? "",
        shell: digit ? palette.ropes[1]! : palette.track,
        face: palette.paper,
      };
    });
  }
}
