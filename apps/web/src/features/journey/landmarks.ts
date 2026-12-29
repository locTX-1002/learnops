import type { MeshBuilder } from "./journey-mesh";

export type DrawPart = (mesh: MeshBuilder) => void;

const RED = "#b3261e";
const JADE = "#2f7d6b";
const GOLD = "#e0a83a";
const TILE = "#3d5a66";
const WHITE = "#f6f1e6";
const STONE = "#c9c4b6";
const WOOD = "#7a4a32";
const DARK = "#2a3439";

/** Mái chùa: tầng ngói xòe, bốn góc cong lên. */
function eaves(mesh: MeshBuilder, half: number, rise: number, color: string, y: number, trim = GOLD) {
  mesh.box([half * 2.02, 0.09, half * 2.02], trim, [0, y - 0.03, 0]).spire(half * 1.02, rise, 4, color, [0, y + rise / 2, 0]);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    mesh.box([0.26, 0.06, 0.09], trim, [x * half * 1.03, y + 0.04, z * half * 1.03], [0, (-x * z * Math.PI) / 4, x * 0.55]);
  }
}

function lantern(mesh: MeshBuilder, color: string, [x, y, z]: readonly [number, number, number], size = 1) {
  mesh.ball(0.21 * size, color, [x, y, z]).tube(0.1 * size, 0.1 * size, 0.07 * size, GOLD, [x, y + 0.2 * size, z]);
  mesh.tube(0.1 * size, 0.1 * size, 0.07 * size, GOLD, [x, y - 0.2 * size, z]).box([0.03, 0.22 * size, 0.03], GOLD, [x, y - 0.33 * size, z]);
}

// Tiếng Trung

const paifang: DrawPart = (mesh) => {
  for (const [x, tall] of [[-1.25, 1.5], [-0.5, 2], [0.5, 2], [1.25, 1.5]] as const) {
    mesh.tube(0.1, 0.1, tall, RED, [x, tall / 2, 0]).block([0.3, 0.24, 0.36], STONE, [x, 0.12, 0]);
  }
  mesh.box([1.15, 0.34, 0.14], JADE, [0, 1.75, 0]).box([0.8, 0.22, 0.17], GOLD, [0, 1.75, 0]);
  mesh.gable([1.7, 0.36, 0.72], TILE, [0, 2, 0]);
  for (const side of [-1, 1]) mesh.box([0.85, 0.24, 0.12], JADE, [side * 0.88, 1.3, 0]).gable([1.05, 0.28, 0.6], TILE, [side * 0.98, 1.5, 0]);
};

const pagoda: DrawPart = (mesh) => {
  mesh.block([2, 0.22, 2], STONE, [0, 0.11, 0]);
  for (let i = 0; i < 4; i++) {
    const half = 0.62 - i * 0.1;
    const y = 0.22 + i * 0.68;
    mesh.box([half * 2, 0.5, half * 2], RED, [0, y + 0.25, 0]).box([half * 0.7, 0.36, half * 2.04], GOLD, [0, y + 0.22, 0]);
    eaves(mesh, half + 0.28, 0.24, TILE, y + 0.5);
  }
  mesh.tube(0.03, 0.09, 0.6, GOLD, [0, 3.2, 0]).ball(0.1, GOLD, [0, 3.2, 0]);
};

const lanterns: DrawPart = (mesh) => {
  for (const x of [-1.2, 1.2]) mesh.tube(0.08, 0.1, 2.3, WOOD, [x, 1.15, 0]).box([0.5, 0.08, 0.08], WOOD, [x, 2.2, 0]);
  for (const [y, z] of [[2.2, 0.16], [1.55, -0.16]] as const) {
    mesh.box([2.4, 0.03, 0.03], DARK, [0, y, z]);
    for (const x of [-0.85, -0.28, 0.28, 0.85]) lantern(mesh, x * z > 0 ? "#d8342a" : "#e8762f", [x, y - 0.3, z], 1.05);
  }
};

