// Scroll-driven 4-shot Dawn-to-Train 3D cinema engine for the LearnOps landing page.
// Zero React state updates inside rAF; direct DOM updates keep 60fps smooth under strict CSP.
import {
  AgXToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  FogExp2,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { createFramePace } from "@/features/shell/frame-pace";
import {
  createCloudSea,
  createMistRush,
  createMorningBirds,
  createMountainRanges,
  createSunriseRig,
} from "./film-atmosphere";
import {
  createCinemaTrain,
  createDawnStation,
  createDustMotes,
  createKnowledgeCards,
  createRailwayCorridor,
  createSkyBackdrop,
  disposeSceneTree,
} from "./film-stage";
import { createFilmTextures, disposeFilmTextures } from "./film-textures";
import { applyStudioEnvironment, isSoftwareRenderer } from "@/features/journey/stage-env";

const STILL_STOPS = [0, 0.36, 0.67, 1] as const;

/** Shot visibility windows [inFrom, inTo, outFrom, outTo] along scroll p in [0, 1]. */
const SHOT_WINDOWS = [
  [-1, -0.5, 0.14, 0.22],
  [0.24, 0.31, 0.46, 0.53],
  [0.54, 0.61, 0.76, 0.82],
  [0.84, 0.9, 2, 3],
] as const;

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(t: number) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function seg(p: number, a: number, b: number) {
  return smoothstep((p - a) / (b - a));
}

export function startLandingFilm(canvas: HTMLCanvasElement, storyEl: HTMLElement): () => void {
  const root = document.documentElement;
  const abort = new AbortController();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    failIfMajorPerformanceCaveat: true,
    powerPreference: "low-power",
  });
  const soft = isSoftwareRenderer(renderer);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = !soft;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";

  const pixelRatio = soft ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  const pace = createFramePace();

  const scene = new Scene();
  const fogColor = new Color("#50343e");
  const fog = new FogExp2(fogColor.getHex(), 0.0088);
  scene.fog = fog;
  scene.background = fogColor;

  const camera = new PerspectiveCamera(40, 16 / 9, 0.2, 420);
  const disposeEnv = applyStudioEnvironment(renderer, scene, 0.85);

  // Build modular procedural PBR textures & real-time 3D film actors.
  const textures = createFilmTextures(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const sky = createSkyBackdrop();
  const sunrise = createSunriseRig();
  const mountains = createMountainRanges();
  const clouds = createCloudSea();
  const mistRush = createMistRush();
  const birds = createMorningBirds();
  const knowledgeCards = createKnowledgeCards(textures);
  const corridor = createRailwayCorridor(textures);
  const train = createCinemaTrain(textures);
  const station = createDawnStation(textures);
  const dust = createDustMotes();

  // Cinematic 3-point sunrise lighting rig with soft directional key shadow map.
  const ambient = new AmbientLight("#a98896", 0.85);
  const keyLight = new DirectionalLight("#ffd296", 2.25);
  keyLight.position.set(12, 18, -18);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.04;
  Object.assign(keyLight.shadow.camera, {
    left: -26,
    right: 26,
    top: 26,
    bottom: -26,
    near: 2,
    far: 120,
  });
  const rimLight = new DirectionalLight("#8ca4e8", 1.15);
  rimLight.position.set(-14, 9, 14);
  const dawnLight = new DirectionalLight("#ffaa55", 1.95);
  dawnLight.position.set(0, 8, -80);

  scene.add(
    sky.mesh,
    sunrise.group,
    mountains.group,
    clouds.group,
    mistRush.group,
    birds.group,
    knowledgeCards.group,
    ambient,
    keyLight,
    rimLight,
    dawnLight,
    corridor.group,
    train.group,
    station.group,
    dust.points,
  );

  // Vivid pre-dawn indigo-rose -> crisp sunlit morning -> rich golden sunrise station palette.
  const colZenithPreDawn = new Color("#141e44");
  const colZenithMorning = new Color("#1d3a68");
  const colZenithStation = new Color("#162647");
  const colMidPreDawn = new Color("#704266");
  const colMidMorning = new Color("#8a5862");
  const colMidStation = new Color("#784c3a");
  const colHorizonPreDawn = new Color("#f08a58");
  const colHorizonMorning = new Color("#f2ac58");
  const colHorizonStation = new Color("#de943e");
  const colRimStation = new Color("#f5c266");
  const colFogPreDawn = new Color("#4c334c");
  const colFogMorning = new Color("#65474a");
  const colFogStation = new Color("#563d28");

  const camPos = new Vector3();
  const camTarget = new Vector3();
  const p0 = new Vector3();
  const p1 = new Vector3();
  const p2 = new Vector3();
  const p3 = new Vector3();
  const t0 = new Vector3();
  const t1 = new Vector3();
  const t2 = new Vector3();
  const t3 = new Vector3();

  let width = 1280;
  let height = 800;
  let scrollProgress = 0;
  let targetScroll = 0;
  let clockTime = 0;
  let lastNow = 0;
  let rafId = 0;
  let restTimer = 0;
  /** When the running loop asked for its next frame. 0 marks a one-off frame, which says nothing about speed. */
  let askedAt = 0;
  let sharpnessChanged = false;
  let activeShot = -1;
  let still = reduced.matches || root.dataset.motion === "off";
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  const shotEls = Array.from(storyEl.querySelectorAll<HTMLElement>("[data-film-shot]"));
  const timecodeEl = storyEl.querySelector<HTMLElement>("[data-film-timecode]");
  const barFillEl = storyEl.querySelector<HTMLElement>("[data-film-progress]");
  const tickEls = Array.from(storyEl.querySelectorAll<HTMLButtonElement>("[data-film-tick]"));
  const cueEl = storyEl.querySelector<HTMLElement>("[data-film-cue]");
  const cutFlashEl = storyEl.querySelector<HTMLElement>("[data-film-cut]");

  function readScrollTarget() {
    const travel = Math.max(1, storyEl.offsetHeight - window.innerHeight);
    return clamp01(-storyEl.getBoundingClientRect().top / travel);
  }

  function resize() {
    width = root.clientWidth || window.innerWidth;
    height = window.innerHeight || 800;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    schedule();
  }

  function applyDomState(p: number) {
    shotEls.forEach((el, idx) => {
      const [inF, inT, outF, outT] = SHOT_WINDOWS[idx]!;
      const vis = seg(p, inF, inT) * (1 - seg(p, outF, outT));
      const yShift = still ? 0 : (1 - vis) * (idx === 0 ? -18 : 16);
      el.style.opacity = vis.toFixed(3);
      el.style.transform = `translate3d(0, ${yShift.toFixed(1)}px, 0)`;
      el.style.visibility = vis < 0.015 ? "hidden" : "visible";
    });

    if (cueEl) {
      const cueVis = 1 - seg(p, 0.03, 0.12);
      cueEl.style.opacity = cueVis.toFixed(3);
      cueEl.style.visibility = cueVis < 0.02 ? "hidden" : "visible";
    }

    if (barFillEl) {
      barFillEl.style.transform = `scaleX(${Math.max(0.02, p).toFixed(4)})`;
    }

    if (cutFlashEl) {
      let flash = 0;
      if (!still) {
        for (const cut of [0.22, 0.52, 0.82]) {
          const dist = Math.abs(p - cut);
          if (dist < 0.045) flash = Math.max(flash, 1 - dist / 0.045);
        }
      }
      cutFlashEl.style.opacity = (flash * flash * 0.34).toFixed(3);
    }

    const nextShot = p < 0.22 ? 0 : p < 0.52 ? 1 : p < 0.82 ? 2 : 3;
    if (nextShot !== activeShot) {
      activeShot = nextShot;
      if (timecodeEl) timecodeEl.textContent = `0${nextShot + 1} / 04`;
      tickEls.forEach((btn, i) => {
        if (i === nextShot) btn.setAttribute("aria-current", "step");
        else btn.removeAttribute("aria-current");
      });
    }
  }

  /** `dt` moves the scene and is capped so nothing leaps. `elapsed` is the real gap, so slow machines still reach the scroll position at once. */
  function renderFrame(dt: number, elapsed: number) {
    targetScroll = readScrollTarget();
    if (still) {
      scrollProgress = STILL_STOPS.reduce((best, s) =>
        Math.abs(s - targetScroll) < Math.abs(best - targetScroll) ? s : best,
      );
      pointer.x = 0;
      pointer.y = 0;
    } else {
      const k = 1 - Math.pow(soft ? 0.55 : 0.84, elapsed * 60);
      scrollProgress += (targetScroll - scrollProgress) * k;
      if (Math.abs(targetScroll - scrollProgress) < 0.0005) scrollProgress = targetScroll;
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      clockTime += dt;
    }

    const p = scrollProgress;
    const isPortrait = camera.aspect < 0.85;

    // Key phases across the continuous dawn-to-train film arc.
    const toTrackReveal = seg(p, 0.18, 0.44);
    const toTrainHero = seg(p, 0.45, 0.65);
    const toStationCrane = seg(p, 0.76, 0.96);
    const partClouds = seg(p, 0.18, 0.52);
    const railAlpha = lerp(0.28, 1.0, seg(p, 0.12, 0.34));
    const morningFactor = seg(p, 0.25, 0.65);
    const stationFactor = seg(p, 0.72, 0.98);
    const trainActive = p > 0.22;
    const speedFactor = seg(p, 0.28, 0.45) * (1 - seg(p, 0.72, 0.92));

    // Continuous 3D train emergence: glows in distance at Shot 2, breaks out of clouds at Shot 3, parks at Shot 4.
    const trainZ =
      p < 0.42
        ? lerp(-98, -56, smoothstep(clamp01((p - 0.22) / 0.2)))
        : p < 0.72
          ? lerp(-56, -6.5, smoothstep(clamp01((p - 0.42) / 0.3)))
          : lerp(-6.5, 5.8, smoothstep(clamp01((p - 0.72) / 0.28)));
    const rock = still ? 0 : Math.sin(clockTime * 9.5) * 0.012 * (1 - stationFactor);
    train.group.position.set(0, rock, trainZ);
    train.group.rotation.z = still ? 0 : Math.sin(clockTime * 4.2) * 0.006 * (1 - stationFactor);
    train.setVisibleAlpha(trainActive);
    train.headlightBeam.uniforms.uOpacity.value =
      lerp(0.32, 0.56, toTrainHero) * lerp(1, 0.35, stationFactor) * seg(p, 0.24, 0.48);
    train.headLight.intensity = lerp(22, 46, toTrainHero) * lerp(1, 0.4, stationFactor) * seg(p, 0.24, 0.48);
    const flareAmp = lerp(0.35, 0.92, toTrainHero) * lerp(1, 0.28, stationFactor) * seg(p, 0.24, 0.48);
    train.flareSprite.material.opacity = flareAmp;
    const flareScale = lerp(4.6, 8.6, toTrainHero);
    train.flareSprite.scale.set(flareScale, flareScale * 0.2, 1);
    train.updateVfx(dt, trainActive, speedFactor, still);

    // Update living 3D atmosphere, domain knowledge cards & dynamic viaduct actors.
    sunrise.update(clockTime, still, p, lerp(1.0, 0.62, stationFactor * 0.5));
    mountains.update(morningFactor, stationFactor);
    clouds.update(clockTime, still, partClouds, morningFactor);
    mistRush.update(dt, still, seg(p, 0.28, 0.56) * (1 - seg(p, 0.68, 0.82)));
    birds.update(clockTime, still, lerp(0.95, 0.35, toTrainHero) + stationFactor * 0.65);
    knowledgeCards.update(clockTime, still, seg(p, 0.14, 0.36), seg(p, 0.46, 0.62));
    corridor.setVisibility(railAlpha, stationFactor);
    corridor.updatePulses(clockTime, still);
    corridor.updateSignals(trainZ, clockTime, still);
    station.setGlow(seg(p, 0.72, 0.92));
    dust.update(dt, still, stationFactor);

    // Sky & fog shift seamlessly from rose-gold dawn -> crisp morning -> warm amber station.
    sky.uniforms.uZenith.value
      .copy(colZenithPreDawn)
      .lerp(colZenithMorning, morningFactor)
      .lerp(colZenithStation, stationFactor);
    sky.uniforms.uMid.value
      .copy(colMidPreDawn)
      .lerp(colMidMorning, morningFactor)
      .lerp(colMidStation, stationFactor);
    sky.uniforms.uHorizon.value
      .copy(colHorizonPreDawn)
      .lerp(colHorizonMorning, morningFactor)
      .lerp(colHorizonStation, stationFactor);
    sky.uniforms.uSunColor.value.set("#ffd285");
    sky.uniforms.uSunStrength.value = lerp(0.92, 0.72, stationFactor * 0.45);
    sky.uniforms.uSunDir.value.set(lerp(-0.02, 0.03, p), lerp(0.06, 0.14, p), -1.0).normalize();

    fogColor.copy(colFogPreDawn).lerp(colFogMorning, morningFactor).lerp(colFogStation, stationFactor);
    fog.color.copy(fogColor);
    sky.uniforms.uFogMatch.value.copy(fogColor);
    fog.density = lerp(0.0092, 0.0115, stationFactor);
    scene.background = fogColor;

    // Scene lighting arc.
    ambient.intensity = lerp(0.88, 1.0, morningFactor);
    keyLight.intensity = lerp(2.15, 2.35, morningFactor);
    dawnLight.intensity = lerp(2.1, 2.6, stationFactor);
    rimLight.color.set("#8da8f0").lerp(colRimStation, stationFactor * 0.6);
    rimLight.intensity = lerp(1.15, 1.65, stationFactor);

    // 4-shot continuous 3D camera choreography (tailored cleanly for portrait mobile).
    if (isPortrait) {
      p0.set(-0.6, 8.2, 22.0);
      p1.set(-3.4, 3.3, 14.5);
      p2.set(3.4, 1.65, 8.2);
      p3.set(10.8, 14.5, 38.0);
      t0.set(0, 3.8, -58);
      t1.set(0, 0.85, -36);
      t2.set(-0.15, 1.25, Math.min(trainZ + 0.8, 0.8));
      t3.set(-1.6, 2.2, -16);
    } else {
      p0.set(-1.6, 7.6, 20.5);
      p1.set(-4.8, 2.75, 12.2);
      p2.set(5.1, 1.4, 5.4);
      p3.set(15.6, 12.2, 33.5);
      t0.set(0, 3.6, -58);
      t1.set(0, 0.85, -38);
      t2.set(-0.2, 1.35, Math.min(trainZ + 1.1, 1.2));
      t3.set(-1.6, 8.6, -14.5);
    }

    camPos.copy(p0).lerp(p1, toTrackReveal).lerp(p2, toTrainHero).lerp(p3, toStationCrane);
    camTarget.copy(t0).lerp(t1, toTrackReveal).lerp(t2, toTrainHero).lerp(t3, toStationCrane);

    // Living camera float + subtle mouse parallax sway + train pass-by rail micro-rumble (paused when still).
    const passPunch = seg(p, 0.55, 0.64) * (1 - seg(p, 0.64, 0.74));
    if (!still) {
      const sway = isPortrait ? 0 : 0.45;
      const rumble = passPunch * 0.024;
      camPos.x += pointer.x * sway + Math.sin(clockTime * 0.34) * 0.14 + Math.sin(clockTime * 37) * rumble;
      camPos.y += pointer.y * sway * 0.4 + Math.sin(clockTime * 0.52) * 0.09 + Math.cos(clockTime * 43) * rumble;
    }

    camera.position.copy(camPos);
    sky.mesh.position.copy(camPos);
    camera.lookAt(camTarget);
    if (!still) {
      const diveBank = seg(p, 0.2, 0.38) * (1 - seg(p, 0.44, 0.62));
      camera.rotation.z += diveBank * -0.026;
    }
    const fov =
      (isPortrait ? 45 : 40) +
      toTrackReveal * 4 +
      toTrainHero * (isPortrait ? 5 : 6) +
      passPunch * 3.8 -
      toStationCrane * 5;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    applyDomState(p);
    renderer.render(scene, camera);
    canvas.dataset.drawn = "true";
    canvas.dataset.shot = String(activeShot + 1);
  }

  /** Đã cuộn qua hết đoạn phim: không ai nhìn thấy nên thôi vẽ. Cuộn ngược lên thì onScroll gọi vẽ lại. */
  function isPassed() {
    return storyEl.getBoundingClientRect().bottom <= 0;
  }

  function tick(now: number) {
    rafId = 0;
    const elapsed = lastNow ? (now - lastNow) / 1000 : 1 / 60;
    const dt = Math.min(0.05, elapsed);
    lastNow = now;
    // Resizing clears the canvas, so do it right before drawing to avoid a blank frame.
    if (sharpnessChanged) {
      sharpnessChanged = false;
      renderer.setPixelRatio(pixelRatio * pace.sharpness);
    }
    renderFrame(dt, elapsed);
    if (still || document.hidden || isPassed()) return;
    if (askedAt && pace.measure(performance.now() - askedAt)) sharpnessChanged = true;
    if (pace.rest) restTimer = window.setTimeout(askNextFrame, pace.rest);
    else askNextFrame();
  }

  function askNextFrame() {
    restTimer = 0;
    askedAt = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function schedule() {
    if (rafId || restTimer || document.hidden || isPassed()) return;
    askedAt = 0;
    rafId = requestAnimationFrame(tick);
  }

  function cancelFrame() {
    cancelAnimationFrame(rafId);
    clearTimeout(restTimer);
    rafId = 0;
    restTimer = 0;
  }

  function onScroll() {
    schedule();
  }

  function onPointerMove(e: PointerEvent) {
    if (still || e.pointerType !== "mouse") return;
    pointer.tx = (e.clientX / Math.max(1, width)) * 2 - 1;
    pointer.ty = -((e.clientY / Math.max(1, height)) * 2 - 1);
    schedule();
  }

  function onVisibility() {
    if (document.hidden) {
      cancelFrame();
      lastNow = 0;
    } else if (!document.hidden) {
      schedule();
    }
  }

  const mo = new MutationObserver(() => {
    still = reduced.matches || root.dataset.motion === "off";
    schedule();
  });
  mo.observe(root, { attributes: true, attributeFilter: ["data-motion"] });

  const onReduced = () => {
    still = reduced.matches || root.dataset.motion === "off";
    schedule();
  };

  window.addEventListener("resize", resize, { signal: abort.signal, passive: true });
  window.addEventListener("scroll", onScroll, { signal: abort.signal, passive: true });
  window.addEventListener("pointermove", onPointerMove, { signal: abort.signal, passive: true });
  document.addEventListener("visibilitychange", onVisibility, { signal: abort.signal });
  reduced.addEventListener("change", onReduced, { signal: abort.signal });

  resize();

  return () => {
    abort.abort();
    mo.disconnect();
    cancelFrame();
    disposeEnv();
    disposeFilmTextures(textures);
    disposeSceneTree(scene);
    renderer.dispose();
    // Trình duyệt giới hạn số cảnh WebGL cùng lúc, nên trả ngay chứ không đợi dọn bộ nhớ.
    renderer.forceContextLoss();
  };
}
