import type { MeshBuilder } from "./journey-mesh";

/** Màu cố định của nhà ga. Mái đổi theo từng ga để hai ga cạnh nhau không giống nhau. */
const STONE = "#bfb39c";
const PAVING = "#d9ccb2";
const SEAM = "#b3a68c";
const TIMBER = "#8a5a3b";
const FRAME = "#33474f";
const GLASS = "#ffe9b8";
const LEAF = "#5f9150";
const ROOFS = ["#b5533c", "#3f6f7d", "#6b7f4a"] as const;
const WALLS = ["#f6eddb", "#eadfcb", "#f1e6e0"] as const;
const COATS = ["#c65a43", "#2f6f8f", "#e2a93b", "#6a5a8c"] as const;

interface Spot {
  x: number;
  z: number;
}

/** Mặt trên của sân ga. Mọi thứ đứng trên ga đều tính cao độ từ đây. */
export const DECK = 0.42;

/** Sân lát gạch, vạch an toàn, bậc lên và khoảng nền phía sau cho nhà ga và công trình. */
function platform(mesh: MeshBuilder, { x, z }: Spot, hasSteps: boolean) {
  mesh.block([8.6, 0.34, 2.5], STONE, [x, 0.13, z - 2.25]).block([8.4, 0.12, 2.36], PAVING, [x, 0.36, z - 2.25]);
  mesh.block([8.2, 0.34, 4], STONE, [x, 0.11, z - 5.3]).block([8, 0.1, 3.9], "#cfc1a4", [x, 0.33, z - 5.3]);
  for (let i = -4; i <= 4; i++) mesh.box([0.04, 0.02, 2.3], SEAM, [x + i * 0.92, DECK + 0.01, z - 2.25]);
  mesh.box([8.3, 0.02, 0.04], SEAM, [x, DECK + 0.01, z - 2.6]);
  mesh.box([8.3, 0.03, 0.2], "#f0b32e", [x, DECK + 0.015, z - 1.4]);
  for (let step = 0; hasSteps && step < 3; step++) mesh.box([0.34, 0.12 + step * 0.12, 1.5], STONE, [x + 5.2 - step * 0.32, 0.06 + step * 0.06, z - 2.3]);
}

/** Hàng rào gỗ sau lưng ga, chừa lối ra ở giữa. */
function fence(mesh: MeshBuilder, { x, z }: Spot) {
  for (const side of [-1, 1]) {
    for (const y of [0.62, 0.92]) mesh.box([3.1, 0.09, 0.07], "#f7f1e3", [x + side * 2.4, y, z - 7.15]);
    for (let i = 0; i < 6; i++) mesh.box([0.12, 0.85, 0.09], "#f7f1e3", [x + side * (0.95 + i * 0.58), 0.72, z - 7.15]);
  }
}

