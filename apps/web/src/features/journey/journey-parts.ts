import { CHINESE, ENGLISH, JAPANESE, type DrawPart } from "./landmarks";

const RED = "#a81f12";
const TEAL = "#0b5a58";
const BLUE = "#0d4391";
const GOLD = "#e2a93b";
const STEEL = "#aeb6b8";
const DARK = "#14262c";
const WOOD = "#a8683f";
const CREAM = "#f4efe3";

/** Bản vẽ trên giá gỗ. */
const blueprint: DrawPart = (mesh) => {
  for (const x of [-0.8, 0.8]) mesh.box([0.1, 2, 0.1], WOOD, [x, 1, -0.1], [0.12, 0, 0]);
  mesh.block([2.3, 1.6, 0.1], WOOD, [0, 1.45, 0.02], [-0.12, 0, 0]).box([2.1, 1.4, 0.08], BLUE, [0, 1.45, 0.06], [-0.12, 0, 0]);
  for (const x of [-0.6, 0.6]) mesh.box([0.04, 0.5, 0.03], "#dfeaf7", [x, 1.45, 0.12], [-0.12, 0, 0]);
  mesh.box([1.2, 0.04, 0.03], "#dfeaf7", [0, 1.4, 0.12], [-0.12, 0, 0]).box([1.7, 0.08, 0.3], WOOD, [0, 0.62, 0.22]);
  mesh.block([1.3, 0.08, 0.8], WOOD, [0.2, 0.42, 0.95]).tube(0.08, 0.08, 1.1, CREAM, [0.1, 0.54, 0.9], [0, 0, Math.PI / 2]).box([0.6, 0.03, 0.4], "#dfeaf7", [0.4, 0.48, 1.05]);
  for (const x of [-0.3, 0.7]) mesh.box([0.08, 0.4, 0.6], WOOD, [x, 0.2, 0.95]);
  for (const [x, y] of [[-0.6, 1.8], [0.6, 1.8], [0, 1.1]] as const) mesh.box([0.6, 0.32, 0.04], "#dfeaf7", [x, y, 0.12], [-0.12, 0, 0]);
};

