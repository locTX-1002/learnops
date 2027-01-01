import { CylinderGeometry, Mesh, MeshStandardMaterial, TorusGeometry } from "three";
import { MeshBuilder } from "../journey-mesh";
import type { TrainColors, TrainDetail, Triple } from "./types";

export { makeDestinationTexture, makeHazardTexture, makeNumberPlateTexture } from "./canvas-textures";

/**
 * Tạo vật liệu cơ khí, kính lõm và đèn pha cho một đầu tàu.
 * Tách vật liệu theo nhóm chất để cả đoàn tàu ít draw call mà vẫn tách biệt kim loại/kính/bóng đèn.
 */
export function createTrainMaterials() {
  const chassis = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.42 });
  const chrome = new MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.88 });
  const glass = new MeshStandardMaterial({
    color: "#2a4457",
    emissive: "#10212e",
    emissiveIntensity: 0.42,
    roughness: 0.07,
    metalness: 0.48,
    envMapIntensity: 1.75,
  });
  const lamp = new MeshStandardMaterial({
    color: "#fff9e8",
    emissive: "#ffda82",
    emissiveIntensity: 3.4,
    roughness: 0.12,
    metalness: 0.08,
  });
  return { chassis, chrome, glass, lamp };
}

/** Cụm bánh xe hai trục kiểu 1:87: khung hông đúc, lò xo xoắn, hộp trục, bánh thép có vành sáng. */
export function addBogie(b: MeshBuilder, z: number, detail: TrainDetail): void {
  const wheelR = 0.46;
  const wheelY = 0.4; // Đáy bánh ở y = -0.06, đặt vừa ray.
  const wheelSegs = detail === "full" ? 24 : 14;
  b.box([2.24, 0.28, 3.05], "#1f2427", [0, 0.62, z]);
  for (const side of [-1, 1]) {
    if (detail === "full") b.block([0.2, 0.36, 3.1], "#2a3034", [side * 1.06, 0.54, z]);
    else b.box([0.2, 0.36, 3.1], "#2a3034", [side * 1.06, 0.54, z]);
    for (const dz of [-0.95, 0.95]) {
      // Bánh thép (đĩa tối + vành tiện sáng).
      b.tube(wheelR, wheelR, 0.16, "#4d565c", [side * 0.86, wheelY, z + dz], [0, 0, Math.PI / 2], wheelSegs);
      b.tube(wheelR * 0.92, wheelR * 0.92, 0.17, "#8f989e", [side * 0.86, wheelY, z + dz], [0, 0, Math.PI / 2], wheelSegs);
      if (detail === "full") {
        // Hộp ổ trục & nắp mỡ.
        b.box([0.24, 0.24, 0.28], "#202528", [side * 1.15, wheelY, z + dz]);
        b.tube(0.08, 0.08, 0.12, "#3f474c", [side * 1.24, wheelY, z + dz], [0, 0, Math.PI / 2], 12);
      }
    }
    if (detail === "full") {
      // Lò xo giảm xóc trung tâm.
      for (const dz of [-0.22, 0.22]) b.tube(0.11, 0.11, 0.34, "#3b4246", [side * 1.08, 0.62, z + dz], undefined, 10);
    }
  }
}

/** Bánh đo phụ hạ thấp ở giữa gầm (dành riêng cho tàu đo kiểm AI Engineer). */
export function addSensorBogie(b: MeshBuilder, z: number): void {
  b.block([1.85, 0.22, 1.8], "#1c2734", [0, 0.58, z]);
  for (const side of [-1, 1]) {
    b.tube(0.28, 0.28, 0.12, "#5a9fb6", [side * 0.86, 0.22, z], [0, 0, Math.PI / 2], 24);
    b.box([0.14, 0.34, 0.24], "#2f3d4b", [side * 0.86, 0.42, z]);
  }
  b.box([2.05, 0.12, 0.22], "#223444", [0, 0.34, z + 0.55]);
  b.box([1.72, 0.06, 0.08], "#5ee0f5", [0, 0.28, z + 0.63]);
}

