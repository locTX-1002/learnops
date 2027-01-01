import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, createPerimeterSampler } from "../hull";
import { paintLiveryMaterial } from "../livery";
import {
  addBogie,
  addGangway,
  addGrabIron,
  addPantograph,
  addRoundLamp,
  addUnderframe,
  addWiper,
  createTrainMaterials,
  makeNumberPlateTexture,
} from "../parts";
import type { Section, TrainCar, TrainColors, TrainDetail, WindowDef } from "../types";

const LEAD_LEN = 16.8;
const TRAILER_LEN = 15.8;

/** Tàu điện địa phương nhỏ nhắn, dễ thương: hai toa ngắn, nóc hiên mỏng gọn. */
const localSec = (): Section => ({
  width: 1.54,
  top: 3.48,
  middle: 1.94,
  bottom: 0.78,
  acrossExp: 0.28,
  riseExp: 0.76,
});

const sampler = createPerimeterSampler(localSec(), 0.28, 0.76);

function localWindows(startS: number, count: number, gap: number, seedBase: number): WindowDef[] {
  return Array.from({ length: count }, (_, i) => ({
    s: startS + i * gap,
    y: 2.26,
    halfS: 0.56,
    halfY: 0.44,
    radius: 0.14,
    tone: "warm",
    seed: seedBase + i * 23,
  }));
}

