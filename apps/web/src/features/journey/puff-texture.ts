import { CanvasTexture } from "three";

/** Một cụm khói mờ dần ra mép. */
export function puffTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const cloud = context.createRadialGradient(32, 32, 2, 32, 32, 32);
  cloud.addColorStop(0, "rgba(255,255,255,0.9)");
  cloud.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = cloud;
  context.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