/** Thiết bị gầm (tủ ắc-quy, bình gió nén), xà đệm, móc nối và ống gió mềm. */
export function addUnderframe(
  b: MeshBuilder,
  length: number,
  frontCoupler: boolean,
  rearCoupler: boolean,
  detail: TrainDetail,
): void {
  b.box([2.15, 0.44, length * 0.34], "#2c3337", [0, 0.66, 0]);
  if (detail === "full") {
    b.tube(0.18, 0.18, 1.6, "#3a4146", [0.82, 0.62, -length * 0.08], [Math.PI / 2, 0, 0]);
    b.tube(0.18, 0.18, 1.2, "#3a4146", [-0.82, 0.62, length * 0.08], [Math.PI / 2, 0, 0]);
  }
  const addEndCoupler = (endZ: number, dir: 1 | -1) => {
    b.bevel([0.34, 0.24, 0.44], "#1e2124", [0, 0.86, endZ + dir * 0.2], undefined, 0.035, 1);
    b.bevel([0.44, 0.3, 0.24], "#2d3033", [0, 0.86, endZ + dir * 0.42], undefined, 0.04, 1);
    if (detail === "full") {
      for (const side of [-0.42, 0.42]) {
        // Ống gió mềm nối liền từ xà đệm xuống cong vào đầu van, không rời khỏi thân.
        b.tube(0.036, 0.036, 0.44, "#16181a", [side, 0.68, endZ + dir * 0.16], [dir * 0.28, 0, 0]);
        b.box([0.07, 0.08, 0.09], "#a83428", [side, 0.48, endZ + dir * 0.24]);
      }
    }
  };
  if (frontCoupler) addEndCoupler(length / 2, 1);
  if (rearCoupler) addEndCoupler(-length / 2, -1);
}

/** Khớp nối xếp nếp nối giữa hai toa: đủ hẹp và vươn ra sau/trước để qua khúc cong không hở, không xuyên nhau. */
export function addGangway(b: MeshBuilder, z: number, width = 2.15, height = 2.45): void {
  const folds = 3;
  for (let i = 0; i < folds; i++) {
    const shade = i % 2 === 0 ? "#1b1e20" : "#25292c";
    b.block([width - (i % 2) * 0.08, height - (i % 2) * 0.08, 0.24], shade, [0, 2.02, z - i * 0.2]);
  }
}

/** Đèn pha tròn thật: vành kim loại, chóa phản quang lõm và thấu kính phát sáng nhô ra ngoài mặt hộp. */
export function addRoundLamp(
  metal: MeshBuilder,
  lamp: MeshBuilder,
  pos: Triple,
  radius: number,
  bezelColor = "#cfd5d8",
  withHood = true,
  segments = 24,
  /** Xoay đèn sang bên theo mặt cong của mũi (radian). */
  yaw = 0,
): void {
  const [x, y, z] = pos;
  const ahead = (by: number): Triple => [x + Math.sin(yaw) * by, y, z + Math.cos(yaw) * by];
  const facing: Triple = [Math.PI / 2, 0, -yaw];
  const ring = new TorusGeometry(radius, radius * 0.16, 6, segments);
  metal.add(ring, bezelColor, [x, y, z], [0, yaw, 0]);
  metal.add(new CylinderGeometry(radius * 0.9, radius * 0.55, radius * 0.2, segments), "#6e777f", ahead(-radius * 0.1), facing);
  if (withHood) metal.add(new TorusGeometry(radius * 1.06, radius * 0.1, 5, Math.max(16, Math.round(segments * 0.67)), Math.PI), "#24282b", [x, y + radius * 0.04, z + radius * 0.12]);
  lamp.add(new CylinderGeometry(radius * 0.78, radius * 0.78, radius * 0.1, segments), "#fff8e0", ahead(0.03), facing);
}

/** Cần gạt nước lắp nổi trước kính lái. */
export function addWiper(b: MeshBuilder, pos: Triple, length: number, tilt = 0.28): void {
  const [x, y, z] = pos;
  b.box([0.04, length, 0.03], "#141719", [x, y + length * 0.45, z], [0, 0, tilt]);
  b.box([0.035, length * 0.72, 0.025], "#1e2226", [x + Math.sin(tilt) * 0.1, y + length * 0.52, z + 0.015], [0, 0, tilt * 0.85]);
}

/** Tay vịn thép dọc cửa lên tàu hoặc hai bên mũi. */
export function addGrabIron(b: MeshBuilder, x: number, y0: number, y1: number, z: number, color = "#cfd4d8"): void {
  const h = y1 - y0;
  b.tube(0.026, 0.026, h, color, [x, (y0 + y1) / 2, z]);
  b.box([0.03, 0.03, 0.14], color, [x, y0, z - 0.06]);
  b.box([0.03, 0.03, 0.14], color, [x, y1, z - 0.06]);
}

