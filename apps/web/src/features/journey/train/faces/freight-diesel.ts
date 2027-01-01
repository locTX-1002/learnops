import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, createPerimeterSampler } from "../hull";
import { paintLiveryMaterial } from "../livery";
import { addBogie, addGrabIron, addHorn, addRoundLamp, addUnderframe, addWiper, createTrainMaterials, makeHazardTexture } from "../parts";
import type { Section, TrainCar, TrainColors, TrainDetail } from "../types";

const LEAD_LEN = 22.0;
const FLAT_LEN = 17.8;

const hoodSec = (w: number, top: number, bot = 1.24): Section => ({
  width: w,
  top,
  middle: (top + bot) * 0.52,
  bottom: bot,
  acrossExp: 0.2,
  riseExp: 0.22,
});

const shortHoodSampler = createPerimeterSampler(hoodSec(1.12, 2.75), 0.2, 0.22);
const cabSampler = createPerimeterSampler(hoodSec(1.58, 3.88), 0.2, 0.22);
const longHoodSampler = createPerimeterSampler(hoodSec(1.06, 3.46), 0.2, 0.22);

/** Toa chở container 40ft gợn sóng (Docker). */
function buildContainerCar(colors: TrainColors, detail: TrainDetail, index: number): Mesh {
  const b = new MeshBuilder();
  const len = FLAT_LEN;
  // Khung thép xương nhẹ.
  b.box([2.85, 0.28, len], "#2a2f33", [0, 1.06, 0]);
  for (const side of [-1.25, 1.25]) b.box([0.18, 0.26, len], "#3c4246", [side, 1.2, 0]);
  const palettes = [
    ["#0d6f8b", "#084d63"],
    ["#d96c2a", "#9c4816"],
    ["#354b5c", "#233340"],
    ["#14827a", "#0a5751"],
  ];
  const [mainCol, darkCol] = palettes[(index - 1) % palettes.length]!;
  const cLen = 14.6;
  // Thân container ISO, mép nóc và gù góc container.
  b.block([2.56, 2.52, cLen], mainCol, [0, 2.56, 0]);
  for (const sx of [-1.26, 1.26]) for (const sy of [1.34, 3.78]) for (const sz of [-cLen / 2 + 0.14, cLen / 2 - 0.14]) {
    b.box([0.18, 0.18, 0.24], "#d6d9db", [sx, sy, sz]);
  }
  // Gân sóng đứng đặc trưng container hàng hải.
  const ribStep = detail === "full" ? 0.72 : 1.3;
  for (let z = -cLen / 2 + 0.8; z < cLen / 2 - 0.6; z += ribStep) {
    for (const side of [-1.29, 1.29]) {
      b.box([0.06, 2.28, 0.16], darkCol, [side, 2.56, z]);
    }
  }
  // Thanh khóa cửa sau container.
  for (const sx of [-0.45, -0.15, 0.15, 0.45]) {
    b.tube(0.03, 0.03, 2.34, "#bfc5c9", [sx, 2.56, cLen / 2 + 0.04]);
  }
  addBogie(b, len / 2 - 3.0, "lod");
  addBogie(b, -len / 2 + 3.0, "lod");
  addUnderframe(b, len, true, index < 3, detail);
  return b.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.26 }));
}

