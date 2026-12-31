// Shared studio-grade Three.js IBL (RoomEnvironment via PMREMGenerator) and procedural AO/grain helpers.
// Zero external HDR/image downloads; 100% offline & strict CSP safe.
import { CanvasTexture, PMREMGenerator, RepeatWrapping, type Scene, type WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Detects CPU/software WebGL rasterizers (e.g., SwiftShader, llvmpipe) so headless CI and low-end
 * devices gracefully step down heavy PMREM cubemaps & shadow map passes while real GPUs keep full quality.
 */
export function isSoftwareRenderer(renderer: WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const info = String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render|Apple Software/i.test(info);
  } catch {
    return false;
  }
}

/**
 * Bakes a clean studio reflection cubemap once via Three.js built-in RoomEnvironment
 * so metallic steel, brass, and glass catch realistic specular highlights instead of flat ambient light.
 * Disposes temporary PMREM/RoomEnvironment immediately and returns a cleanup callback.
 */
export function applyStudioEnvironment(
  renderer: WebGLRenderer,
  scene: Scene,
  intensity = 0.72,
): () => void {
  if (isSoftwareRenderer(renderer)) return () => {};
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = pmrem.fromScene(room, 0.04);
  scene.environment = target.texture;
  scene.environmentIntensity = intensity;
  room.dispose();
  pmrem.dispose();
  return () => {
    if (scene.environment === target.texture) scene.environment = null;
    target.dispose();
  };
}

/** Soft elliptical ambient-occlusion contact shadow so locomotives & plinths feel physically grounded. */
export function createContactShadowTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0.0, "rgba(10, 12, 14, 0.62)");
  grad.addColorStop(0.55, "rgba(10, 12, 14, 0.28)");
  grad.addColorStop(1.0, "rgba(10, 12, 14, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Fresh procedural micro-grain bump texture per call so stage disposal never invalidates another scene. */
export function microGrainBump(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  let seed = 7919;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    const v = 108 + Math.floor(next() * 42);
    const o = i * 4;
    img.data[o] = v;
    img.data[o + 1] = v;
    img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}
