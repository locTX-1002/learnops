import { Group, Mesh, MeshStandardMaterial } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, clamp01, createPerimeterSampler, smoothstep } from "../hull";
import { paintLiveryMaterial } from "../livery";
import { addBogie, addGangway, addGrabIron, addPantograph, addRoundLamp, addSensorBogie, addUnderframe, addWiper, createTrainMaterials } from "../parts";
import type { Section, TrainCar, TrainColors, TrainDetail } from "../types";

const LEAD_LEN = 23.5;
const COACH_LEN = 17.8;

/** Mặt phẳng hơi vát kiểu tàu đo kiểm kỹ thuật. */
function inspectSection(s: number): Section {
  const base: Section = { width: 1.62, top: 3.58, middle: 1.9, bottom: 0.72, acrossExp: 0.34, riseExp: 0.56 };
  if (s >= 2.2) return base;
  const t = clamp01(s / 2.2);
  return {
    width: 1.48 + 0.14 * smoothstep(t),
    top: 3.04 + 0.54 * t,
    middle: 1.84 + 0.06 * t,
    bottom: 0.8 - 0.08 * t,
    acrossExp: 0.28 + 0.06 * t,
    riseExp: 0.5,
  };
}

const sampler = createPerimeterSampler(inspectSection(10), 0.34, 0.56);