/** Còi kèn nhiều ống đồng/thép trên nóc đầu máy. */
export function addHorn(b: MeshBuilder, x: number, y: number, z: number, chimes: 2 | 3, color = "#c9a04c"): void {
  const offsets = chimes === 3 ? [-0.14, 0, 0.14] : [-0.09, 0.09];
  b.box([chimes === 3 ? 0.36 : 0.26, 0.1, 0.14], "#2a2e30", [x, y, z - 0.12]);
  offsets.forEach((dx, i) => {
    const len = 0.42 + (i % 2) * 0.16;
    b.tube(0.065, 0.028, len, color, [x + dx, y + 0.08, z + len * 0.36], [Math.PI / 2, 0, 0], 24);
  });
}

/** Cần lấy điện trên nóc (hai tay kinh điển, kim cương, hoặc kiểu tàu cao tốc vây gió). */
export function addPantograph(b: MeshBuilder, y: number, z: number, style: "classic" | "diamond" | "aero"): void {
  b.box([1.3, 0.1, 1.7], "#24282c", [0, y + 0.05, z]);
  if (style === "aero") {
    for (const side of [-0.88, 0.88]) b.block([0.14, 0.42, 2.5], "#cfd3d6", [side, y + 0.24, z]);
    b.tube(0.04, 0.04, 1.15, "#a8adb2", [0, y + 0.42, z + 0.2], [1.22, 0, 0]);
    b.box([1.4, 0.05, 0.24], "#22262a", [0, y + 0.64, z - 0.1]);
    return;
  }
  for (const x of [-0.46, 0.46]) {
    for (const dz of [-0.6, 0.6]) b.tube(0.065, 0.065, 0.22, "#7c2e20", [x, y + 0.16, z + dz]);
    if (style === "diamond") {
      b.tube(0.036, 0.036, 1.25, "#a6acb0", [x * 0.86, y + 0.56, z - 0.36], [-0.95, 0, 0]);
      b.tube(0.036, 0.036, 1.25, "#a6acb0", [x * 0.86, y + 0.56, z + 0.36], [0.95, 0, 0]);
      b.tube(0.03, 0.03, 1.15, "#a6acb0", [x * 0.72, y + 1.18, z - 0.32], [0.95, 0, 0]);
      b.tube(0.03, 0.03, 1.15, "#a6acb0", [x * 0.72, y + 1.18, z + 0.32], [-0.95, 0, 0]);
    } else {
      b.tube(0.042, 0.042, 1.6, "#a6acb0", [x * 0.82, y + 0.62, z - 0.12], [1.14, 0, 0]);
      b.tube(0.034, 0.034, 1.38, "#a6acb0", [x * 0.72, y + 1.26, z + 0.22], [-1.06, 0, 0]);
    }
  }
  b.box([1.78, 0.05, 0.18], "#202427", [0, y + 1.56, z - 0.15]);
  b.box([1.78, 0.05, 0.18], "#202427", [0, y + 1.56, z + 0.15]);
}

/** Toa sàn chở hàng `CARGO_CAR` (đỉnh sàn y = 1.45 khớp tọa độ xếp thùng trong `journey-cargo.ts`). */
export function buildFlatbedCar(colors: TrainColors, length: number, detail: TrainDetail): Mesh {
  const b = new MeshBuilder();
  b.box([3.26, 0.34, length], "#393e42", [0, 1.06, 0]);
  b.box([3.16, 0.22, length - 0.2], "#6c5239", [0, 1.34, 0]); // Ván sàn gỗ đỉnh ở y = 1.45.
  for (const side of [-1, 1]) {
    b.box([0.12, 0.42, length], colors.body, [side * 1.63, 1.12, 0]);
    if (detail === "full") {
      for (let z = -length / 2 + 1.4; z <= length / 2 - 1.4; z += 2.2) {
        b.box([0.14, 0.34, 0.2], "#25292c", [side * 1.66, 1.12, z]);
      }
    }
  }
  for (const end of [-1, 1]) {
    b.box([3.28, 1.1, 0.32], colors.body, [0, 1.84, end * (length / 2 - 0.18)]);
    b.box([3.32, 0.1, 0.38], colors.line, [0, 2.38, end * (length / 2 - 0.18)]);
  }
  for (const end of [-1, 1]) addBogie(b, end * (length / 2 - 3.1), detail);
  addUnderframe(b, length, true, true, detail);
  return b.build(new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25 }));
}