export function buildLocalRailcar(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const plateTex = makeNumberPlateTexture("LO 609", "#f6edd8", "#3e1726", "#c89d42");
  const plateMat = new MeshStandardMaterial({ map: plateTex, roughness: 0.42, metalness: 0.12 });
  const tailMat = new MeshStandardMaterial({
    color: "#ff5c5c",
    emissive: "#d42020",
    emissiveIntensity: 1.8,
    roughness: 0.18,
    metalness: 0.1,
  });

  const makeMat = (len: number, isLead: boolean) =>
    paintLiveryMaterial(
      {
        kind: 5,
        roadNumber: "LO 609",
        colors,
        from: 0,
        to: len,
        length: len,
        roofY: 2.98,
        skirtY: 1.12,
        stripe: { y0: 1.38, y1: 1.56, color: colors.line },
        bodyRoughness: 0.54,
        bodyMetalness: 0.12,
        weathering: 0.58,
        bogieS: [3.2, len - 3.2],
        windows: isLead
          ? [...localWindows(3.8, 3, 1.58, 17), ...localWindows(10.5, 3, 1.58, 43)]
          : [...localWindows(3.6, 3, 1.58, 61), ...localWindows(9.8, 3, 1.58, 83)],
        doors: isLead
          ? [
              { s: 1.85, bottomY: 0.9, topY: 2.74, halfS: 0.5, style: "wood", hasWindow: true },
              { s: 8.6, bottomY: 0.9, topY: 2.74, halfS: 0.5, style: "wood", hasWindow: true },
              { s: 15.1, bottomY: 0.9, topY: 2.74, halfS: 0.5, style: "wood", hasWindow: true },
            ]
          : [
              { s: 1.85, bottomY: 0.9, topY: 2.74, halfS: 0.5, style: "wood", hasWindow: true },
              { s: 13.9, bottomY: 0.9, topY: 2.74, halfS: 0.5, style: "wood", hasWindow: true },
            ],
        numberPos: { s: 8.6, y: 1.24, size: 0.28, color: "#fff5f7" },
        isLead,
        sectionAt: localSec,
        angleAt: sampler.angleAt,
        spokeAt: sampler.spokeAt,
      },
      Math.min(1024, texSize * 2),
      texSize,
    );

  const leadMat = makeMat(LEAD_LEN, true);
  const trailerMat = makeMat(TRAILER_LEN, false);

  const buildCar = (index: number): TrainCar => {
    const isLead = index === 0;
    const len = isLead ? LEAD_LEN : TRAILER_LEN;
    const group = new Group();
    const chassis = new MeshBuilder();
    const metal = new MeshBuilder();
    const glass = new MeshBuilder();
    const lamp = new MeshBuilder();
    const tail = new MeshBuilder();

    const shellGeo = buildLoftedShell({
      sectionAt: localSec,
      sampler,
      rows: isLead ? [0, 0.06, 0.14, 0.24, 0.34, len - 0.3, len] : [0, len],
      from: 0,
      to: len,
      around: isLead ? (detail === "full" ? 32 : 20) : 20,
      capFront: true,
      capRear: true,
      bevelFront: isLead ? 0.34 : 0.3,
      bevelRear: index === 0 ? 0.3 : 0.14,
    });
    const shell = new Mesh(shellGeo, isLead ? leadMat : trailerMat);
    shell.position.z = len / 2;
    shell.castShadow = shell.receiveShadow = true;
    group.add(shell);

    const nz = len / 2;
    if (isLead) {
      // Hiên nóc mỏng hơn, hai đầu gọn bên trong bề rộng thân tàu.
      chassis.bevel([2.54, 0.07, 0.54], colors.roof, [0, 3.01, nz + 0.08], [0.06, 0, 0], 0.02, 2);
      // Mặt phẳng ba ô kính viền gỗ ấm áp + đường viền đồng mảnh phía dưới.
      chassis.bevel([2.62, 0.96, 0.18], "#7c4524", [0, 2.34, nz], undefined, 0.03, 2);
      metal.box([2.66, 0.045, 0.2], "#dfb458", [0, 1.84, nz + 0.02]);
      for (const sx of [-0.82, 0, 0.82]) {
        glass.box([0.68, 0.78, 0.08], "#243e52", [sx, 2.34, nz + 0.08]);
        addWiper(metal, [sx, 1.98, nz + 0.14], 0.5, 0.18);
      }

      // MỘT đèn pha tròn lớn duy nhất trên trán (32 cạnh tròn mịn).
      chassis.tube(0.26, 0.28, 0.36, colors.roof, [0, 3.34, nz - 0.08], [Math.PI / 2, 0, 0], 32);
      addRoundLamp(metal, lamp, [0, 3.34, nz + 0.1], 0.23, "#dfb458", true, 32);

      // Nếp dập mờ ngang & dọc ở mặt dưới ôm gọn quanh sọc xanh két và biển số hiệu.
      for (const ry of [1.68, 1.22, 0.96]) {
        chassis.box([2.34, 0.022, 0.018], "#a24365", [0, ry, nz + 0.012]);
        chassis.box([2.34, 0.011, 0.015], "#d26d90", [0, ry + 0.017, nz + 0.014]);
      }
      for (const vx of [-0.52, 0.52]) chassis.box([0.018, 0.72, 0.016], "#a24365", [vx, 1.32, nz + 0.014]);
      // Sọc xanh két ngang mặt trước nối liền với sọc hông.
      chassis.box([2.56, 0.14, 0.028], colors.line, [0, 1.46, nz + 0.008]);

      // Biển số hiệu cổ điển chính giữa mặt dưới (nhô nhẹ rõ nét từ xa).
      chassis.bevel([0.66, 0.24, 0.05], "#c89d42", [0, 1.45, nz + 0.028], undefined, 0.015, 1);
      const plate = new Mesh(new PlaneGeometry(0.58, 0.18), plateMat);
      plate.position.set(0, 1.45, nz + 0.058);
      group.add(plate);

      // Hai đèn đuôi đỏ ruby đủ 24 cạnh + tay vịn mặt tàu.
      for (const side of [-1, 1]) {
        addRoundLamp(metal, tail, [side * 1.04, 1.18, nz + 0.06], 0.082, "#d8c39b", false, 24);
        addGrabIron(metal, side * 1.38, 1.12, 2.66, nz + 0.14, "#dfb458");
      }

      // Lưới gạt đá cổ điển phía trước bo cạnh gọn gàng.
      chassis.bevel([2.52, 0.14, 0.34], "#2a2d30", [0, 0.78, nz + 0.04], undefined, 0.03, 2);
      chassis.bevel([2.52, 0.07, 0.1], "#303438", [0, 0.34, nz + 0.14], undefined, 0.02, 2);
      for (let k = -4; k <= 4; k++) chassis.box([0.055, 0.42, 0.05], "#3c4044", [k * 0.27, 0.56, nz + 0.14]);

      // Hộp điện trở nóc & pantograph nhỏ kiểu cổ.
      chassis.block([1.28, 0.22, 2.2], "#63676b", [0, 3.56, nz - 4.8]);
      addPantograph(metal, 3.44, nz - 10.6, "classic");
    } else {
      chassis.block([1.28, 0.22, 2.0], "#63676b", [0, 3.56, nz - 7.8]);
    }

    addBogie(chassis, nz - 3.2, isLead ? detail : "lod");
    addBogie(chassis, -nz + 3.2, isLead ? detail : "lod");
    addUnderframe(chassis, len, true, index === 0, detail);
    if (index === 0) addGangway(chassis, -nz - 0.06, 2.0, 2.35);
    else addGangway(chassis, nz + 0.06, 2.0, 2.35);

    if (!chassis.isEmpty) group.add(chassis.build(mats.chassis));
    if (!metal.isEmpty) group.add(metal.build(mats.chrome));
    if (isLead && !glass.isEmpty) group.add(glass.build(mats.glass));
    if (isLead && !lamp.isEmpty) group.add(lamp.build(mats.lamp));
    if (isLead && !tail.isEmpty) group.add(tail.build(tailMat));
    group.scale.setScalar(scale);

    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [[0, 3.34 * scale, 0.1 * scale]],
            beamOrigin: [0, 1.3 * scale, 0.22 * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1].map(buildCar);
}
