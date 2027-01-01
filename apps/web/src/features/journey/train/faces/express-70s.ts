import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, Quaternion, Vector3 } from "three";
import { MeshBuilder } from "../../journey-mesh";
import { buildLoftedShell, clamp01, createPerimeterSampler, smoothstep } from "../hull";
import { paintLiveryMaterial } from "../livery";
import { buildNose, noseDepth, noseSpread, type NoseShape } from "../nose";
import { paintNose } from "../nose-paint";
import { addBogie, addGangway, addGrabIron, addHorn, addPantograph, addRoundLamp, addUnderframe, createTrainMaterials } from "../parts";
import type { LiverySpec, Section, TrainCar, TrainColors, TrainDetail, WindowDef } from "../types";

const LEAD_LEN = 24;
const COACH_LEN = 17.8;
const RAKE = 0.2; // mặt trước ngả về sau khoảng 11°, phần cong còn lại do mũi bo
/** Mũi cong từ chóp về tới mép thân dài chừng này. */
const NOSE = 0.95;

function bodySec(): Section {
  return { width: 1.66, top: 3.66, middle: 1.92, bottom: 0.74, acrossExp: 0.36, riseExp: 0.66 };
}

/** Bóp nhẹ về phía mũi để đầu tàu thon, không vuông như toa. */
function leadSection(s: number): Section {
  const t = smoothstep(clamp01((s - NOSE) / 2.6));
  return { ...bodySec(), width: 1.58 + 0.08 * t, top: 3.56 + 0.1 * t, bottom: 0.78 - 0.04 * t };
}

/** Ngả về sau từ dải đèn lên trán, cằm cụp nhẹ vào gầm. */
const lean = (y: number): number => (y < 1.5 ? -((1.5 - y) ** 2) * 0.55 : -((y - 1.5) ** 1.35) * RAKE);

/** Mép thân chạy theo đúng độ ngả của mũi rồi duỗi thẳng dần về phía khoang khách. */
const leadZOffset = (s: number, y: number): number => (s >= 5 ? 0 : lean(y) * (1 - smoothstep(clamp01((s - NOSE) / (5 - NOSE)))));

const bodySampler = createPerimeterSampler(bodySec(), 0.36, 0.66);
const NOSE_SHAPE: NoseShape = { section: leadSection(NOSE), sampler: bodySampler, start: NOSE, lean, flat: 0.1, around: 72, rings: 14 };

const LAMP_Y = 1.54;

function rodBetween(from: Vector3, to: Vector3, radius: number): BufferGeometry {
  const along = to.clone().sub(from);
  const rod = new CylinderGeometry(radius, radius, along.length(), 8);
  rod.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()));
  return rod.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

