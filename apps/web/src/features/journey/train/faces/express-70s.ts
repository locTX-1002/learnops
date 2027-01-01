import { Group, Mesh } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, clamp01, createPerimeterSampler, smoothstep } from "../hull";
import { paintLiveryMaterial } from "../livery";
import { addBogie, addGangway, addGrabIron, addHorn, addPantograph, addRoundLamp, addUnderframe, addWiper, createTrainMaterials } from "../parts";
import type { Section, Spoke, TrainCar, TrainColors, TrainDetail, WindowDef } from "../types";

const LEAD_LEN = 24;
const COACH_LEN = 17.8;
const RAKE = 0.315; // ~17.5° mặt trước nghiêng về sau
const TILT_X = -Math.atan(RAKE);

function bodySec(): Section {
  return { width: 1.66, top: 3.66, middle: 1.92, bottom: 0.74, acrossExp: 0.36, riseExp: 0.66 };
}

/** Đầu tàu liền MỘT khối: thân loe nhẹ mượt ra mũi, bề rộng mũi ngang thân, không bậc gãy. */
function leadSection(s: number): Section {
  if (s >= 1.8) return bodySec();
  const t = smoothstep(clamp01(s / 1.8));
  return { width: 1.56 + 0.1 * t, top: 3.6 + 0.06 * t, middle: 1.92, bottom: 0.82 - 0.08 * t, acrossExp: 0.36, riseExp: 0.66 };
}

/** Mặt trước nghiêng về sau ~17.5°, cằm hơi cụp, trán bo tròn chờm nhẹ lên kính. */
function frontZProfile(y: number, spoke: Spoke): number {
  let z: number;
  if (y < 1.2) z = -(1.2 - y) * 0.24;
  else if (y <= 3.12) z = -(y - 1.2) * RAKE;
  else {
    const u = clamp01((y - 3.12) / 0.54);
    z = -(y - 1.2) * RAKE + Math.sin(u * Math.PI) * 0.18 * (1 - u * 0.35);
  }
  return z - 0.035 * spoke.across * spoke.across;
}

const leadZOffset = (s: number, y: number, _angle: number, spoke: Spoke): number =>
  s >= 3.6 ? 0 : frontZProfile(y, spoke) * (1 - smoothstep(clamp01(s / 3.6)));

const bodySampler = createPerimeterSampler(bodySec(), 0.36, 0.66);

function coachWindows(count: number, startS: number, gap: number, offset: number): WindowDef[] {
  return Array.from({ length: count }, (_, i) => ({
    s: startS + i * gap, y: 2.38, halfS: 0.62, halfY: 0.42, radius: 0.1, tone: "warm", seed: i * 17 + offset,
  }));
}

