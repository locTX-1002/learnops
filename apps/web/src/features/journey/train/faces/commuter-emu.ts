import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, createPerimeterSampler } from "../hull";
import { paintLiveryMaterial } from "../livery";
import { addBogie, addGangway, addGrabIron, addPantograph, addRoundLamp, addUnderframe, addWiper, createTrainMaterials, makeDestinationTexture } from "../parts";
import type { Section, TrainCar, TrainColors, TrainDetail, WindowDef } from "../types";

const LEAD_LEN = 23.0;
const COACH_LEN = 17.8;

/** Tàu ngoại ô: mặt gần phẳng, nóc tròn hình thùng rượu. */
const commuterSec = (): Section => ({
  width: 1.66,
  top: 3.74,
  middle: 2.02,
  bottom: 0.72,
  acrossExp: 0.32,
  riseExp: 0.78,
});

const sampler = createPerimeterSampler(commuterSec(), 0.32, 0.78);

function commuterWindows(fromS: number, count: number, gap: number, seedBase: number): WindowDef[] {
  return Array.from({ length: count }, (_, i) => ({
    s: fromS + i * gap,
    y: 2.34,
    halfS: 0.62,
    halfY: 0.44,
    radius: 0.08,
    tone: "warm",
    seed: seedBase + i * 11,
  }));
}