const teahouse: DrawPart = (mesh) => {
  mesh.tube(1.15, 1.2, 0.24, STONE, [0, 0.12, 0]);
  for (let i = 0; i < 6; i++) mesh.tube(0.07, 0.07, 1.2, RED, [Math.cos((i * Math.PI) / 3) * 0.9, 0.84, Math.sin((i * Math.PI) / 3) * 0.9]);
  mesh.spire(1.35, 0.62, 6, JADE, [0, 1.75, 0]).spire(0.75, 0.52, 6, JADE, [0, 2.22, 0]).ball(0.12, GOLD, [0, 2.52, 0]);
  mesh.tube(0.36, 0.36, 0.08, WOOD, [0, 0.66, 0]).tube(0.08, 0.12, 0.4, WOOD, [0, 0.44, 0]).ball(0.13, WHITE, [0, 0.8, 0]);
};

const moonBridge: DrawPart = (mesh) => {
  mesh.box([2.9, 0.06, 1.7], "#79b7c4", [0, 0.05, 0]).arch(0.72, 0.17, STONE, [0, 0.05, 0.45]).arch(0.72, 0.17, STONE, [0, 0.05, -0.45]);
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.2;
    const at = [Math.sin(angle) * 1.35, Math.cos(angle) * 1.35 - 0.38, 0] as const;
    mesh.box([0.3, 0.12, 1.1], WHITE, at, [0, 0, -angle]);
    for (const z of [-0.52, 0.52]) mesh.box([0.08, 0.34, 0.08], STONE, [at[0], at[1] + 0.2, z]);
  }
};

const watchtower: DrawPart = (mesh) => {
  for (const side of [-1, 1]) {
    mesh.block([0.9, 0.95, 0.9], "#b7a78c", [side * 1.05, 0.48, 0]);
    for (const x of [-0.28, 0.05, 0.36]) for (const z of [-0.38, 0.38]) mesh.box([0.18, 0.18, 0.14], "#a5957a", [side * (1.02 + x), 1.04, z]);
  }
  mesh.block([1.3, 1.9, 1.3], "#c2b397", [0, 0.95, 0]).box([1.45, 0.14, 1.45], "#a5957a", [0, 1.92, 0]);
  for (const x of [-0.36, 0, 0.36]) mesh.box([0.2, 0.34, 0.04], DARK, [x, 1.45, 0.65]);
  for (const x of [-0.58, 0, 0.58]) for (const z of [-0.58, 0.58]) mesh.box([0.26, 0.24, 0.2], "#a5957a", [x, 2.1, z]);
  mesh.box([0.04, 0.9, 0.04], DARK, [0, 2.4, 0]).box([0.5, 0.3, 0.03], RED, [0.27, 2.68, 0]);
};

const drumTower: DrawPart = (mesh) => {
  mesh.block([2.1, 0.85, 1.5], "#9c4a38", [0, 0.43, 0]).arch(0.27, 0.09, STONE, [0, 0.36, 0.74]).box([0.5, 0.42, 0.04], DARK, [0, 0.21, 0.75]);
  mesh.box([1.5, 0.62, 1], RED, [0, 1.18, 0]).gable([2.3, 0.3, 1.8], JADE, [0, 1.48, 0]);
  mesh.box([1.2, 0.42, 0.8], RED, [0, 1.92, 0]).gable([1.9, 0.52, 1.4], JADE, [0, 2.12, 0]).box([1.95, 0.08, 0.1], GOLD, [0, 2.64, 0]);
  mesh.tube(0.26, 0.26, 0.5, "#c9402f", [0, 1.16, 0.55], [Math.PI / 2, 0, 0]).tube(0.22, 0.22, 0.52, WHITE, [0, 1.16, 0.55], [Math.PI / 2, 0, 0]);
};

const templeOfHeaven: DrawPart = (mesh) => {
  [1.3, 1.12, 0.96].forEach((radius, i) => mesh.tube(radius, radius + 0.04, 0.16, WHITE, [0, 0.08 + i * 0.16, 0]));
  [0.74, 0.6, 0.44].forEach((radius, i) => {
    const y = 0.48 + i * 0.68;
    mesh.tube(radius, radius, 0.46, i % 2 ? JADE : RED, [0, y + 0.22, 0]).spire(radius + 0.3, 0.34, 24, "#2b5c9a", [0, y + 0.6, 0]);
    mesh.tube(radius + 0.31, radius + 0.31, 0.05, GOLD, [0, y + 0.43, 0]);
  });
  mesh.ball(0.14, GOLD, [0, 2.7, 0]);
};

