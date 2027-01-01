import { Group, Mesh } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, clamp01, createPerimeterSampler, heightOnSection, noseRows, widthOnSection } from "../hull";
import { buildConformalPatch } from "../hull-patch";
import { paintLiveryMaterial } from "../livery";
import { addBogie, addGangway, addPantograph, addUnderframe, createTrainMaterials } from "../parts";
import type { Section, TrainCar, TrainColors, TrainDetail, WindowDef } from "../types";

const LEAD_LEN = 24.8;
const COACH_LEN = 17.8;

/** Tàu cao tốc mũi dài mềm, chóp tròn đầy như giọt nước, thân liền mạch không gờ nổi. */
function bulletSection(s: number): Section {
  if (s >= 8.6) return { width: 1.68, top: 3.6, middle: 1.72, bottom: 0.56, acrossExp: 0.58, riseExp: 0.8 };
  const t = clamp01(s / 8.6);
  const u = Math.sin(t * Math.PI * 0.5);
  const top = 1.34 + 2.26 * u ** 0.62;
  const bottom = 0.56 + 0.74 * (1 - u) ** 2.2;
  return {
    width: Math.max(0.03, 1.68 * u ** 0.52),
    top,
    middle: bottom + (top - bottom) * 0.45,
    bottom,
    acrossExp: 1.0 - 0.42 * t,
    riseExp: 1.0 - 0.2 * t,
  };
}

const sampler = createPerimeterSampler(bulletSection(12), 0.58, 0.8);
const noseSlice = noseRows(8.6, 32, 1.9);

function smallWindows(startS: number, count: number, gap: number, seedBase: number): WindowDef[] {
  return Array.from({ length: count }, (_, i) => ({
    s: startS + i * gap,
    y: 2.28,
    halfS: 0.44,
    halfY: 0.28,
    radius: 0.14,
    tone: "warm",
    seed: seedBase + i * 19,
  }));
}

/** Tính tọa độ điểm trên bề mặt mũi để đặt gốc chùm đèn pha chính xác. */
function hullPoint(s: number, v: number): [number, number, number] {
  const sec = bulletSection(s);
  const spoke = sampler.spokeAt(sampler.angleAt(v), sec);
  return [widthOnSection(sec, spoke), heightOnSection(sec, spoke), -s];
}