/** Động cơ bốn xi lanh. */
const engine: DrawPart = (mesh) => {
  mesh.block([2.4, 0.7, 1.1], RED, [0, 0.55, 0]).block([2.6, 0.2, 1.3], "#5b6a70", [0, 0.15, 0]);
  for (let i = 0; i < 4; i++) {
    const x = -0.85 + i * 0.57;
    mesh.tube(0.24, 0.24, 0.7, "#5b6a70", [x, 1.15, 0]).tube(0.17, 0.17, 0.5, "#d9dddc", [x, 1.6 + (i % 2) * 0.12, 0]);
  }
  mesh.tube(0.5, 0.5, 0.16, GOLD, [1.4, 0.65, 0], [0, 0, Math.PI / 2]).tube(0.16, 0.16, 0.22, DARK, [1.42, 0.65, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 8; i++) mesh.box([0.16, 0.16, 0.14], GOLD, [1.4, 0.65 + Math.sin((i * Math.PI) / 4) * 0.52, Math.cos((i * Math.PI) / 4) * 0.52], [(-i * Math.PI) / 4, 0, 0]);
  mesh.tube(0.09, 0.09, 2, STEEL, [-0.1, 0.72, 0.62], [0, 0, Math.PI / 2]).tube(0.12, 0.12, 0.9, STEEL, [-1.3, 1.15, 0.3]);
  for (let i = 0; i < 4; i++) mesh.tube(0.05, 0.05, 0.4, STEEL, [-0.85 + i * 0.57, 0.86, 0.5], [0.9, 0, 0]);
};

/** Đồng hồ đo. */
const gauge: DrawPart = (mesh) => {
  mesh.tube(0.16, 0.26, 1, "#5b6a70", [0, 0.5, 0]);
  mesh.tube(0.95, 0.95, 0.28, TEAL, [0, 1.7, 0], [Math.PI / 2, 0, 0]);
  mesh.tube(0.8, 0.8, 0.04, CREAM, [0, 1.7, 0.16], [Math.PI / 2, 0, 0]);
  mesh.box([0.09, 0.7, 0.05], RED, [0.2, 1.9, 0.21], [0, 0, -0.7]).tube(0.1, 0.1, 0.1, DARK, [0, 1.7, 0.2], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 9; i++) {
    const angle = -0.6 + i * 0.54;
    mesh.box([0.05, 0.16, 0.04], i > 6 ? RED : DARK, [-Math.cos(angle) * 0.65, 1.7 + Math.sin(angle) * 0.65, 0.19], [0, 0, Math.PI / 2 - angle]);
  }
  mesh.tube(0.55, 0.65, 0.16, STEEL, [0, 0.08, 0]).tube(0.12, 0.12, 2.6, STEEL, [0, 0.42, -0.15], [0, 0, Math.PI / 2]);
  for (const x of [-1.2, 1.2]) mesh.tube(0.2, 0.2, 0.12, GOLD, [x, 0.42, -0.15], [0, 0, Math.PI / 2]);
};

/** Bàn điều khiển có màn hình. */
const console_: DrawPart = (mesh) => {
  mesh.block([2.3, 0.8, 1], "#1d3a63", [0, 0.4, 0]).box([2.1, 0.1, 1], "#33506f", [0, 0.95, 0.1], [0.4, 0, 0]);
  mesh.block([2.1, 1.3, 0.14], "#33506f", [0, 1.75, -0.32]).box([1.9, 1.1, 0.1], DARK, [0, 1.75, -0.27]).box([1.2, 0.12, 0.04], "#6fd0e4", [-0.2, 2, -0.2]);
  mesh.box([0.8, 0.12, 0.04], CREAM, [-0.4, 1.7, -0.2]).box([1, 0.12, 0.04], "#7ff0b0", [-0.3, 1.4, -0.2]).box([0.3, 0.3, 0.04], GOLD, [0.65, 1.5, -0.2]);
  for (const x of [-0.8, 0.8]) mesh.box([0.3, 0.3, 0.04], DARK, [x, 0.4, 0.5]);
  [GOLD, "#2f8f5b", RED, "#6fd0e4"].forEach((color, i) => mesh.ball(0.09, color, [-0.75 + i * 0.5, 0.98, 0.3]));
};

/** Hai cột nối dây. */
const wires: DrawPart = (mesh) => {
  for (const x of [-1.1, 1.1]) {
    mesh.tube(0.09, 0.14, 2.2, "#dfe6e2", [x, 1.1, 0]).box([0.7, 0.1, 0.1], "#dfe6e2", [x, 2.1, 0]);
    mesh.block([0.5, 0.7, 0.5], x < 0 ? TEAL : BLUE, [x, 0.35, 0]).box([0.26, 0.34, 0.04], CREAM, [x, 0.42, 0.26]);
    for (const dx of [-0.28, 0.28]) mesh.tube(0.06, 0.09, 0.16, "#8fc7c0", [x + dx, 2.2, 0]);
  }
  for (const y of [1.75, 1.95]) mesh.box([2.2, 0.05, 0.05], DARK, [0, y, 0]);
};

/** Ổ khóa. */
const padlock: DrawPart = (mesh) => {
  mesh.arch(0.5, 0.13, STEEL, [0, 1.3, 0]).block([1.7, 1.25, 0.6], GOLD, [0, 0.68, 0]);
  for (const x of [-0.5, 0.5]) mesh.tube(0.13, 0.13, 0.4, STEEL, [x, 1.18, 0]);
  mesh.box([1.5, 0.06, 0.62], "#b97f1f", [0, 0.24, 0]).box([1.5, 0.06, 0.62], "#b97f1f", [0, 1.1, 0]);
  mesh.tube(0.16, 0.16, 0.07, STEEL, [-1.15, 0.05, 0.55]).box([0.6, 0.06, 0.1], STEEL, [-0.8, 0.05, 0.55]).box([0.08, 0.06, 0.2], STEEL, [-0.58, 0.05, 0.62]);
  mesh.tube(0.17, 0.17, 0.05, DARK, [0, 0.8, 0.31], [Math.PI / 2, 0, 0]).box([0.11, 0.36, 0.05], DARK, [0, 0.56, 0.31]);
};

/** Ba thùng hàng xếp chồng. */
const containers: DrawPart = (mesh) => {
  [RED, BLUE, TEAL].forEach((color, i) => {
    const [y, x] = [0.4 + i * 0.8, i % 2 ? 0.08 : 0];
    mesh.block([2.3, 0.76, 0.95], color, [x, y, 0]).box([0.05, 0.6, 0.8], CREAM, [x + 1.14, y, 0]);
    for (const z of [-0.2, 0.2]) mesh.box([0.07, 0.6, 0.05], STEEL, [x + 1.16, y, z]);
    for (let rib = 0; rib < 6; rib++) mesh.box([0.06, 0.66, 1], color, [-0.95 + rib * 0.38, 0.4 + i * 0.8, 0]);
  });
};

/** Băng chuyền qua máy kiểm. */
const conveyor: DrawPart = (mesh) => {
  mesh.box([2.8, 0.14, 0.8], DARK, [0, 0.85, 0]).block([0.9, 1.1, 1.05], TEAL, [0.2, 1.4, 0]).box([0.5, 0.4, 0.06], "#bfe8e0", [0.2, 1.55, 0.53]);
  for (let i = 0; i < 9; i++) mesh.tube(0.08, 0.08, 0.84, STEEL, [-1.3 + i * 0.32, 0.86, 0], [Math.PI / 2, 0, 0]);
  for (const z of [-0.44, 0.44]) mesh.box([2.8, 0.1, 0.06], GOLD, [0, 0.98, z]);
  for (const x of [-1.2, 0, 1.2]) mesh.box([0.1, 0.8, 0.7], "#3c474a", [x, 0.4, 0]);
  for (const x of [-1, 1.15]) mesh.block([0.46, 0.42, 0.46], "#c08a52", [x, 1.15, 0]).box([0.1, 0.43, 0.47], CREAM, [x, 1.15, 0]);
  mesh.ball(0.1, "#7ff0b0", [0.2, 2.05, 0]);
};

/** Cổng ra đường lớn. */
const gate: DrawPart = (mesh) => {
  for (const x of [-1, 1]) mesh.block([0.5, 2.1, 0.6], "#dfe6e2", [x, 1.05, 0]).block([0.7, 0.24, 0.8], STEEL, [x, 0.12, 0]).ball(0.14, "#ffd88f", [x, 2.38, 0]).box([0.64, 0.16, 0.74], RED, [x, 2.18, 0]);
  mesh.arch(1, 0.16, RED, [0, 2.1, 0]).box([1.5, 0.05, 1.8], "#6f7a7d", [0, 0.03, 0.2]);
  for (const z of [-0.4, 0.2, 0.8]) mesh.box([0.08, 0.02, 0.32], CREAM, [0, 0.07, z]);
  mesh.box([1.4, 0.09, 0.09], RED, [0.1, 0.95, 0.4], [0, 0, 0.5]);
};

/** Hải đăng canh hệ thống. */
const lighthouse: DrawPart = (mesh) => {
  for (const [x, z, size] of [[-0.7, 0.3, 0.4], [0.65, 0.45, 0.34], [0.5, -0.5, 0.42], [-0.4, -0.55, 0.32]] as const) mesh.ball(size, "#9a958a", [x, 0.12, z]);
  mesh.block([0.85, 0.55, 0.6], CREAM, [1.05, 0.28, 0]).gable([1, 0.35, 0.8], RED, [1.05, 0.55, 0]).box([0.2, 0.36, 0.04], TEAL, [1.05, 0.2, 0.31]);
  for (let i = 0; i < 5; i++) mesh.tube(0.4 - i * 0.045, 0.45 - i * 0.045, 0.42, i % 2 ? RED : CREAM, [0, 0.21 + i * 0.42, 0]);
  mesh.tube(0.34, 0.34, 0.08, DARK, [0, 2.14, 0]).tube(0.2, 0.2, 0.32, "#ffd88f", [0, 2.34, 0]).tube(0.02, 0.3, 0.24, RED, [0, 2.62, 0]);
};

/** Máy móc cho khóa công nghệ và lộ trình tự tạo. */
const MACHINES: readonly DrawPart[] = [blueprint, engine, gauge, console_, wires, padlock, containers, conveyor, gate, lighthouse];

/** Công trình ở mỗi ga hợp với môn học. Khóa lạ và lộ trình tự tạo dùng máy móc. */
const BY_TEMPLATE: Readonly<Record<string, readonly DrawPart[]>> = { chinese: CHINESE, japanese: JAPANESE, english: ENGLISH };

/** Mỗi tuần một công trình. Lộ trình dài hơn bộ công trình thì quay lại từ đầu. */
export function landmarkFor(templateId: string | null, week: number): DrawPart {
  const parts = (templateId && BY_TEMPLATE[templateId]) || MACHINES;
  return parts[week % parts.length]!;
}