// Tiếng Nhật

const torii: DrawPart = (mesh) => {
  for (const x of [-0.95, 0.95]) mesh.tube(0.13, 0.16, 2, "#d5402b", [x, 1, 0], [0, 0, -Math.sign(x) * 0.05]).tube(0.22, 0.24, 0.18, DARK, [x * 1.04, 0.09, 0]);
  mesh.box([2.3, 0.16, 0.18], "#d5402b", [0, 1.55, 0]).box([2.9, 0.2, 0.3], "#d5402b", [0, 2.04, 0]).box([3.05, 0.11, 0.4], DARK, [0, 2.2, 0]);
  mesh.box([0.3, 0.32, 0.1], GOLD, [0, 1.8, 0.08]);
  for (const x of [-1.25, 1.25]) mesh.box([0.5, 0.1, 0.38], DARK, [x * 1.13, 2.26, 0], [0, 0, x * 0.2]);
};

const castle: DrawPart = (mesh) => {
  mesh.spire(1.3, 1.2, 4, "#9a958a", [0, 0.42, 0]).block([1.75, 0.5, 1.75], "#a8a397", [0, 0.6, 0]);
  [0.74, 0.58, 0.42].forEach((half, i) => {
    const y = 0.85 + i * 0.66;
    mesh.box([half * 2, 0.5, half * 2], WHITE, [0, y + 0.22, 0]);
    for (const x of [-0.5, 0, 0.5]) mesh.box([0.14, 0.2, 0.04], DARK, [x * half * 1.3, y + 0.24, half]);
    eaves(mesh, half + 0.2, 0.24, "#4b6a70", y + 0.46, WHITE);
  });
  for (const x of [-0.2, 0.2]) mesh.ball(0.09, GOLD, [x, 2.95, 0]);
};

const stoneLantern: DrawPart = (mesh) => {
  mesh.tube(0.55, 0.65, 0.2, STONE, [0, 0.1, 0]).tube(0.18, 0.24, 0.95, STONE, [0, 0.66, 0]).tube(0.5, 0.3, 0.2, STONE, [0, 1.22, 0]);
  mesh.block([0.6, 0.5, 0.6], STONE, [0, 1.55, 0]).box([0.32, 0.32, 0.64], "#ffd88f", [0, 1.55, 0]).box([0.64, 0.32, 0.32], "#ffd88f", [0, 1.55, 0]);
  mesh.spire(0.78, 0.46, 6, "#8f8b7f", [0, 2.02, 0]).ball(0.13, STONE, [0, 2.3, 0]);
  for (const [x, z, size] of [[-1.05, 0.35, 0.34], [1, 0.42, 0.28], [0.85, -0.5, 0.42]] as const) mesh.ball(size, "#6f9a55", [x, size * 0.6, z]);
};

const redBridge: DrawPart = (mesh) => {
  mesh.box([2.9, 0.06, 1.7], "#79b7c4", [0, 0.05, 0]);
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.17;
    const at = [Math.sin(angle) * 1.65, Math.cos(angle) * 1.65 - 0.95, 0] as const;
    mesh.box([0.3, 0.1, 0.95], "#c9743f", at, [0, 0, -angle]);
    for (const z of [-0.48, 0.48]) {
      mesh.box([0.32, 0.08, 0.08], "#d5402b", [at[0], at[1] + 0.48, z], [0, 0, -angle]);
      if (i % 2 === 0) mesh.box([0.09, 0.5, 0.09], "#d5402b", [at[0], at[1] + 0.25, z]);
    }
  }
};

const fujiGarden: DrawPart = (mesh) => {
  mesh.spire(1.55, 1.9, 14, "#6f86a6", [0, 0.95, 0]).spire(0.62, 0.76, 14, WHITE, [0, 1.56, 0]);
  for (const [x, z] of [[-1.15, 0.75], [1.1, 0.8], [0.15, 1.1]] as const) {
    mesh.tube(0.05, 0.08, 0.5, WOOD, [x, 0.25, z]);
    for (const [dx, dy] of [[-0.15, 0.55], [0.17, 0.6], [0, 0.78]] as const) mesh.ball(0.24, "#f2a7bd", [x + dx, dy, z]);
  }
};