export function buildInspectionCar(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const cyanMat = new MeshStandardMaterial({
    color: "#9ff2ff",
    emissive: "#2cd6f0",
    emissiveIntensity: 2.6,
    roughness: 0.12,
    metalness: 0.2,
  });

  const makeMat = (len: number, isLead: boolean) =>
    paintLiveryMaterial(
      {
        kind: 2,
        roadNumber: "LO 307",
        colors,
        from: 0,
        to: len,
        length: len,
        roofY: 3.12,
        skirtY: 1.04,
        stripe: { y0: 1.38, y1: 1.56, color: colors.line },
        bodyRoughness: 0.44,
        bodyMetalness: 0.28,
        weathering: 0.38,
        grilles: [{ s0: isLead ? 12.2 : 7.8, s1: isLead ? 15.0 : 10.6, y0: 2.0, y1: 2.75 }],
        bogieS: [4.2, len - 3.6],
        // Cửa sổ thưa hơn tàu khách, ánh sáng xanh phòng đo kiểm.
        windows: isLead
          ? [
              { s: 5.4, y: 2.38, halfS: 0.52, halfY: 0.36, radius: 0.08, tone: "cool", seed: 5 },
              { s: 9.2, y: 2.38, halfS: 0.62, halfY: 0.36, radius: 0.08, tone: "cool", seed: 11 },
              { s: 17.4, y: 2.38, halfS: 0.52, halfY: 0.36, radius: 0.08, tone: "cool", seed: 23 },
            ]
          : [
              { s: 4.8, y: 2.38, halfS: 0.58, halfY: 0.36, radius: 0.08, tone: "cool", seed: 31 },
              { s: 13.0, y: 2.38, halfS: 0.58, halfY: 0.36, radius: 0.08, tone: "cool", seed: 37 },
            ],
        doors: [{ s: isLead ? 21.8 : 1.6, bottomY: 0.92, topY: 2.86, halfS: 0.44, style: "single", hasWindow: true }],
        numberPos: { s: isLead ? 7.2 : 2.9, y: 1.92, size: 0.32, color: "#dff6ff" },
        isLead,
        sectionAt: isLead ? inspectSection : () => inspectSection(10),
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
    const cyan = new MeshBuilder();

    const shellGeo = buildLoftedShell({
      sectionAt: () => inspectSection(10),
      sampler,
      rows: [0, len],
      from: 0,
      to: len,
      around: isLead ? (detail === "full" ? 28 : 18) : 18,
      capFront: true,
      capRear: true,
      bevelFront: isLead ? 0.14 : 0.35,
      bevelRear: index < 3 ? 0.35 : 0.12,
    });
    const shell = new Mesh(shellGeo, isLead ? leadMat : coachMat);
    shell.position.z = isLead ? len / 2 - 0.12 : len / 2;
    shell.castShadow = shell.receiveShadow = true;
    group.add(shell);

    const nz = len / 2;
    if (isLead) {
      // Mặt trước phẳng hơi vát nổi rõ trước thân (KHÔNG bị vỏ nuốt mất!).
      chassis.block([2.92, 2.66, 0.56], colors.body, [0, 2.12, nz - 0.16], [-0.14, 0, 0]);
      chassis.box([2.86, 0.16, 0.2], colors.line, [0, 1.62, nz + 0.14], [-0.14, 0, 0]);

      // Kính lái toàn cảnh hơi vát rõ nét.
      chassis.box([2.58, 0.94, 0.18], "#121a22", [0, 2.42, nz + 0.08], [-0.14, 0, 0]);
      glass.box([2.36, 0.76, 0.1], "#264459", [0, 2.42, nz + 0.15], [-0.14, 0, 0]);
      for (const sx of [-0.62, 0.62]) addWiper(metal, [sx, 2.04, nz + 0.24], 0.58, 0.2);

      // Dãy 5 camera và đèn quét ngang trán (đủ 24 cạnh, đặc trưng tàu đo kiểm AI!).
      chassis.bevel([2.72, 0.4, 0.46], "#182330", [0, 3.16, nz - 0.06], [-0.1, 0, 0], 0.04, 2);
      for (const sx of [-0.96, -0.48, 0, 0.48, 0.96]) {
        metal.tube(0.11, 0.12, 0.2, "#a9b5c0", [sx, 3.16, nz + 0.18], [Math.PI / 2, 0, 0], 24);
        if (sx === 0 || Math.abs(sx) > 0.8) cyan.ball(0.072, "#7ef0ff", [sx, 3.16, nz + 0.26], 24, 12);
        else lamp.ball(0.07, "#fff5db", [sx, 3.16, nz + 0.26], 24, 12);
      }

      // Đèn pha chính tròn đặt thấp hai bên + dải laser quét xanh lam nổi hẳn trước mặt vát!
      for (const side of [-1, 1]) {
        chassis.bevel([0.36, 0.32, 0.18], "#182330", [side * 0.98, 1.24, nz + 0.22], undefined, 0.035, 2);
        addRoundLamp(metal, lamp, [side * 0.98, 1.24, nz + 0.34], 0.125, "#cdd8e2", true, 24);
        cyan.box([0.44, 0.08, 0.09], "#66e6fa", [side * 0.44, 1.24, nz + 0.32]);
        addGrabIron(metal, side * 1.56, 1.0, 2.55, nz - 0.65);
      }
      chassis.bevel([2.84, 0.32, 0.48], "#212b36", [0, 0.56, nz + 0.04], undefined, 0.045, 2);

      // Vòm cảm biến nhỏ gọn hơn ~1/3 và tròn mịn (32 cạnh) + ăng-ten đo xa + đèn rọi kiểm ray.
      chassis.tube(0.58, 0.66, 0.24, "#cfd8e0", [0, 3.66, nz - 5.2], undefined, 32);
      metal.dome(0.55, "#e8edf2", [0, 3.77, nz - 5.2], 32, 16);
      cyan.tube(0.58, 0.58, 0.055, "#56d8ee", [0, 3.76, nz - 5.2], undefined, 32);
      for (const sx of [-0.55, 0.55]) {
        metal.tube(0.03, 0.04, 1.4, "#c0cad2", [sx, 4.25, nz - 8.4], undefined, 12);
        metal.ball(0.07, "#6fd0e4", [sx, 4.96, nz - 8.4], 24, 12);
      }
      chassis.block([1.9, 0.24, 3.8], "#34414e", [0, 3.68, nz - 11.4]);
      addPantograph(metal, 3.6, nz - 16.4, "diamond");
      // Bánh đo phụ hạ thấp ngay giữa gầm.
      addSensorBogie(chassis, 0);
    } else {
      chassis.block([1.8, 0.24, 2.6], "#34414e", [0, 3.68, nz - 5.2]);
      chassis.tube(0.54, 0.58, 0.3, "#dfe6ec", [0, 3.72, nz - 12.0], undefined, 24);
      if (index === 1) addSensorBogie(chassis, 0);
    }

    addBogie(chassis, nz - 4.0, isLead ? detail : "lod");
    addBogie(chassis, -nz + 3.6, isLead ? detail : "lod");
    addUnderframe(chassis, len, true, index < 3, detail);
    if (!isLead) addGangway(chassis, nz + 0.06, 2.1, 2.4);
    if (index < 3) addGangway(chassis, -nz - 0.06, 2.1, 2.4);

    if (!chassis.isEmpty) group.add(chassis.build(mats.chassis));
    if (!metal.isEmpty) group.add(metal.build(mats.chrome));
    if (isLead && !glass.isEmpty) group.add(glass.build(mats.glass));
    if (isLead && !lamp.isEmpty) group.add(lamp.build(mats.lamp));
    if (!cyan.isEmpty) group.add(cyan.build(cyanMat));
    group.scale.setScalar(scale);

    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [[-0.96 * scale, 1.24 * scale, 0.18 * scale], [0.96 * scale, 1.24 * scale, 0.18 * scale]],
            beamOrigin: [0, 1.22 * scale, 0.22 * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1, 2, 3].map(buildCar);
}