/** Ba kiểu nhà: mái dốc, mái dốc có tháp đồng hồ, mái hai tầng. */
function house(mesh: MeshBuilder, lights: MeshBuilder, { x, z }: Spot, index: number) {
  const style = index % ROOFS.length;
  const [roof, wall] = [ROOFS[style]!, WALLS[style]!];
  const [hx, hz] = [x - 2.35, z - 5.1];
  mesh.block([3.2, 1.7, 2.2], wall, [hx, 1.2, hz]).box([3.3, 0.22, 2.3], "#a99c86", [hx, 0.46, hz]);
  mesh.gable([3.8, 1.15, 2.9], roof, [hx, 2.05, hz]);
  // Gờ ngói chạy dọc mái cho mái có thớ, nhìn từ trên xuống mới ra mái ngói.
  for (let i = 0; i < 7; i++) {
    for (const side of [-1, 1]) mesh.box([0.07, 0.06, 1.8], roof, [hx - 1.65 + i * 0.55, 2.67, hz + side * 0.74], [side * 0.67, 0, 0]);
  }
  mesh.box([3.9, 0.12, 0.16], "#fbf6ea", [hx, 3.2, hz]);
  const front = hz + 1.12;
  mesh.box([0.72, 1.25, 0.06], TIMBER, [hx, 0.98, front]).box([0.9, 0.1, 0.34], roof, [hx, 1.72, front + 0.12]);
  for (const side of [-1, 1]) {
    mesh.box([0.74, 0.84, 0.05], "#fbf6ea", [hx + side * 1.02, 1.3, front]);
    lights.box([0.58, 0.68, 0.06], GLASS, [hx + side * 1.02, 1.3, front + 0.01]);
    mesh.box([0.05, 0.68, 0.08], "#fbf6ea", [hx + side * 1.02, 1.3, front + 0.02]);
    mesh.box([0.84, 0.16, 0.26], TIMBER, [hx + side * 1.02, 0.8, front + 0.1]);
    for (const dx of [-0.24, 0, 0.24]) mesh.ball(0.13, dx ? "#e8705a" : LEAF, [hx + side * 1.02 + dx, 0.95, front + 0.12]);
  }
  if (style === 1) {
    mesh.block([1, 2.5, 1], wall, [hx - 1.1, 2.3, hz]).spire(0.68, 0.9, 4, roof, [hx - 1.1, 3.95, hz]);
    mesh.tube(0.36, 0.36, 0.06, FRAME, [hx - 1.1, 3, hz + 0.51], [Math.PI / 2, 0, 0]);
    lights.tube(0.29, 0.29, 0.07, "#fff8e6", [hx - 1.1, 3, hz + 0.52], [Math.PI / 2, 0, 0]);
    mesh.box([0.05, 0.24, 0.05], FRAME, [hx - 1.1, 3.1, hz + 0.57]).box([0.17, 0.05, 0.05], FRAME, [hx - 1.03, 3, hz + 0.57]);
  } else if (style === 2) {
    mesh.block([1.7, 0.7, 1.2], wall, [hx, 3, hz]).gable([2.2, 0.7, 1.8], roof, [hx, 3.3, hz]);
    lights.box([1.1, 0.34, 0.06], GLASS, [hx, 3.02, hz + 0.6]);
  } else {
    mesh.block([0.42, 1.1, 0.42], "#a5583f", [hx + 1.05, 3, hz - 0.55]).box([0.56, 0.12, 0.56], "#7c4130", [hx + 1.05, 3.58, hz - 0.55]);
  }
}

/** Mái che trên khung thép, có ghế và biển tên ở dưới. */
function shelter(mesh: MeshBuilder, { x, z }: Spot, index: number) {
  const [sx, sz] = [x - 2.5, z - 2.65];
  for (const side of [-1, 1]) {
    mesh.tube(0.06, 0.08, 1.7, FRAME, [sx + side * 1.3, DECK + 0.85, sz]);
    mesh.box([0.07, 0.07, 1.2], FRAME, [sx + side * 1.3, 2.08, sz + 0.1], [-0.12, 0, 0]);
  }
  mesh.box([3.3, 0.08, 0.8], "#dfeeee", [sx, 2.2, sz + 0.38], [-0.2, 0, 0]).box([3.3, 0.08, 0.6], "#cfe2e2", [sx, 2.18, sz - 0.28], [0.2, 0, 0]);
  for (const dx of [-1.1, 0, 1.1]) mesh.box([0.05, 0.1, 0.8], FRAME, [sx + dx, 2.23, sz + 0.38], [-0.2, 0, 0]);
  mesh.box([1.5, 0.08, 0.42], TIMBER, [sx - 0.3, 0.86, sz]).box([1.5, 0.36, 0.07], TIMBER, [sx - 0.3, 1.12, sz - 0.22], [-0.15, 0, 0]);
  for (const dx of [-0.85, 0.25]) mesh.box([0.08, 0.44, 0.36], FRAME, [sx + dx, 0.64, sz]);
  waiting(mesh, [sx + 0.85, DECK, sz + 0.45], COATS[index % COATS.length]!);
  if (index % 2 === 0) waiting(mesh, [sx + 1.35, DECK, sz + 0.62], COATS[(index + 1) % COATS.length]!, 0.75);
}