export function buildFreightDiesel(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const bodyPaintMat = new MeshStandardMaterial({ color: colors.body, roughness: 0.54, metalness: 0.2 });
  const hazardMat = new MeshStandardMaterial({ map: makeHazardTexture(), roughness: 0.68, metalness: 0.15 });
  const longHoodMat = paintLiveryMaterial(
    {
      kind: 1,
      roadNumber: "LO 214",
      colors,
      from: 0,
      to: 14.0,
      length: 14.0,
      roofY: 3.12,
      skirtY: 1.5,
      stripe: { y0: 1.78, y1: 2.02, color: colors.line },
      bodyRoughness: 0.56,
      bodyMetalness: 0.22,
      weathering: 0.86,
      grilles: [
        { s0: 8.6, s1: 12.6, y0: 2.25, y1: 3.08 },
        { s0: 3.2, s1: 5.4, y0: 2.3, y1: 3.0 },
      ],
      exhaustS: [1.6, 2.6, 8.4, 10.2, 12.0],
      bogieS: [10.8],
      windows: [],
      doors: [
        { s: 1.6, bottomY: 1.45, topY: 2.95, halfS: 0.4, style: "single" },
        { s: 6.8, bottomY: 1.45, topY: 2.95, halfS: 0.4, style: "single" },
      ],
      numberPos: { s: 7.9, y: 2.38, size: 0.34, color: "#f6efe0" },
      sectionAt: () => hoodSec(1.06, 3.46),
      angleAt: longHoodSampler.angleAt,
      spokeAt: longHoodSampler.spokeAt,
    },
    Math.min(1024, texSize * 2),
    texSize,
  );

  const buildLead = (): TrainCar => {
    const group = new Group();
    const nz = LEAD_LEN / 2;
    const chassis = new MeshBuilder();
    const metal = new MeshBuilder();
    const glass = new MeshBuilder();
    const lamp = new MeshBuilder();

    // Sàn hành lang dài suốt toàn bộ đầu máy (đỉnh y = 1.24).
    chassis.block([3.28, 0.34, LEAD_LEN - 0.6], "#1d2224", [0, 1.07, 0]);
    for (const side of [-1.62, 1.62]) chassis.box([0.08, 0.14, LEAD_LEN - 0.6], colors.line, [side, 1.18, 0]);

    // Mũi ngắn thấp phía trước (s = 1.0 .. 4.4).
    const shortGeo = buildLoftedShell({
      sectionAt: () => hoodSec(1.12, 2.75),
      sampler: shortHoodSampler,
      rows: [0, 3.4],
      from: 0,
      to: 3.4,
      around: detail === "full" ? 24 : 16,
      capFront: true,
      capRear: true,
    });
    const shortMesh = new Mesh(shortGeo, bodyPaintMat);
    shortMesh.position.z = nz - 1.0;
    shortMesh.castShadow = shortMesh.receiveShadow = true;
    group.add(shortMesh);
    // Cửa chớp tản nhiệt nhỏ mặt mũi ngắn + dải cam cảnh báo.
    chassis.box([2.28, 0.22, 0.12], colors.line, [0, 1.85, nz - 0.98]);
    chassis.box([2.28, 0.1, 3.46], colors.line, [0, 1.85, nz - 2.7]);
    chassis.box([1.1, 0.28, 0.1], "#172021", [0, 1.48, nz - 0.98]);
    for (let k = -1; k <= 1; k++) metal.box([1.0, 0.03, 0.06], "#465456", [0, 1.48 + k * 0.08, nz - 0.93]);

    // Ca-bin cao lùi lại sau mũi ngắn (s = 4.4 .. 8.0).
    const cabGeo = buildLoftedShell({
      sectionAt: () => hoodSec(1.58, 3.88),
      sampler: cabSampler,
      rows: [0, 3.6],
      from: 0,
      to: 3.6,
      around: detail === "full" ? 24 : 16,
      capFront: true,
      capRear: true,
    });
    const cabMesh = new Mesh(cabGeo, bodyPaintMat);
    cabMesh.position.z = nz - 4.4;
    cabMesh.castShadow = cabMesh.receiveShadow = true;
    group.add(cabMesh);
    chassis.block([3.26, 0.22, 3.88], colors.roof, [0, 3.92, nz - 6.2]);

    // Kính buồng lái trước & sau + mái che nắng + gạt nước.
    for (const side of [-1, 1]) {
      chassis.box([1.1, 0.88, 0.14], "#151a1c", [side * 0.72, 3.22, nz - 4.38]);
      glass.box([0.92, 0.72, 0.08], "#182936", [side * 0.72, 3.22, nz - 4.34]);
      addWiper(metal, [side * 0.72, 2.88, nz - 4.26], 0.56, side * 0.22);
      chassis.box([1.06, 0.08, 0.34], "#1e2426", [side * 0.72, 3.68, nz - 4.22]);
      // Bảng số tối cạnh đèn pha trên trán ca-bin.
      chassis.box([0.62, 0.26, 0.14], "#15191c", [side * 0.56, 3.66, nz - 4.34]);
      metal.box([0.46, 0.09, 0.06], "#f1ece0", [side * 0.56, 3.66, nz - 4.26]);
      // Cửa kính hông ca-bin có thanh chia cửa lùa & khung cao su đậm.
      chassis.box([0.1, 0.86, 1.48], "#151a1c", [side * 1.56, 3.16, nz - 6.1]);
      glass.box([0.12, 0.72, 1.32], "#2a4a62", [side * 1.6, 3.16, nz - 6.1]);
      chassis.box([0.14, 0.76, 0.07], "#151a1c", [side * 1.62, 3.16, nz - 6.1]);
      chassis.box([0.12, 0.08, 1.52], "#1e2426", [side * 1.64, 3.6, nz - 6.1]);
    }

    // Thùng máy dài phía sau ca-bin (s = 8.0 .. 21.4).
    const longGeo = buildLoftedShell({
      sectionAt: () => hoodSec(1.06, 3.46),
      sampler: longHoodSampler,
      rows: [0, 13.4],
      from: 0,
      to: 13.4,
      around: detail === "full" ? 28 : 18,
      capFront: true,
      capRear: true,
    });
    const longMesh = new Mesh(longGeo, longHoodMat);
    longMesh.position.z = nz - 8.0;
    longMesh.castShadow = longMesh.receiveShadow = true;
    group.add(longMesh);

    // Ống xả kép trên nóc (đủ 24 cạnh + vành muội đen), vòm quạt tản nhiệt và còi kèn 3 ống.
    for (const dz of [9.6, 10.6]) {
      chassis.tube(0.24, 0.28, 0.56, "#1f2326", [0, 3.74, nz - dz], undefined, 24);
      chassis.tube(0.22, 0.24, 0.08, "#0f1112", [0, 4.02, nz - dz], undefined, 24);
    }
    for (const dz of [16.4, 18.2, 20.0]) {
      chassis.tube(0.68, 0.74, 0.22, "#242c2e", [0, 3.56, nz - dz], undefined, 24);
      chassis.tube(0.56, 0.56, 0.26, "#111617", [0, 3.58, nz - dz], undefined, 24);
    }
    addHorn(metal, 0, 4.02, nz - 5.1, 3);

    // Hành lang & lan can thép an toàn thật chạy hai bên thùng máy và quanh mũi!
    for (const side of [-1, 1]) {
      const rx = side * 1.54;
      metal.tube(0.032, 0.032, 12.8, "#d8a83c", [rx, 2.18, nz - 14.8], [Math.PI / 2, 0, 0]);
      metal.tube(0.026, 0.026, 3.4, "#d8a83c", [rx, 2.18, nz - 2.6], [Math.PI / 2, 0, 0]);
      const postStep = detail === "full" ? 1.85 : 3.2;
      for (let s = 1.0; s <= 4.3; s += 1.5) metal.tube(0.024, 0.024, 0.98, "#d8a83c", [rx, 1.7, nz - s]);
      for (let s = 8.4; s <= 21.2; s += postStep) metal.tube(0.024, 0.024, 0.98, "#d8a83c", [rx, 1.7, nz - s]);
      // Lan can mặt trước + bậc lên hai bên.
      metal.tube(0.03, 0.03, 0.88, "#d8a83c", [side * 1.12, 2.18, nz - 0.5], [0, 0, Math.PI / 2]);
      metal.tube(0.024, 0.024, 0.98, "#d8a83c", [side * 0.72, 1.7, nz - 0.5]);
      addGrabIron(metal, side * 1.52, 0.65, 2.18, nz - 0.5, "#e2a93b");
    }

    // Xà đệm vạch chéo cảnh báo vàng/đen ở đầu mũi + đèn pha kép trên mũi & trán ca-bin.
    const beam = new Mesh(new PlaneGeometry(3.26, 0.66), hazardMat);
    beam.position.set(0, 0.86, nz - 0.24);
    group.add(beam);
    chassis.bevel([3.26, 0.68, 0.22], "#232629", [0, 0.86, nz - 0.36], undefined, 0.035, 2);
    chassis.block([1.8, 0.36, 0.55], "#1c2022", [0, 0.44, nz - 0.65]);

    addRoundLamp(metal, lamp, [-0.3, 2.42, nz - 0.92], 0.14, "#d2d7da", true, 24);
    addRoundLamp(metal, lamp, [0.3, 2.42, nz - 0.92], 0.14, "#d2d7da", true, 24);
    addRoundLamp(metal, lamp, [0, 3.68, nz - 4.32], 0.15, "#e0e4e6", true, 24);

    addBogie(chassis, nz - 4.4, detail);
    addBogie(chassis, -nz + 4.4, detail);
    addUnderframe(chassis, LEAD_LEN, true, true, detail);

    group.add(chassis.build(mats.chassis), metal.build(mats.chrome), glass.build(mats.glass), lamp.build(mats.lamp));
    group.scale.setScalar(scale);

    return {
      group,
      length: LEAD_LEN * scale,
      headlights: {
        lamps: [
          [-0.3 * scale, 2.42 * scale, -0.92 * scale],
          [0.3 * scale, 2.42 * scale, -0.92 * scale],
          [0, 3.68 * scale, -4.32 * scale],
        ],
        beamOrigin: [0, 1.55 * scale, -0.25 * scale],
      },
      lampMaterial: mats.lamp,
    };
  };

  const trailers = [1, 2, 3].map((i): TrainCar => {
    const group = new Group();
    group.add(buildContainerCar(colors, detail, i));
    group.scale.setScalar(scale);
    return { group, length: FLAT_LEN * scale };
  });

  return [buildLead(), ...trailers];
}