export function buildHighspeedStreamliner(colors: TrainColors, scale: number, texSize: number, detail: TrainDetail): TrainCar[] {
  const mats = createTrainMaterials();
  const makeMat = (len: number, isLead: boolean) =>
    paintLiveryMaterial(
      {
        kind: 4,
        roadNumber: "LO 502",
        colors,
        from: 0,
        to: len,
        length: len,
        roofY: 3.3,
        skirtY: 0.92,
        stripe: { y0: 1.48, y1: 1.72, color: colors.line },
        // Chỉ tàu này được phép trơn bóng!
        bodyRoughness: 0.2,
        bodyMetalness: 0.24,
        weathering: 0.2,
        bogieS: [5.4, len - 3.0],
        windows: isLead ? smallWindows(11.6, 7, 1.56, 13) : smallWindows(2.8, 8, 1.62, 67),
        doors: isLead
          ? [{ s: 9.8, bottomY: 0.92, topY: 2.74, halfS: 0.42, style: "single", hasWindow: true }]
          : [
              { s: 1.25, bottomY: 0.92, topY: 2.74, halfS: 0.42, style: "single", hasWindow: true },
              { s: COACH_LEN - 1.25, bottomY: 0.92, topY: 2.74, halfS: 0.42, style: "single", hasWindow: true },
            ],
        numberPos: { s: isLead ? 10.6 : 16.0, y: 1.24, size: 0.28, color: "#26343b" },
        isLead,
        sectionAt: isLead ? bulletSection : () => bulletSection(12),
        angleAt: sampler.angleAt,
        spokeAt: sampler.spokeAt,
        extraFlank: isLead
          ? (cCtx, _sCtx, bCtx, _toPx, scaleX, _scaleY, isRight) => {
              // Vẽ viền gioăng cao su mảnh phẳng cho kính lái & đường khe nắp mũi trên texture (chỉ 1 lần trên dải v=0.5).
              if (!isRight) return;
              const h = cCtx.canvas.height;
              const w = cCtx.canvas.width;
              const cx0 = 4.25 * scaleX;
              const cx1 = 6.85 * scaleX;
              const cy = 0.5 * h;
              cCtx.fillStyle = "#1a232b";
              cCtx.beginPath();
              cCtx.ellipse((cx0 + cx1) * 0.5, cy, (cx1 - cx0) * 0.46, h * 0.108, 0, 0, Math.PI * 2);
              cCtx.fill();
              // Khe mảnh nắp mũi che móc nối (mờ tinh tế, không kéo đen gắt).
              cCtx.strokeStyle = "rgba(38,52,59,0.22)";
              cCtx.lineWidth = Math.max(1, w / 680);
              cCtx.beginPath();
              cCtx.ellipse(0.55 * scaleX, cy, 0.42 * scaleX, h * 0.055, 0, 0, Math.PI * 2);
              cCtx.stroke();
              bCtx.strokeStyle = "rgb(98,98,98)";
              bCtx.lineWidth = 1.2;
              bCtx.beginPath();
              bCtx.ellipse(0.55 * scaleX, cy, 0.42 * scaleX, h * 0.055, 0, 0, Math.PI * 2);
              bCtx.stroke();
            }
          : undefined,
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
      sectionAt: isLead ? bulletSection : () => bulletSection(12),
      sampler,
      rows: isLead ? [...noseSlice, 14, len] : [0, len],
      from: 0,
      to: len,
      around: isLead ? (detail === "full" ? 44 : 26) : 22,
      capFront: true,
      capRear: true,
      bevelFront: isLead ? 0 : 0.32,
      bevelRear: index < 3 ? 0.32 : 0.12,
    });
    const shell = new Mesh(shellGeo, isLead ? leadMat : coachMat);
    shell.position.z = len / 2;
    shell.castShadow = shell.receiveShadow = true;
    group.add(shell);

    const nz = len / 2;
    if (isLead) {
      // Kính lái cong ôm khít đúng mặt cong mũi tàu (không khối nào nổi lên khỏi vỏ!).
      const canopy = buildConformalPatch({
        sectionAt: bulletSection,
        sampler,
        s0: 4.4,
        s1: 6.7,
        vCenter: 0.5,
        vHalfAt: (u) => 0.11 * Math.sin(u * Math.PI) ** 0.7,
        sSegs: 12,
        vSegs: 16,
        offset: 0.011,
      });
      glass.add(canopy, "#244054", [0, 0, nz]);

      // Hai đèn pha dải mảnh ôm sát bề mặt cong hai bên má mũi (không hộp thò ra).
      for (const vc of [0.34, 0.66]) {
        const bezel = buildConformalPatch({
          sectionAt: bulletSection,
          sampler,
          s0: 2.15,
          s1: 3.25,
          vCenter: vc,
          vHalfAt: (u) => 0.022 * Math.sin(u * Math.PI) ** 0.55,
          sSegs: 8,
          vSegs: 6,
          offset: 0.008,
        });
        metal.add(bezel, "#aeb8c2", [0, 0, nz]);
        const lens = buildConformalPatch({
          sectionAt: bulletSection,
          sampler,
          s0: 2.25,
          s1: 3.15,
          vCenter: vc,
          vHalfAt: (u) => 0.014 * Math.sin(u * Math.PI) ** 0.55,
          sSegs: 8,
          vSegs: 6,
          offset: 0.014,
        });
        lamp.add(lens, "#fff8e8", [0, 0, nz]);
      }

      // Ốp cách âm trên nóc + pantograph khí động học.
      addPantograph(metal, 3.55, nz - 16.5, "aero");
    } else {
      for (const side of [-0.92, 0.92]) chassis.block([0.12, 0.2, COACH_LEN - 0.8], "#26343b", [side, 0.6, 0]);
    }

    if (isLead) addBogie(chassis, nz - 5.4, detail);
    else addBogie(chassis, nz - 3.0, "lod");
    addBogie(chassis, -nz + 3.0, isLead ? detail : "lod");
    addUnderframe(chassis, len, false, index < 3, detail);
    if (!isLead) addGangway(chassis, nz + 0.06, 2.38, 2.55);
    if (index < 3) addGangway(chassis, -nz - 0.06, 2.38, 2.55);

    if (!chassis.isEmpty) group.add(chassis.build(mats.chassis));
    if (!metal.isEmpty) group.add(metal.build(mats.chrome));
    if (isLead && !glass.isEmpty) group.add(glass.build(mats.glass));
    if (isLead && !lamp.isEmpty) group.add(lamp.build(mats.lamp));
    group.scale.setScalar(scale);

    const lampR = hullPoint(2.65, 0.34);
    const lampL = hullPoint(2.65, 0.66);
    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [
              [lampR[0] * scale, lampR[1] * scale, lampR[2] * scale],
              [lampL[0] * scale, lampL[1] * scale, lampL[2] * scale],
            ],
            beamOrigin: [0, 1.32 * scale, -1.6 * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1, 2, 3].map(buildCar);
}
