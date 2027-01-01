import type { Group, MeshStandardMaterial } from "three";

export type TrainKind = 0 | 1 | 2 | 3 | 4 | 5;
export type TrainDetail = "full" | "lod";
export type Triple = readonly [number, number, number];

export interface TrainColors {
  body: string;
  roof: string;
  skirt: string;
  line: string;
}

export interface HeadlightRig {
  /** Vị trí từng đèn pha ở đầu tàu (đã nhân scale, tính từ chóp mũi z = 0, mặt ray y = 0). */
  lamps: readonly Triple[];
  /** Gốc chiếu của chùm đèn trên sàn và điểm sáng (đã nhân scale). */
  beamOrigin: Triple;
}

export interface TrainCar {
  group: Group;
  length: number;
  headlights?: HeadlightRig;
  lampMaterial?: MeshStandardMaterial;
}

export interface Section {
  width: number;
  top: number;
  middle: number;
  bottom: number;
  /** Độ vuông ở hông trên (0.2..0.9). Nhỏ hơn là càng vuông vức. */
  acrossExp?: number;
  /** Độ tròn của nóc và đáy (0.2..1.0). Nhỏ hơn là càng phẳng. */
  riseExp?: number;
  /** Nhích độ rộng riêng phần trên nóc (giúp tạo dáng tàu mũi vát hoặc toa vuông). */
  crownWidth?: number;
}

export interface Spoke {
  across: number;
  rise: number;
}

export interface WindowDef {
  /** Tâm theo s (mét từ đầu toa), y (mét trên mặt ray). */
  s: number;
  y: number;
  /** Nửa rộng theo s, nửa cao theo y, bán kính bo góc. */
  halfS: number;
  halfY: number;
  radius?: number;
  /** Có vẽ khung rèm / ánh sáng phòng máy xanh lam hay không. */
  tone?: "warm" | "cool" | "dim" | "cab";
  /** Bóng ghế hoặc thiết bị bên trong. */
  seed?: number;
}

export interface DoorDef {
  s: number;
  bottomY: number;
  topY: number;
  halfS: number;
  /** Cửa gỗ (tàu địa phương), cửa trượt đôi (ngoại ô), hoặc cửa hành khách chuẩn. */
  style: "single" | "double" | "wood";
  hasWindow?: boolean;
}

export interface LiverySpec {
  kind: TrainKind;
  roadNumber: string;
  colors: TrainColors;
  /** Khoảng s được phủ trên texture (từ `from` đến `to`). */
  from: number;
  to: number;
  /** Độ dài thật của toa (tính theo z = 0..-length). */
  length: number;
  /** Chiều cao đường phân chia mái (mét). */
  roofY: number;
  /** Chiều cao mép trên váy gầm (mét). */
  skirtY: number;
  /** Dải sọc trang trí trên hông. */
  stripe?: { y0: number; y1: number; color: string; thinY?: number; sweepNose?: boolean };
  /** Độ nhám cơ sở của lớp sơn thân (0..1). */
  bodyRoughness: number;
  bodyMetalness: number;
  /** Độ bụi gầm & vệt nước mưa (0..1). Tàu cao tốc giữ rất nhẹ. */
  weathering: number;
  /** Có vẽ dải lưới tản nhiệt lớn trên hông (đầu máy diesel). */
  grilles?: readonly { s0: number; s1: number; y0: number; y1: number }[];
  /** Vị trí ống xả / quạt nóc để vẽ vệt muội bẩn loang xuống hông trên. */
  exhaustS?: readonly number[];
  /** Vị trí cụm bánh xe để bụi nâu đậm hơn sau bánh. */
  bogieS: readonly number[];
  windows: readonly WindowDef[];
  doors: readonly DoorDef[];
  /** Vị trí vẽ số hiệu tàu trên hông. */
  numberPos: { s: number; y: number; size?: number; color?: string };
  /** Có phải vỏ trước mũi (được bỏ chữ số hiệu nếu cần). */
  isLead?: boolean;
  /** Đường kính/độ dày mặt cắt ở từng s để ánh xạ đúng trục y→v. */
  sectionAt: (s: number) => Section;
  /** Kiểu góc quanh thân (phải khớp buildLoftedShell). */
  angleAt: (v: number) => number;
  spokeAt: (angle: number, section: Section) => Spoke;
  /** Vẽ thêm chi tiết riêng theo từng tàu trên hông (dải kem vuốt mũi, cửa sổ tròn, vạch chéo...). */
  extraFlank?: (
    ctx: CanvasRenderingContext2D,
    surfCtx: CanvasRenderingContext2D,
    bumpCtx: CanvasRenderingContext2D,
    toPx: (s: number, y: number) => { x: number; y: number },
    scaleX: number,
    scaleY: number,
    isRight: boolean,
  ) => void;
}