const fiveStorey: DrawPart = (mesh) => {
  mesh.block([1.9, 0.2, 1.9], STONE, [0, 0.1, 0]);
  for (let i = 0; i < 5; i++) {
    const half = 0.5 - i * 0.055;
    const y = 0.2 + i * 0.52;
    mesh.box([half * 2, 0.36, half * 2], WHITE, [0, y + 0.18, 0]);
    for (const x of [-1, 0, 1]) mesh.box([0.07, 0.36, half * 2.04], "#a8402f", [x * half * 0.93, y + 0.18, 0]);
    eaves(mesh, half + 0.32, 0.17, "#46565c", y + 0.37, "#a8402f");
  }
  mesh.tube(0.03, 0.05, 0.8, GOLD, [0, 3.15, 0]);
  for (let i = 0; i < 4; i++) mesh.tube(0.1, 0.1, 0.04, GOLD, [0, 2.98 + i * 0.13, 0]);
};

// Tiếng Anh

const clockTower: DrawPart = (mesh) => {
  mesh.block([1.15, 0.3, 1.15], STONE, [0, 0.15, 0]).box([0.8, 2, 0.8], "#d9b878", [0, 1.25, 0]);
  for (const x of [-0.3, 0, 0.3]) for (const turn of [0, Math.PI / 2]) mesh.box([0.07, 1.75, 0.86], "#b8945a", turn ? [0, 1.2, x] : [x, 1.2, 0], [0, turn, 0]);
  mesh.block([1, 0.72, 1], "#e3c68c", [0, 2.4, 0]);
  for (const [at, turn] of [[[0, 2.4, 0.51], [Math.PI / 2, 0, 0]], [[0.51, 2.4, 0], [0, 0, Math.PI / 2]], [[-0.51, 2.4, 0], [0, 0, Math.PI / 2]]] as const) mesh.tube(0.3, 0.3, 0.05, WHITE, at, turn);
  mesh.box([0.05, 0.24, 0.04], DARK, [0, 2.49, 0.55]).box([0.18, 0.05, 0.04], DARK, [0.07, 2.4, 0.55]);
  mesh.spire(0.6, 0.85, 4, "#4a6169", [0, 3.18, 0]).ball(0.08, GOLD, [0, 3.62, 0]);
};

const phoneBox: DrawPart = (mesh) => {
  mesh.block([1.15, 0.16, 1.15], DARK, [0, 0.08, 0]).block([0.96, 2.05, 0.96], "#c8251d", [0, 1.18, 0]).block([1.08, 0.24, 1.08], "#c8251d", [0, 2.28, 0]);
  mesh.box([0.7, 0.13, 1.1], WHITE, [0, 2.27, 0]).dome(0.52, "#a81c15", [0, 2.38, 0]);
  for (const turn of [0, Math.PI / 2]) {
    mesh.box([0.66, 1.5, 1], "#cfe7ea", [0, 1.22, 0], [0, turn, 0]);
    for (const y of [0.72, 1.05, 1.38, 1.71]) mesh.box([0.7, 0.05, 1.03], "#c8251d", [0, y, 0], [0, turn, 0]);
    for (const x of [-0.12, 0.12]) mesh.box([0.04, 1.5, 1.03], "#c8251d", turn ? [0, 1.22, x] : [x, 1.22, 0], [0, turn, 0]);
  }
  mesh.box([0.6, 0.08, 0.35], WOOD, [1.12, 0.45, 0.2]).box([0.08, 0.45, 0.3], DARK, [1.12, 0.22, 0.2]);
};

const bus: DrawPart = (mesh) => {
  mesh.block([2.6, 1.55, 0.95], "#c8251d", [0, 1.02, 0]).box([2.62, 0.08, 0.98], WHITE, [0, 1.02, 0]).block([2.45, 0.12, 0.88], "#efe7d6", [0, 1.84, 0]);
  for (const y of [0.72, 1.4]) for (let i = 0; i < 5; i++) mesh.box([0.38, 0.32, 0.99], "#bfe0e8", [-1 + i * 0.49, y, 0]);
  for (const y of [0.74, 1.4]) mesh.box([2.63, 0.38, 0.74], "#bfe0e8", [0, y, 0]);
  for (const x of [-0.82, 0.82]) for (const z of [-0.42, 0.42]) {
    mesh.tube(0.26, 0.26, 0.16, DARK, [x, 0.27, z], [Math.PI / 2, 0, 0]).tube(0.12, 0.12, 0.18, STONE, [x, 0.27, z], [Math.PI / 2, 0, 0]);
  }
};

