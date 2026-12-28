import type { MeshBuilder } from "./journey-mesh";

const RED = "#a81f12";
const TEAL = "#0b5a58";
const BLUE = "#0d4391";
const GOLD = "#e2a93b";
const STEEL = "#aeb6b8";
const DARK = "#14262c";
const WOOD = "#a8683f";
const CREAM = "#f4efe3";

type DrawPart = (mesh: MeshBuilder) => void;

/** Bản vẽ trên giá gỗ. */
const blueprint: DrawPart = (mesh) => {
  for (const x of [-0.8, 0.8]) mesh.box([0.1, 2, 0.1], WOOD, [x, 1, -0.1], [0.12, 0, 0]);
  mesh.box([2.2, 1.5, 0.08], BLUE, [0, 1.45, 0.05], [-0.12, 0, 0]);
  for (const [x, y] of [[-0.6, 1.8], [0.6, 1.8], [0, 1.1]] as const) mesh.box([0.6, 0.32, 0.04], "#dfeaf7", [x, y, 0.12], [-0.12, 0, 0]);
};

/** Động cơ bốn xi lanh. */
const engine: DrawPart = (mesh) => {
  mesh.box([2.4, 0.7, 1.1], RED, [0, 0.55, 0]).box([2.6, 0.2, 1.3], "#5b6a70", [0, 0.15, 0]);
  for (let i = 0; i < 4; i++) {
    const x = -0.85 + i * 0.57;
    mesh.tube(0.24, 0.24, 0.7, "#5b6a70", [x, 1.15, 0]).tube(0.17, 0.17, 0.5, "#d9dddc", [x, 1.6 + (i % 2) * 0.12, 0]);
  }
  mesh.tube(0.5, 0.5, 0.16, GOLD, [1.4, 0.65, 0], [0, 0, Math.PI / 2]);
};

/** Đồng hồ đo. */
const gauge: DrawPart = (mesh) => {
  mesh.tube(0.16, 0.26, 1, "#5b6a70", [0, 0.5, 0]);
  mesh.tube(0.95, 0.95, 0.28, TEAL, [0, 1.7, 0], [Math.PI / 2, 0, 0]);
  mesh.tube(0.8, 0.8, 0.04, CREAM, [0, 1.7, 0.16], [Math.PI / 2, 0, 0]);
  mesh.box([0.09, 0.7, 0.05], RED, [0.2, 1.9, 0.21], [0, 0, -0.7]);
};

/** Bàn điều khiển có màn hình. */
const console_: DrawPart = (mesh) => {
  mesh.box([2.3, 0.8, 1], "#1d3a63", [0, 0.4, 0]).box([2.1, 0.1, 1], "#33506f", [0, 0.95, 0.1], [0.4, 0, 0]);
  mesh.box([2, 1.2, 0.1], DARK, [0, 1.75, -0.27]).box([1.2, 0.12, 0.04], "#6fd0e4", [-0.2, 2, -0.2]);
  mesh.box([0.8, 0.12, 0.04], CREAM, [-0.4, 1.7, -0.2]);
  [GOLD, "#2f8f5b", RED, "#6fd0e4"].forEach((color, i) => mesh.ball(0.09, color, [-0.75 + i * 0.5, 0.98, 0.3]));
};

/** Hai cột nối dây. */
const wires: DrawPart = (mesh) => {
  for (const x of [-1.1, 1.1]) {
    mesh.tube(0.09, 0.14, 2.2, "#dfe6e2", [x, 1.1, 0]).box([0.7, 0.1, 0.1], "#dfe6e2", [x, 2.1, 0]);
    mesh.box([0.34, 0.5, 0.34], x < 0 ? TEAL : BLUE, [x, 0.3, 0]);
  }
  for (const y of [1.75, 1.95]) mesh.box([2.2, 0.05, 0.05], DARK, [0, y, 0]);
};

/** Ổ khóa. */
const padlock: DrawPart = (mesh) => {
  mesh.arch(0.5, 0.13, STEEL, [0, 1.3, 0]).box([1.7, 1.25, 0.6], GOLD, [0, 0.68, 0]);
  mesh.tube(0.17, 0.17, 0.05, DARK, [0, 0.8, 0.31], [Math.PI / 2, 0, 0]).box([0.11, 0.36, 0.05], DARK, [0, 0.56, 0.31]);
};

/** Ba thùng hàng xếp chồng. */
const containers: DrawPart = (mesh) => {
  [RED, BLUE, TEAL].forEach((color, i) => {
    mesh.box([2.3, 0.76, 0.95], color, [i % 2 ? 0.08 : 0, 0.4 + i * 0.8, 0]);
    for (let rib = 0; rib < 6; rib++) mesh.box([0.06, 0.66, 1], color, [-0.95 + rib * 0.38, 0.4 + i * 0.8, 0]);
  });
};

/** Băng chuyền qua máy kiểm. */
const conveyor: DrawPart = (mesh) => {
  mesh.box([2.8, 0.14, 0.8], DARK, [0, 0.85, 0]).box([0.9, 1.1, 1.05], TEAL, [0.2, 1.4, 0]);
  for (const x of [-1.2, 0, 1.2]) mesh.box([0.1, 0.8, 0.7], "#3c474a", [x, 0.4, 0]);
  for (const x of [-1, 1.15]) mesh.box([0.46, 0.42, 0.46], "#c08a52", [x, 1.13, 0]);
  mesh.ball(0.1, "#7ff0b0", [0.2, 2.05, 0]);
};

/** Cổng ra đường lớn. */
const gate: DrawPart = (mesh) => {
  for (const x of [-1, 1]) mesh.box([0.5, 2.1, 0.6], "#dfe6e2", [x, 1.05, 0]).box([0.64, 0.16, 0.74], RED, [x, 2.18, 0]);
  mesh.arch(1, 0.16, RED, [0, 2.1, 0]);
};

/** Hải đăng canh hệ thống. */
const lighthouse: DrawPart = (mesh) => {
  for (let i = 0; i < 5; i++) mesh.tube(0.4 - i * 0.045, 0.45 - i * 0.045, 0.42, i % 2 ? RED : CREAM, [0, 0.21 + i * 0.42, 0]);
  mesh.tube(0.34, 0.34, 0.08, DARK, [0, 2.14, 0]).tube(0.2, 0.2, 0.32, "#ffd88f", [0, 2.34, 0]).tube(0.02, 0.3, 0.24, RED, [0, 2.62, 0]);
};

/** Mỗi tuần xong lắp thêm một phần của cỗ máy. Lộ trình dài hơn 10 tuần thì quay lại phần đầu. */
export const MACHINE_PARTS: readonly DrawPart[] = [
  blueprint,
  engine,
  gauge,
  console_,
  wires,
  padlock,
  containers,
  conveyor,
  gate,
  lighthouse,
];
