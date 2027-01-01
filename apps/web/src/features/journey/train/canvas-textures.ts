import { CanvasTexture, SRGBColorSpace } from "three";

/** Tạo bảng tuyến/ga đến sáng dịu bằng canvas độ phân giải cao cho tàu ngoại ô. */
export function makeDestinationTexture(label: string): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#171a1c";
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = "#f4dfb0";
  ctx.fillRect(12, 12, 488, 104);
  ctx.strokeStyle = "#5c4a26";
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 92);
  ctx.fillStyle = "#1c1308";
  ctx.font = '800 50px "Barlow Condensed", "JetBrains Mono", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 256, 67);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Tạo biển số hiệu sơn tay cổ điển cho đầu tàu địa phương. */
export function makeNumberPlateTexture(
  label: string,
  bg = "#f4ead2",
  fg = "#3c1624",
  border = "#c89d42",
): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = border;
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = bg;
  ctx.fillRect(8, 8, 240, 80);
  ctx.fillStyle = fg;
  ctx.font = '800 52px "Barlow Condensed", "JetBrains Mono", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 128, 52);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Tạo bảng vạch chéo cảnh báo vàng/đen bằng canvas cho xà đệm đầu máy diesel. */
export function makeHazardTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#e8b024";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = "#191c1e";
  for (let x = -64; x < 320; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 20, 64);
    ctx.lineTo(x + 52, 0);
    ctx.lineTo(x + 32, 0);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