export function buildExpress70s(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const makeMat = (len: number, isLead: boolean) =>
    paintLiveryMaterial(
      {
        kind: 0,
        roadNumber: "LO 101",
        colors,
        from: 0,
        to: len,
        length: len,
        roofY: 3.16,
        skirtY: 1.06,
        stripe: { y0: 1.4, y1: 1.68, color: "#f1ece0", thinY: 1.74 },
        bodyRoughness: 0.42,
        bodyMetalness: 0.18,
        weathering: 0.64,
        bogieS: isLead ? [4.2, 19.8] : [3.1, len - 3.1],
        windows: isLead
          ? [{ s: 2.85, y: 2.52, halfS: 0.48, halfY: 0.3, radius: 0.07, tone: "cab", seed: 101 }, ...coachWindows(8, 8.6, 1.62, 3)]
          : coachWindows(8, 3.0, 1.64, 41),
        doors: isLead
          ? [{ s: 6.3, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }, { s: 22.3, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }]
          : [{ s: 1.35, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }, { s: len - 1.35, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }],
        numberPos: { s: isLead ? 4.65 : 2.3, y: 1.98, size: isLead ? 0.34 : 0.24, color: "#f4ebd6" },
        isLead,
        sectionAt: isLead ? leadSection : bodySec,
        angleAt: bodySampler.angleAt,
        spokeAt: bodySampler.spokeAt,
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
    const lamp = new MeshBuilder();
    const glass = new MeshBuilder();
    const nz = len / 2;

    if (isLead) {
      const leadGeo = buildLoftedShell({
        sectionAt: leadSection, sampler: bodySampler,
        rows: [0, 0.08, 0.2, 0.4, 0.7, 1.15, 1.8, 2.8, 4.2, len - 0.32, len],
        from: 0, to: len, around: detail === "full" ? 48 : 24,
        capFront: true, capRear: true, bevelRear: 0.32, zOffsetAt: leadZOffset,
      });
      const leadMesh = new Mesh(leadGeo, leadMat);
      leadMesh.position.z = nz;
      leadMesh.castShadow = leadMesh.receiveShadow = true;
      group.add(leadMesh);

      const fz = (y: number, across = 0) => nz + frontZProfile(y, { across, rise: 0 });
      const tilt = [TILT_X, 0, 0] as const;

      // Dải kem mặt trước bắt đầu ngay từ hốc đèn, ôm sát góc mũi để nối liền dọc thân.
      const fasciaZ = fz(1.54, 0.2);
      chassis.bevel([2.62, 0.28, 0.26], "#f1ece0", [0, 1.54, fasciaZ - 0.05], tilt, 0.03, 1);
      chassis.box([2.64, 0.05, 0.26], colors.line, [0, 1.71, fz(1.71, 0.2) - 0.05], tilt);
      metal.box([0.22, 0.22, 0.045], "#e2a93b", [0, 1.54, fasciaZ + 0.095], [TILT_X, 0, Math.PI / 4]);
      chassis.box([0.11, 0.11, 0.055], colors.body, [0, 1.54, fasciaZ + 0.1], [TILT_X, 0, Math.PI / 4]);

      // Hai cụm đèn đôi tròn trong hốc chung có viền kim loại mỏng (lắp trọn, không bị cắt).
      for (const side of [-1, 1]) {
        const px = side * 0.9;
        const pz = fz(1.54, 0.56);
        chassis.bevel([0.72, 0.3, 0.22], "#161a1e", [px, 1.54, pz - 0.04], tilt, 0.025, 1);
        metal.box([0.76, 0.022, 0.04], "#d8dee2", [px, 1.69, pz + 0.08], tilt);
        metal.box([0.76, 0.022, 0.04], "#d8dee2", [px, 1.39, pz + 0.08], tilt);
        metal.box([0.022, 0.32, 0.04], "#d8dee2", [px - 0.37, 1.54, pz + 0.08], tilt);
        metal.box([0.022, 0.32, 0.04], "#d8dee2", [px + 0.37, 1.54, pz + 0.08], tilt);
        addRoundLamp(metal, lamp, [side * 0.72, 1.54, pz + 0.115], 0.102, "#dce1e4", false, 24);
        addRoundLamp(metal, lamp, [side * 1.07, 1.54, pz + 0.105], 0.092, "#dce1e4", false, 24);
      }

      // Lưới tản nhiệt dưới mũi hẹp hơn, viền chrome mảnh và 5 nan ngang.
      const gz = fz(1.06, 0);
      chassis.bevel([0.88, 0.34, 0.26], "#14171a", [0, 1.06, gz - 0.08], undefined, 0.03, 1);
      metal.box([0.92, 0.03, 0.05], "#cfd5da", [0, 1.22, gz + 0.045]);
      metal.box([0.92, 0.03, 0.05], "#cfd5da", [0, 0.9, gz + 0.045]);
      metal.box([0.03, 0.35, 0.05], "#cfd5da", [-0.45, 1.06, gz + 0.045]);
      metal.box([0.03, 0.35, 0.05], "#cfd5da", [0.45, 1.06, gz + 0.045]);
      for (let k = 0; k < 5; k++) metal.box([0.8, 0.022, 0.04], "#a9b1b8", [0, 0.955 + k * 0.052, gz + 0.045]);

      // Kính lái hai tấm lõm thực sự bên trong khung 4 cạnh (KHÔNG bị vỏ đỏ hay khung che!).
      const wz = fz(2.62, 0.2);
      const wg = new Group();
      wg.position.set(0, 2.62, wz + 0.08);
      wg.rotation.x = TILT_X;
      const mb = new MeshBuilder();
      const gb = new MeshBuilder();
      const mm = new MeshBuilder();
      mb.bevel([2.52, 0.1, 0.2], "#161a1d", [0, 0.38, 0.02], undefined, 0.025, 1);
      mb.bevel([2.52, 0.1, 0.2], "#161a1d", [0, -0.38, 0.02], undefined, 0.025, 1);
      mb.bevel([0.12, 0.84, 0.2], "#161a1d", [-1.2, 0, 0.02], undefined, 0.025, 1);
      mb.bevel([0.12, 0.84, 0.2], "#161a1d", [1.2, 0, 0.02], undefined, 0.025, 1);
      mb.box([0.16, 0.78, 0.22], colors.body, [0, 0, 0.03]);
      mm.box([0.045, 0.74, 0.04], "#d6dce0", [0, 0, 0.145]);
      for (const side of [-1, 1]) {
        gb.box([1.06, 0.68, 0.05], "#243d50", [side * 0.61, 0, 0.025]);
        addWiper(mm, [side * 0.61, -0.29, 0.085], 0.52, side * 0.22);
      }
      wg.add(mb.build(mats.chassis), mm.build(mats.chrome), gb.build(mats.glass));
      group.add(wg);

      // Tay vịn cửa trước & bậc lên tàu.
      for (const side of [-1, 1]) {
        addGrabIron(metal, side * 1.66, 1.04, 2.74, nz - 5.75);
        addGrabIron(metal, side * 1.66, 1.04, 2.74, nz - 6.85);
        chassis.box([0.2, 0.06, 0.48], "#40454a", [side * 1.56, 0.72, nz - 6.3]);
        chassis.box([0.2, 0.06, 0.48], "#40454a", [side * 1.56, 0.5, nz - 6.3]);
      }

      // Đèn hiệu nhỏ chìm gọn vào mép trán bo tròn.
      addRoundLamp(metal, lamp, [0, 3.24, fz(3.24, 0) + 0.015], 0.08, "#dce1e4", false, 24);

      // Cản trước và móc nối nhỏ lại, nằm khuất gọn dưới gầm mũi.
      chassis.bevel([1.92, 0.18, 0.24], "#222629", [0, 0.54, nz - 0.34], undefined, 0.035, 1);
      chassis.bevel([0.22, 0.15, 0.24], "#2d3135", [0, 0.62, nz - 0.2], undefined, 0.03, 1);
      if (detail === "full") {
        for (const side of [-0.3, 0.3]) {
          chassis.tube(0.026, 0.026, 0.24, "#16181a", [side, 0.52, nz - 0.24], [0.22, 0, 0], 10);
          chassis.box([0.05, 0.06, 0.06], "#a83428", [side, 0.42, nz - 0.2]);
        }
      }

      addHorn(metal, 0, 3.68, nz - 4.3, 2);
      for (const s of [8.2, 16.5]) {
        chassis.block([1.8, 0.26, 2.6], "#6c7075", [0, 3.7, nz - s]);
        for (let k = -2; k <= 2; k++) chassis.box([1.25, 0.04, 0.08], "#2b2f33", [0, 3.84, nz - s + k * 0.34]);
      }
      addPantograph(metal, 3.65, nz - 12.6, "classic");
      addBogie(chassis, nz - 4.2, detail);
      addBogie(chassis, -nz + 4.2, detail);
      addUnderframe(chassis, len, false, true, detail);
      addGangway(chassis, -nz - 0.06, 2.15, 2.45);
    } else {
      const shellGeo = buildLoftedShell({
        sectionAt: bodySec, sampler: bodySampler, rows: [0, len], from: 0, to: len,
        around: detail === "full" ? 18 : 14, capFront: true, capRear: true,
        bevelFront: 0.32, bevelRear: index < 3 ? 0.32 : 0.12,
      });
      const shell = new Mesh(shellGeo, coachMat);
      shell.position.z = nz;
      shell.castShadow = shell.receiveShadow = true;
      group.add(shell);
      for (const s of [4.8, 13.0]) {
        chassis.block([1.76, 0.26, 2.4], "#6c7075", [0, 3.7, nz - s]);
        if (detail === "full") for (let k = -2; k <= 2; k++) chassis.box([1.2, 0.04, 0.08], "#2b2f33", [0, 3.84, nz - s + k * 0.34]);
      }
      addBogie(chassis, nz - 3.1, "lod");
      addBogie(chassis, -nz + 3.1, "lod");
      addUnderframe(chassis, len, true, index < 3, detail);
      addGangway(chassis, nz + 0.06, 2.15, 2.45);
      if (index < 3) addGangway(chassis, -nz - 0.06, 2.15, 2.45);
    }

    if (!chassis.isEmpty) group.add(chassis.build(mats.chassis));
    if (!metal.isEmpty) group.add(metal.build(mats.chrome));
    if (isLead && !glass.isEmpty) group.add(glass.build(mats.glass));
    if (isLead && !lamp.isEmpty) group.add(lamp.build(mats.lamp));
    group.scale.setScalar(scale);

    const lampZ = frontZProfile(1.54, { across: 0.56, rise: 0 }) + 0.12;
    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [
              [-0.72 * scale, 1.54 * scale, lampZ * scale],
              [0.72 * scale, 1.54 * scale, lampZ * scale],
              [-1.07 * scale, 1.54 * scale, lampZ * scale],
              [1.07 * scale, 1.54 * scale, lampZ * scale],
            ],
            beamOrigin: [0, 1.48 * scale, (lampZ + 0.08) * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1, 2, 3].map(buildCar);
}