export function buildCommuterEmu(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const signTex = makeDestinationTexture("LEARNOPS · LO 418");
  const signMat = new MeshStandardMaterial({ map: signTex, emissive: "#ffe0a4", emissiveMap: signTex, emissiveIntensity: 0.65, roughness: 0.4 });

  const makeMat = (len: number, isLead: boolean) =>
    paintLiveryMaterial(
      {
        kind: 3,
        roadNumber: "LO 418",
        colors,
        from: 0,
        to: len,
        length: len,
        roofY: 3.12,
        skirtY: 1.04,
        stripe: { y0: 1.48, y1: 1.72, color: colors.line },
        bodyRoughness: 0.5,
        bodyMetalness: 0.14,
        weathering: 0.52,
        bogieS: [3.2, len - 3.2],
        windows: isLead
          ? [...commuterWindows(3.8, 2, 1.45, 7), ...commuterWindows(9.2, 2, 1.45, 29), ...commuterWindows(14.8, 2, 1.45, 53)]
          : [...commuterWindows(1.8, 2, 1.4, 71), ...commuterWindows(7.1, 3, 1.38, 97), ...commuterWindows(13.8, 2, 1.4, 127)],
        // Hai cửa trượt đôi mỗi toa.
        doors: isLead
          ? [
              { s: 7.1, bottomY: 0.9, topY: 2.86, halfS: 0.78, style: "double", hasWindow: true },
              { s: 12.6, bottomY: 0.9, topY: 2.86, halfS: 0.78, style: "double", hasWindow: true },
              { s: 19.6, bottomY: 0.9, topY: 2.86, halfS: 0.78, style: "double", hasWindow: true },
            ]
          : [
              { s: 5.0, bottomY: 0.9, topY: 2.86, halfS: 0.78, style: "double", hasWindow: true },
              { s: 12.0, bottomY: 0.9, topY: 2.86, halfS: 0.78, style: "double", hasWindow: true },
            ],
        numberPos: { s: isLead ? 2.1 : 2.3, y: 1.24, size: 0.28, color: "#33220a" },
        isLead,
        sectionAt: commuterSec,
        angleAt: sampler.angleAt,
        spokeAt: sampler.spokeAt,
      },
      Math.min(1024, texSize * 2),
      texSize,
    );

  const leadMat = makeMat(LEAD_LEN, true);
  const coachMat = makeMat(COACH_LEN, false);

  const buildCar = (index: number): TrainCar => {
    const isLead = index === 0;
    const len = isLead ? LEAD_LEN : COACH_LEN;
    const group = new Group();
    const chassis = new MeshBuilder();
    const metal = new MeshBuilder();
    const glass = new MeshBuilder();
    const lamp = new MeshBuilder();

    const shellGeo = buildLoftedShell({
      sectionAt: commuterSec,
      sampler,
      rows: isLead ? [0, 0.06, 0.14, 0.25, 0.38, len - 0.35, len] : [0, len],
      from: 0,
      to: len,
      around: isLead ? (detail === "full" ? 36 : 22) : 20,
      capFront: true,
      capRear: true,
      bevelFront: isLead ? 0.38 : 0.35,
      bevelRear: index < 3 ? 0.35 : 0.12,
    });
    const shell = new Mesh(shellGeo, isLead ? leadMat : coachMat);
    shell.position.z = len / 2;
    shell.castShadow = shell.receiveShadow = true;
    group.add(shell);

    const nz = len / 2;
    if (isLead) {
      // Cửa nối toa giữa: cánh cửa vàng tách lớp rõ, mép gioăng cao su nổi 4 cạnh, ô kính và tay nắm chrome.
      chassis.box([0.88, 2.02, 0.08], colors.body, [0, 2.02, nz + 0.08]);
      // Bốn cạnh mép gioăng cao su đen bao quanh cửa nối toa (không chồng lấn z-fighting).
      chassis.bevel([0.14, 2.26, 0.14], "#181b1e", [-0.51, 2.02, nz + 0.1], undefined, 0.03, 2);
      chassis.bevel([0.14, 2.26, 0.14], "#181b1e", [0.51, 2.02, nz + 0.1], undefined, 0.03, 2);
      chassis.bevel([1.16, 0.14, 0.14], "#181b1e", [0, 3.08, nz + 0.1], undefined, 0.03, 2);
      chassis.bevel([1.16, 0.14, 0.14], "#181b1e", [0, 0.96, nz + 0.1], undefined, 0.03, 2);
      // Ô kính cửa giữa có khung cao su tách lớp và bệ dưới kim loại.
      chassis.bevel([0.66, 0.78, 0.04], "#181c1f", [0, 2.46, nz + 0.128], undefined, 0.015, 2);
      glass.box([0.54, 0.66, 0.035], "#243e52", [0, 2.46, nz + 0.148]);
      metal.box([0.64, 0.035, 0.04], "#b8c0c6", [0, 2.07, nz + 0.148]);
      // Ốp chân thép và tay nắm đứng có đế bắt ốc.
      metal.box([0.74, 0.28, 0.03], "#8d959b", [0, 1.18, nz + 0.135]);
      metal.box([0.07, 0.34, 0.025], "#9ea6ac", [0.3, 1.82, nz + 0.13]);
      metal.tube(0.022, 0.022, 0.26, "#e0e4e8", [0.3, 1.82, nz + 0.178], undefined, 16);
      metal.box([0.03, 0.03, 0.05], "#cfd4d8", [0.3, 1.94, nz + 0.155]);
      metal.box([0.03, 0.03, 0.05], "#cfd4d8", [0.3, 1.7, nz + 0.155]);
      // Tay vịn hai bên cửa nối toa.
      for (const side of [-1, 1]) {
        addGrabIron(metal, side * 0.66, 1.08, 2.94, nz + 0.22);
        // Cửa kính buồng lái hai bên mặt tàu (bo khung nhẹ, nằm gọn bên trong mép bo).
        chassis.bevel([0.8, 0.92, 0.14], "#191c1e", [side * 1.04, 2.42, nz + 0.02], undefined, 0.03, 1);
        glass.box([0.64, 0.74, 0.08], "#243e52", [side * 1.04, 2.42, nz + 0.07]);
        addWiper(metal, [side * 1.04, 2.04, nz + 0.14], 0.54, side * 0.18);
        // Đèn pha tròn đủ 24 cạnh đặt gọn dưới kính hai bên.
        addRoundLamp(metal, lamp, [side * 1.08, 1.24, nz + 0.09], 0.135, "#d6dade", true, 24);
        // Vạch đỏ gọn vừa trong mép bo tròn của mặt tàu.
        chassis.bevel([0.84, 0.17, 0.06], colors.line, [side * 1.04, 1.56, nz + 0.02], undefined, 0.02, 1);
      }

      // Bảng ga đến sáng dịu có chữ rõ ràng đặt nhô hẳn trước mặt vỏ.
      chassis.bevel([1.84, 0.44, 0.22], "#181c1e", [0, 3.28, nz + 0.06], undefined, 0.035, 2);
      const sign = new Mesh(new PlaneGeometry(1.68, 0.36), signMat);
      sign.position.set(0, 3.28, nz + 0.19);
      group.add(sign);

      // Váy gầm bo cạnh đơn giản và móc nối.
      chassis.bevel([2.9, 0.34, 0.65], "#2f3336", [0, 0.46, nz - 0.18], undefined, 0.05, 2);
      // Nóc tròn + 3 cụm điều hòa nhỏ & pantograph kim cương.
      for (const s of [6.5, 13.8, 19.6]) chassis.block([1.68, 0.28, 2.2], "#7a7f84", [0, 3.74, nz - s]);
      addPantograph(metal, 3.72, nz - 10.2, "diamond");
    } else {
      for (const s of [5.4, 12.4]) chassis.block([1.68, 0.28, 2.2], "#7a7f84", [0, 3.74, nz - s]);
    }

    addBogie(chassis, nz - 3.1, isLead ? detail : "lod");
    addBogie(chassis, -nz + 3.1, isLead ? detail : "lod");
    addUnderframe(chassis, len, true, index < 3, detail);
    if (!isLead) addGangway(chassis, nz + 0.06, 2.15, 2.45);
    if (index < 3) addGangway(chassis, -nz - 0.06, 2.15, 2.45);

    if (!chassis.isEmpty) group.add(chassis.build(mats.chassis));
    if (!metal.isEmpty) group.add(metal.build(mats.chrome));
    if (isLead && !glass.isEmpty) group.add(glass.build(mats.glass));
    if (isLead && !lamp.isEmpty) group.add(lamp.build(mats.lamp));
    group.scale.setScalar(scale);

    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [
              [-1.12 * scale, 1.24 * scale, 0.08 * scale],
              [1.12 * scale, 1.24 * scale, 0.08 * scale],
            ],
            beamOrigin: [0, 1.2 * scale, 0.16 * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1, 2, 3].map(buildCar);
}
