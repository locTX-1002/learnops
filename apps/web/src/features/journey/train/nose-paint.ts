import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from "three";
import type { Section, TrainColors } from "./types";

const SIZE = 1024;
const CREAM = "#f4efe3";
const MASK = "#15131c";

/**
 * Sơn mặt trước LO 101 trên một tấm nhìn thẳng: kính ôm liền một mảng đen, dải kem và vạch vàng
 * cùng độ cao với hông để chạy vòng qua góc mũi, hốc đèn và khe nắp nằm chìm trong lớp sơn.
 */
export function paintNose(section: Section, colors: TrainColors): MeshStandardMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const pen = canvas.getContext("2d")!;
  const px = (x: number) => (0.5 + x / (section.width * 2)) * SIZE;
  const py = (y: number) => (1 - (y - section.bottom) / (section.top - section.bottom)) * SIZE;
  /** Đường khép kín đối xứng hai bên từ các điểm nửa phải, bo góc theo bán kính. */
  const mirrored = (points: readonly (readonly [number, number])[], radius: number) => {
    const all = [...points, ...points.map(([x, y]) => [-x, y] as const).reverse()];
    pen.beginPath();
    all.forEach(([x, y], i) => {
      const [nx, ny] = all[(i + 1) % all.length]!;
      if (i === 0) {
        const [lx, ly] = all[all.length - 1]!;
        pen.moveTo((px(lx) + px(x)) / 2, (py(ly) + py(y)) / 2);
      }
      pen.arcTo(px(x), py(y), (px(x) + px(nx)) / 2, (py(y) + py(ny)) / 2, radius);
    });
    pen.closePath();
  };
  const band = (y0: number, y1: number, color: string) => {
    pen.fillStyle = color;
    pen.fillRect(0, py(y1), SIZE, py(y0) - py(y1));
  };

  pen.fillStyle = colors.body;
  pen.fillRect(0, 0, SIZE, SIZE);
  // Trán sáng hơn má: mảng sáng gọn như tô phim hoạt hình, không loang mờ.
  band(3.3, section.top, shade(colors.body, 1.16));
  band(section.bottom, 1.68, CREAM);
  band(1.72, 1.76, colors.line);

  // Kính lái: viền kim loại mảnh, mảng đen ôm sang hai má, trong là hai tấm kính.
  const mask = [[0, 3.26], [1.14, 3.2], [1.62, 2.98], [1.64, 2.12], [1.3, 1.98], [0, 1.94]] as const;
  mirrored(mask, 70);
  pen.fillStyle = MASK;
  pen.fill();
  pen.lineWidth = 7;
  pen.strokeStyle = shade(colors.body, 0.55);
  pen.stroke();
  for (const side of [-1, 1]) {
    const pane = [[0.05, 3.14], [1.06, 3.08], [1.34, 2.9], [1.34, 2.24], [1.14, 2.12], [0.05, 2.08]] as const;
    pen.save();
    pen.beginPath();
    pane.forEach(([x, y], i) => (i ? pen.lineTo(px(side * x), py(y)) : pen.moveTo(px(side * x), py(y))));
    pen.closePath();
    pen.lineJoin = "round";
    pen.clip();
    const sky = pen.createLinearGradient(0, py(3.14), 0, py(2.08));
    sky.addColorStop(0, "#86a9d6");
    sky.addColorStop(0.45, "#3f5d8c");
    sky.addColorStop(1, "#1d2743");
    pen.fillStyle = sky;
    pen.fillRect(0, 0, SIZE, SIZE);
    // Bàn lái tối ở đáy kính, hai vệt phản chiếu chéo cùng hướng.
    pen.fillStyle = "#141828";
    pen.beginPath();
    pen.ellipse(px(side * 0.68), py(2.05), px(0.62) - px(0), py(0) - py(0.2), 0, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = "rgba(236,245,255,0.5)";
    for (const [at, wide] of [[0.34, 0.17], [0.6, 0.06]] as const) {
      const x = side * 0.7 + at - 0.5;
      pen.beginPath();
      pen.moveTo(px(x + 0.34), py(3.2));
      pen.lineTo(px(x + 0.34 + wide), py(3.2));
      pen.lineTo(px(x - 0.1 + wide), py(2.0));
      pen.lineTo(px(x - 0.1), py(2.0));
      pen.fill();
    }
    pen.restore();
  }

  // Hốc đèn vát theo góc mũi, nối liền dải kem.
  for (const side of [-1, 1]) {
    pen.beginPath();
    pen.moveTo(px(side * 0.56), py(1.7));
    pen.lineTo(px(side * 1.5), py(1.7));
    pen.lineTo(px(side * 1.5), py(1.44));
    pen.quadraticCurveTo(px(side * 1.42), py(1.36), px(side * 1.3), py(1.36));
    pen.lineTo(px(side * 0.68), py(1.36));
    pen.closePath();
    pen.fillStyle = MASK;
    pen.fill();
  }
  // Khe nắp đầu đấm và khe ghép trán: nét mảnh để mặt trước không thành một mảng bẹt.
  pen.lineWidth = 4;
  pen.strokeStyle = "rgba(38,20,30,0.45)";
  mirrored([[0, 1.3], [0.52, 1.3], [0.44, 0.96], [0, 0.96]], 26);
  pen.stroke();
  pen.beginPath();
  pen.moveTo(0, py(3.3));
  pen.lineTo(SIZE, py(3.3));
  pen.stroke();

  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return new MeshStandardMaterial({ map, roughness: 0.36, metalness: 0.1, envMapIntensity: 0.8 });
}

function shade(color: string, by: number): string {
  const part = (at: number) => Math.min(255, Math.round(parseInt(color.slice(at, at + 2), 16) * by));
  return `rgb(${part(1)},${part(3)},${part(5)})`;
}