/** Một hành khách đứng chờ, có vali. */
function waiting(mesh: MeshBuilder, [x, y, z]: readonly [number, number, number], coat: string, size = 1) {
  mesh.tube(0.13 * size, 0.2 * size, 0.62 * size, coat, [x, y + 0.5 * size, z]).ball(0.15 * size, "#f0c9a4", [x, y + 0.95 * size, z]);
  mesh.box([0.2 * size, 0.24 * size, 0.16 * size], "#4a3b38", [x, y + 0.12 * size, z]);
  mesh.block([0.22 * size, 0.3 * size, 0.14 * size], TIMBER, [x + 0.3 * size, y + 0.16 * size, z]);
}

function lampPosts(mesh: MeshBuilder, lights: MeshBuilder, { x, z }: Spot) {
  for (const side of [-1, 1]) {
    const lx = x + side * 4;
    mesh.tube(0.05, 0.08, 1.9, FRAME, [lx, DECK + 0.95, z - 3.1]).tube(0.14, 0.18, 0.14, FRAME, [lx, DECK + 0.07, z - 3.1]);
    mesh.box([0.5, 0.05, 0.05], FRAME, [lx, 2.34, z - 3.1]).spire(0.2, 0.14, 6, FRAME, [lx, 2.6, z - 3.1]);
    lights.ball(0.17, "#fff3da", [lx, 2.42, z - 3.1]);
  }
}

function planter(mesh: MeshBuilder, [x, z]: readonly [number, number]) {
  mesh.block([0.72, 0.36, 0.5], "#b9795a", [x, DECK + 0.18, z]);
  for (const [dx, dz, size] of [[-0.18, 0, 0.23], [0.16, 0.05, 0.26], [0, -0.08, 0.28]] as const) mesh.ball(size, LEAF, [x + dx, DECK + 0.45, z + dz]);
  for (const [dx, dz] of [[-0.2, 0.12], [0.18, 0.18]] as const) mesh.ball(0.09, "#f2c14e", [x + dx, DECK + 0.6, z + dz]);
}

/** Trọn bộ một ga: sân, nhà, mái che, đèn, chậu cây, hàng rào. Phần giữa sân bỏ trống cho thùng hàng. Ga ở chỗ ray vòng thì không có bậc bên hông. */
export function buildStation(mesh: MeshBuilder, lights: MeshBuilder, spot: Spot, index: number, hasSteps: boolean) {
  platform(mesh, spot, hasSteps);
  fence(mesh, spot);
  house(mesh, lights, spot, index);
  shelter(mesh, spot, index);
  lampPosts(mesh, lights, spot);
  planter(mesh, [spot.x - 0.3, spot.z - 3.25]);
  planter(mesh, [spot.x + 3.5, spot.z - 3.45]);
}

/** Giàn giáo quanh công trình chưa xong. Gốc tọa độ ở chân công trình. */
export function buildScaffold(mesh: MeshBuilder, height: number) {
  const [wide, deep] = [1.38, 0.95];
  for (const x of [-wide, wide]) {
    for (const z of [-deep, deep]) mesh.tube(0.045, 0.045, height, "#d89a3a", [x, height / 2, z]);
  }
  for (let y = 0.85; y < height; y += 0.85) {
    for (const z of [-deep, deep]) mesh.box([wide * 2, 0.05, 0.05], "#d89a3a", [0, y, z]);
    for (const x of [-wide, wide]) mesh.box([0.05, 0.05, deep * 2], "#d89a3a", [x, y, 0]);
    mesh.box([wide * 2, 0.05, 0.3], "#b98a55", [0, y + 0.04, deep]);
  }
}
