// Scroll-driven 4-shot cinema engine for the LearnOps landing page.
// Zero React state updates inside rAF; direct DOM updates keep 60fps smooth under strict CSP.
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  FogExp2,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  createCinemaTrain,
  createDawnStation,
  createDustMotes,
  createKnotStrands,
  createRailwayCorridor,
  createSkyBackdrop,
  createVolumetricCone,
  disposeSceneTree,
} from "./film-stage";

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
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";

  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);

  const scene = new Scene();
  const fogColor = new Color("#0d0f11");
  const fog = new FogExp2(fogColor.getHex(), 0.022);
  scene.fog = fog;
  scene.background = fogColor;

  const camera = new PerspectiveCamera(38, 16 / 9, 0.2, 420);

  // Build modular 3D film actors.
  const sky = createSkyBackdrop();
  const strands = createKnotStrands();
  const corridor = createRailwayCorridor();
  const train = createCinemaTrain();
  const station = createDawnStation();
  const dust = createDustMotes();

  // Shot 1 dramatic overhead studio spotlight volumetric cone aimed at the knot.
  const studioBeam = createVolumetricCone(5.6, 15.5, "#ffe494", 1.95);
  studioBeam.mesh.position.set(3.1, 9.8, 1.2);
  studioBeam.mesh.rotation.z = -0.26;
  studioBeam.mesh.rotation.x = 0.08;
  studioBeam.uniforms.uOpacity.value = 0.24;

  // Cinematic 3-point lighting rig.
  const ambient = new AmbientLight("#2b3242", 0.55);
  const keyLight = new DirectionalLight("#ffe2a0", 2.0);
  keyLight.position.set(8, 12, 9);
  const rimLight = new DirectionalLight("#4c7fff", 1.25);
  rimLight.position.set(-10, 5, -14);
  const dawnLight = new DirectionalLight("#f5b800", 0);
  dawnLight.position.set(0, 6.5, -50);

  scene.add(
    sky.mesh,
    ambient,
    keyLight,
    rimLight,
    dawnLight,
    strands.group,
    studioBeam.mesh,
    corridor.group,
    train.group,
    station.group,
    dust.points,
  );

  // Reusable color & vector scratch objects (zero GC inside rAF loop).
  const colZenithDark = new Color("#07090c");
  const colZenithSlate = new Color("#101722");
  const colZenithDawn = new Color("#171822");
  const colMidDark = new Color("#0d0f11");
  const colMidSlate = new Color("#1a202b");
  const colMidDawn = new Color("#2c2215");
  const colHorizonDark = new Color("#18191c");
  const colHorizonSlate = new Color("#33291e");
  const colHorizonDawn = new Color("#9b6a22");
  const colFogDark = new Color("#0d0f11");
  const colFogSlate = new Color("#191e27");
  const colFogDawn = new Color("#4c3518");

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
  let activeShot = -1;
  let still = reduced.matches || root.dataset.motion === "off";
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  const shotEls = Array.from(storyEl.querySelectorAll<HTMLElement>("[data-film-shot]"));
  const timecodeEl = storyEl.querySelector<HTMLElement>("[data-film-timecode]");
  const barFillEl = storyEl.querySelector<HTMLElement>("[data-film-progress]");
  const tickEls = Array.from(storyEl.querySelectorAll<HTMLButtonElement>("[data-film-tick]"));
  const cueEl = storyEl.querySelector<HTMLElement>("[data-film-cue]");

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

  function renderFrame(dt: number) {
    targetScroll = readScrollTarget();
    if (still) {
      scrollProgress = STILL_STOPS.reduce((best, s) =>
        Math.abs(s - targetScroll) < Math.abs(best - targetScroll) ? s : best,
      );
      pointer.x = 0;
      pointer.y = 0;
    } else {
      const k = 1 - Math.pow(0.84, dt * 60);
      scrollProgress += (targetScroll - scrollProgress) * k;
      if (Math.abs(targetScroll - scrollProgress) < 0.0005) scrollProgress = targetScroll;
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      clockTime += dt;
    }

    const p = scrollProgress;
    const isPortrait = camera.aspect < 0.85;

    // Key phases across the 4-shot film timeline.
    const toPullback = seg(p, 0.18, 0.46);
    const toLowHero = seg(p, 0.47, 0.63);
    const toDawnCrane = seg(p, 0.78, 0.96);
    const morph = seg(p, 0.16, 0.47);
    const railAlpha = seg(p, 0.24, 0.44);
    const dawnFactor = seg(p, 0.74, 0.98);
    const trainActive = p > 0.42;

    // Continuous train motion (no teleports): rushes close to low-angle lens at Shot 3, glides into Dawn Station.
    const trainZ =
      p < 0.72
        ? lerp(-46, -7.2, smoothstep(clamp01((p - 0.44) / 0.28)))
        : lerp(-7.2, 6.2, smoothstep(clamp01((p - 0.72) / 0.28)));
    train.group.position.set(0, 0, trainZ);
    train.setVisibleAlpha(trainActive);
    train.headlightBeam.uniforms.uOpacity.value = lerp(0.42, 0.14, dawnFactor) * seg(p, 0.45, 0.56);
    train.headLight.intensity = lerp(38, 16, dawnFactor) * seg(p, 0.45, 0.56);
    train.updateSteam(dt, trainActive, still);

    // Update knot -> endless rail morph.
    strands.update(morph, clockTime, still, lerp(1.0, 0.65, dawnFactor));
    corridor.setVisibility(railAlpha, dawnFactor);
    station.setGlow(seg(p, 0.68, 0.88));
    studioBeam.uniforms.uOpacity.value = 0.25 * (1 - seg(p, 0.16, 0.34));
    dust.update(dt, still, dawnFactor);

    // Atmosphere & sky color grade: deep obsidian -> twilight slate -> warm golden dawn.
    sky.uniforms.uZenith.value
      .copy(colZenithDark)
      .lerp(colZenithSlate, toPullback)
      .lerp(colZenithDawn, dawnFactor);
    sky.uniforms.uMid.value
      .copy(colMidDark)
      .lerp(colMidSlate, toPullback)
      .lerp(colMidDawn, dawnFactor);
    sky.uniforms.uHorizon.value
      .copy(colHorizonDark)
      .lerp(colHorizonSlate, toPullback)
      .lerp(colHorizonDawn, dawnFactor);
    sky.uniforms.uSunStrength.value = 0.28 * toPullback + 0.92 * dawnFactor;

    fogColor.copy(colFogDark).lerp(colFogSlate, toPullback).lerp(colFogDawn, dawnFactor);
    fog.color.copy(fogColor);
    sky.uniforms.uFogMatch.value.copy(fogColor);
    fog.density = lerp(0.02, 0.011, toPullback) * lerp(1, 1.55, dawnFactor);
    scene.background = fogColor;

    // Lights shift with the film's time-of-day arc.
    ambient.intensity = lerp(0.75, 0.95, dawnFactor);
    keyLight.intensity = lerp(2.2, 1.65, dawnFactor);
    dawnLight.intensity = dawnFactor * 2.6;
    rimLight.color.set("#5c8dff").lerp(new Color("#f5b800"), dawnFactor * 0.65);
    rimLight.intensity = lerp(1.4, 1.9, dawnFactor);

    // 4-shot continuous camera choreography (adapted cleanly for portrait mobile).
    if (isPortrait) {
      p0.set(0.15, 1.65, 10.6);
      p1.set(-3.8, 5.2, 18.8);
      p2.set(3.4, 1.75, 8.2);
      p3.set(10.5, 15.2, 39.0);
      t0.set(0, 1.35, 0);
      t1.set(0, 0.85, -24);
      t2.set(-0.2, 1.25, Math.min(trainZ + 0.8, 0.5));
      t3.set(-1.6, 2.2, -17);
    } else {
      p0.set(0.35, 1.75, 7.6);
      p1.set(-5.2, 4.4, 15.5);
      p2.set(5.4, 1.5, 5.6);
      p3.set(14.5, 13.0, 27.5);
      t0.set(0, 1.4, 0);
      t1.set(0, 0.9, -24);
      t2.set(-0.2, 1.35, Math.min(trainZ + 1.2, 1.5));
      t3.set(-1.8, 2.4, -17);
    }

    camPos.copy(p0).lerp(p1, toPullback).lerp(p2, toLowHero).lerp(p3, toDawnCrane);
    camTarget.copy(t0).lerp(t1, toPullback).lerp(t2, toLowHero).lerp(t3, toDawnCrane);

    // Subtle pointer sway for physical camera depth (disabled when still).
    if (!still) {
      const sway = isPortrait ? 0 : 0.42;
      camPos.x += pointer.x * sway;
      camPos.y += pointer.y * sway * 0.45;
      camPos.y += Math.sin(clockTime * 0.55) * 0.06;
    }

    camera.position.copy(camPos);
    sky.mesh.position.copy(camPos);
    camera.lookAt(camTarget);
    const fov =
      (isPortrait ? 44 : 38) +
      toPullback * 4 +
      toLowHero * (isPortrait ? 6 : 7) -
      toDawnCrane * 4;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    applyDomState(p);
    renderer.render(scene, camera);
    canvas.dataset.drawn = "true";
    canvas.dataset.shot = String(activeShot + 1);
  }

  function tick(now: number) {
    rafId = 0;
    const elapsed = lastNow ? now - lastNow : 16.7;
    const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
    lastNow = now;
    renderFrame(dt);
    // Keep animating gently while motion is enabled and tab is visible.
    if (!still && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function schedule() {
    if (document.hidden || rafId) return;
    lastNow = 0;
    rafId = requestAnimationFrame(tick);
  }

  const updateMotionPref = () => {
    still = reduced.matches || root.dataset.motion === "off";
    schedule();
  };

  const mo = new MutationObserver(updateMotionPref);
  mo.observe(root, { attributeFilter: ["data-motion"] });
  reduced.addEventListener("change", updateMotionPref, { signal: abort.signal });
  window.addEventListener("resize", resize, { passive: true, signal: abort.signal });
  document.addEventListener("scroll", schedule, { passive: true, signal: abort.signal });
  document.addEventListener("visibilitychange", schedule, { signal: abort.signal });
  window.addEventListener(
    "pointermove",
    (e) => {
      if (still || e.pointerType === "touch") return;
      pointer.tx = (e.clientX / Math.max(1, width)) * 2 - 1;
      pointer.ty = 1 - (e.clientY / Math.max(1, height)) * 2;
    },
    { passive: true, signal: abort.signal },
  );

  resize();
  renderFrame(0.016);
  if (!still) schedule();

  return () => {
    cancelAnimationFrame(rafId);
    abort.abort();
    mo.disconnect();
    disposeSceneTree(scene);
    renderer.dispose();
    try {
      renderer.forceContextLoss();
    } catch {
      // Ignore if context was already dropped by browser.
    }
  };
}