const towerBridge: DrawPart = (mesh) => {
  mesh.box([3, 0.06, 1.6], "#79b7c4", [0, 0.05, 0]).box([3, 0.12, 0.6], "#7a8b92", [0, 0.75, 0]).box([1.3, 0.12, 0.4], "#5f9fc0", [0, 1.75, 0]);
  for (const x of [-0.78, 0.78]) {
    mesh.block([0.72, 0.6, 0.95], STONE, [x, 0.3, 0]).box([0.54, 1.5, 0.7], "#d6c7a1", [x, 1.4, 0]).spire(0.36, 0.62, 4, "#50707c", [x, 2.45, 0]);
    for (const y of [1.15, 1.6]) mesh.box([0.2, 0.26, 0.74], DARK, [x, y, 0]);
    for (const dx of [-0.24, 0.24]) for (const dz of [-0.32, 0.32]) mesh.spire(0.09, 0.42, 6, "#50707c", [x + dx, 2.32, dz]);
    mesh.box([0.95, 0.07, 0.07], "#5f9fc0", [x * 1.58, 1.32, 0], [0, 0, -Math.sign(x) * 0.85]);
  }
};

const theatre: DrawPart = (mesh) => {
  mesh.tube(1.2, 1.25, 0.2, STONE, [0, 0.1, 0]).tube(1.08, 1.08, 1.25, WHITE, [0, 0.8, 0]);
  for (let i = 0; i < 12; i++) {
    const [sin, cos] = [Math.sin((i * Math.PI) / 6), Math.cos((i * Math.PI) / 6)];
    mesh.box([0.09, 1.25, 0.06], WOOD, [sin * 1.09, 0.8, cos * 1.09], [0, (i * Math.PI) / 6, 0]);
  }
  for (const y of [0.45, 0.95]) mesh.tube(1.1, 1.1, 0.07, WOOD, [0, y, 0]);
  mesh.tube(0.62, 1.32, 0.42, "#b08a4e", [0, 1.62, 0]).tube(0.6, 0.6, 0.06, DARK, [0, 1.83, 0]);
  mesh.box([0.7, 0.5, 0.55], WHITE, [0, 1.95, -0.62]).gable([0.95, 0.36, 0.85], "#8f6c39", [0, 2.18, -0.62]);
  mesh.box([0.03, 0.6, 0.03], DARK, [0, 2.75, -0.62]).box([0.4, 0.24, 0.03], RED, [0.2, 2.92, -0.62]);
};

const library: DrawPart = (mesh) => {
  mesh.block([2.7, 0.18, 1.7], STONE, [0, 0.09, 0]).block([2.45, 0.16, 1.5], WHITE, [0, 0.26, 0]).box([2.1, 1.2, 1], "#e7dcc4", [0, 0.94, -0.12]);
  for (let i = 0; i < 6; i++) mesh.tube(0.09, 0.11, 1.15, WHITE, [-1 + i * 0.4, 0.91, 0.55]);
  mesh.box([2.4, 0.18, 1.45], WHITE, [0, 1.58, 0]).gable([2.5, 0.55, 1.55], "#6b8a8f", [0, 1.67, 0]);
  mesh.box([0.42, 0.8, 0.05], WOOD, [0, 0.74, 0.4]).dome(0.45, JADE, [0, 2.05, 0]).ball(0.08, GOLD, [0, 2.55, 0]);
};

export const CHINESE: readonly DrawPart[] = [lanterns, paifang, teahouse, pagoda, moonBridge, watchtower, drumTower, templeOfHeaven];
export const JAPANESE: readonly DrawPart[] = [torii, stoneLantern, redBridge, fujiGarden, fiveStorey, castle];
export const ENGLISH: readonly DrawPart[] = [phoneBox, bus, theatre, towerBridge, library, clockTower];