/** Tấm gạt đá cong dưới mũi: mép trên luồn sau cằm tàu nên không hở, mép dưới thụt vào và sát mặt ray. */
function buildSkirt(nz: number): BufferGeometry {
  const steps = 40;
  const rows = [[1.02, 0.05, "#4a4150"], [0.62, 0.02, "#4a4150"], [0.3, 0.16, "#2a2431"]] as const;
  const [positions, colors, indices]: [number[], number[], number[]] = [[], [], []];
  rows.forEach(([y, tuck, color], i) => {
    for (let j = 0; j <= steps; j++) {
      const turn = (j / steps - 0.5) * Math.PI;
      const x = Math.sign(Math.sin(turn)) * Math.abs(Math.sin(turn)) ** 0.62 * (1.5 - tuck);
      const back = Math.cos(turn) < 0.02 ? NOSE + 1.3 : -noseDepth(NOSE_SHAPE, noseSpread(NOSE_SHAPE, x, 1.02), x, 1.02);
      positions.push(x, y, nz - back - tuck);
      colors.push(...[1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255) ** 2.2));
      if (i === rows.length - 1 || j === steps) continue;
      const a = i * (steps + 1) + j;
      indices.push(a, a + steps + 1, a + 1, a + 1, a + steps + 1, a + steps + 2);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Dải kính tối nối các cửa sổ thành một mạch, ở đầu tàu thì bắt liền vào kính lái. */
function windowBand(from: number, to: number): LiverySpec["extraFlank"] {
  return (ctx, surface, _bump, toPx, _scaleX, scaleY) => {
    const [a, b] = [toPx(from, 2.9), toPx(to, 1.9)];
    const [x, y, wide, tall] = [a.x, Math.min(a.y, b.y), b.x - a.x, Math.abs(b.y - a.y)];
    ctx.fillStyle = "#15131c";
    ctx.fillRect(x, y, wide, tall);
    surface.fillStyle = "rgb(0,60,40)";
    surface.fillRect(x, y, wide, tall);
    // Vệt nắng gọn trên vai tàu, kiểu tô phim hoạt hình.
    const shine = toPx(from, 3.1);
    ctx.fillStyle = "rgba(255,150,120,0.5)";
    ctx.fillRect(x, shine.y - scaleY * 0.03, wide, scaleY * 0.06);
  };
}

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
        weathering: 0.22,
        bogieS: isLead ? [4.2, 19.8] : [3.1, len - 3.1],
        windows: isLead
          ? [{ s: 2.85, y: 2.52, halfS: 0.48, halfY: 0.3, radius: 0.07, tone: "cab", seed: 101 }, ...coachWindows(8, 8.6, 1.62, 3)]
          : coachWindows(8, 3.0, 1.64, 41),
        doors: isLead
          ? [{ s: 6.3, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }, { s: 22.3, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }]
          : [{ s: 1.35, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }, { s: len - 1.35, bottomY: 0.92, topY: 2.86, halfS: 0.46, style: "single", hasWindow: true }],
        numberPos: { s: isLead ? 4.5 : 2.4, y: 1.54, size: isLead ? 0.26 : 0.2, color: "#8c1a10" },
        isLead,
        extraFlank: windowBand(0, len),
        sectionAt: isLead ? leadSection : bodySec,
        angleAt: bodySampler.angleAt,
        spokeAt: bodySampler.spokeAt,
      },
      Math.min(2048, texSize * 2),
      texSize,
    );

  const leadMat = makeMat(LEAD_LEN, true);
  const noseMat = paintNose(NOSE_SHAPE.section, colors);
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
        rows: [NOSE, 1.3, 1.8, 2.4, 3.1, 4, 5, len - 0.32, len],
        from: 0, to: len, around: 72,
        capRear: true, bevelRear: 0.32, zOffsetAt: leadZOffset,
      });
      const leadMesh = new Mesh(leadGeo, leadMat);
      leadMesh.position.z = nz;
      leadMesh.castShadow = leadMesh.receiveShadow = true;
      group.add(leadMesh);

      const nose = new Mesh(buildNose(NOSE_SHAPE), noseMat);
      nose.position.z = nz;
      nose.castShadow = nose.receiveShadow = true;
      group.add(nose);
      const fz = (x: number, y: number) => nz + noseDepth(NOSE_SHAPE, noseSpread(NOSE_SHAPE, x, y), x, y);

      // Đèn pha đôi: chóa tròn nằm chìm trong hốc đen, đèn ngoài xoay theo góc mũi.
      for (const side of [-1, 1]) {
        addRoundLamp(metal, lamp, [side * 0.84, LAMP_Y, fz(0.84, LAMP_Y) + 0.006], 0.115, "#e6e9ec", false, 24, side * 0.22);
        addRoundLamp(metal, lamp, [side * 1.16, LAMP_Y, fz(1.16, LAMP_Y) + 0.004], 0.095, "#e6e9ec", false, 24, side * 0.5);
        // Cần gạt nằm sát kính, gốc ở mép dưới.
        const [wx, wy] = [side * 0.3, 2.12];
        const tip = [side * 0.92, 2.5] as const;
        const from = new Vector3(wx, wy, fz(wx, wy) + 0.03);
        const to = new Vector3(tip[0], tip[1], fz(tip[0], tip[1]) + 0.03);
        chassis.add(rodBetween(from, to, 0.016), "#0d0c12", [0, 0, 0]);
      }
      addRoundLamp(metal, lamp, [0, 3.4, fz(0, 3.4) + 0.02], 0.075, "#e6e9ec", false, 20);

      // Váy gầm ôm theo mũi, liền với thân: thay cho thanh chắn treo rời.
      group.add(new Mesh(buildSkirt(nz), mats.chassis));
      chassis.bevel([0.34, 0.2, 0.3], "#2d3135", [0, 0.62, fz(0, 0.86) - 0.02], undefined, 0.03, 1);

      // Tay vịn cửa trước & bậc lên tàu.
      for (const side of [-1, 1]) {
        addGrabIron(metal, side * 1.67, 1.2, 2.1, nz - 5.72);
        addGrabIron(metal, side * 1.67, 1.2, 2.1, nz - 6.88);
        chassis.bevel([0.3, 0.34, 0.86], "#3a3340", [side * 1.44, 0.66, nz - 6.3], undefined, 0.03, 1);
        chassis.box([0.12, 0.05, 0.7], "#8d8fa0", [side * 1.56, 0.66, nz - 6.3]);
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

    const lampZ = noseDepth(NOSE_SHAPE, noseSpread(NOSE_SHAPE, 0.84, LAMP_Y), 0.84, LAMP_Y) + 0.06;
    return {
      group,
      length: len * scale,
      headlights: isLead
        ? {
            lamps: [
              [-0.84 * scale, LAMP_Y * scale, lampZ * scale],
              [0.84 * scale, LAMP_Y * scale, lampZ * scale],
              [-1.16 * scale, LAMP_Y * scale, lampZ * scale],
              [1.16 * scale, LAMP_Y * scale, lampZ * scale],
            ],
            beamOrigin: [0, 1.48 * scale, (lampZ + 0.08) * scale],
          }
        : undefined,
      lampMaterial: isLead ? mats.lamp : undefined,
    };
  };

  return [0, 1, 2, 3].map(buildCar);
}
