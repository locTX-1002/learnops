import { AgXToneMapping, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFSoftShadowMap, Sprite, SpriteMaterial, SRGBColorSpace, Texture, WebGLRenderer, type Camera, type Scene } from "three";
import { applyStudioEnvironment, isSoftwareRenderer } from "./stage-env";

export interface StageScene {
  scene: Scene;
  camera: Camera;
  resize(width: number, height: number): void;
  setNight(night: boolean): void;
  /** Dựng khung hình kế tiếp. Trả true khi còn chuyển động cần vẽ tiếp. */
  frame(now: number, still: boolean): boolean;
}

/** Vòng đời chung của một cảnh 3D trong app. Chỉ vẽ khi có gì đổi, nên trang mở lâu không làm nóng máy. */
export function startStage(canvas: HTMLCanvasElement, world: StageScene, onLost: () => void) {
  const root = document.documentElement;
  const abort = new AbortController();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  const soft = isSoftwareRenderer(renderer);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = !soft;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const disposeEnv = applyStudioEnvironment(renderer, world.scene, 0.72);
  let request = 0;

  const isStill = () => reduced.matches || root.dataset.motion === "off";
  // Cảnh ghi data-night thì luôn là ban đêm, dù trang đang ở nền sáng.
  const isNight = () =>
    canvas.dataset.night !== undefined || root.dataset.theme === "dark" || (root.dataset.theme !== "light" && systemDark.matches);
  const redraw = () => {
    if (!request) request = requestAnimationFrame(draw);
  };
  function draw(now: number) {
    request = 0;
    const moving = world.frame(now, isStill());
    renderer.render(world.scene, world.camera);
    canvas.dataset.drawn = "true";
    if (moving) redraw();
  }
  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(soft ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    world.resize(width, height);
    redraw();
  }
  const appearance = () => {
    const night = isNight();
    if ("environmentIntensity" in world.scene) world.scene.environmentIntensity = night ? 0.36 : 0.72;
    world.setNight(night);
    redraw();
  };

  const watching = new MutationObserver(appearance);
  watching.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  systemDark.addEventListener("change", appearance, { signal: abort.signal });
  reduced.addEventListener("change", redraw, { signal: abort.signal });
  canvas.addEventListener("webglcontextlost", onLost, { signal: abort.signal });
  const resizing = new ResizeObserver(resize);
  resizing.observe(canvas);
  appearance();
  resize();

  return {
    redraw,
    signal: abort.signal,
    stop() {
      cancelAnimationFrame(request);
      abort.abort();
      watching.disconnect();
      resizing.disconnect();
      disposeEnv();
      disposeScene(world.scene);
      renderer.dispose();
      // dispose() không trả ngữ cảnh đồ họa: đi qua vài trang là tốn hàng trăm MB.
      renderer.forceContextLoss();
    },
  };
}

function disposeScene(scene: Scene) {
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  scene.traverse((object) => {
    if (object instanceof Sprite) materials.add(object.material);
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    const list = Array.isArray(object.material) ? object.material : [object.material as Material];
    for (const mat of list) materials.add(mat);
  });
  for (const material of materials) {
    if (material instanceof MeshStandardMaterial) {
      for (const map of [material.map, material.bumpMap, material.roughnessMap, material.metalnessMap, material.emissiveMap, material.alphaMap]) {
        if (map) textures.add(map);
      }
    } else if (material instanceof MeshBasicMaterial || material instanceof SpriteMaterial) {
      if (material.map) textures.add(material.map);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}
