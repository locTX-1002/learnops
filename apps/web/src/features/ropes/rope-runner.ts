import { OPEN_GAP, ropeBus } from "./rope-bus";
import { RopeEngine } from "./rope-engine";
import { clamp, segment } from "./rope-math";
import { DARK, LIGHT, RopeScenes, SENTENCES, type Motion, type Palette } from "./rope-scenes";

const TRANSITION_SECONDS = 0.95;
/** Không ai cuộn, gõ hay rê chuột nữa thì dây đứng yên, để trang mở lâu không làm nóng máy. */
const REST_AFTER_MS = 4_000;
const MAX_CANVAS_SCREENS = 2.4;
/** Thanh địa chỉ di động thò ra thụt vào làm đổi chiều cao, không đáng dựng lại hình. */
const TOOLBAR_HEIGHT = 90;
/** Khi tắt chuyển động, trang giới thiệu nhảy giữa bốn cảnh thay vì trượt. */
const STILL_STOPS = [0, 0.33, 0.74, 1];

/** Lúc hiện và lúc ẩn của từng khối chữ trên trang giới thiệu, theo tiến độ cuộn. */
const TEXT_WINDOWS = [
  [-1, -0.5, 0.04, 0.1],
  [0.2, 0.26, 0.36, 0.4],
  [0.46, 0.52, 0.75, 0.79],
  [0.88, 0.94, 2, 3],
] as const;

/** Chạy dây trên canvas. Đọc trạng thái từ ropeBus và thuộc tính của <html>, không đụng tới React. */
export function startRopes(canvas: HTMLCanvasElement): () => void {
  const root = document.documentElement;
  const engine = new RopeEngine(canvas, SENTENCES);
  const abort = new AbortController();
  const passive = { passive: true, signal: abort.signal };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  let palette: Palette = LIGHT;
  let scenes: RopeScenes;
  let state = ropeBus.get();
  let frameRequest = 0;
  let previousTime = 0;
  let restAt = 0;
  let ready = false;
  let slowness = 0;
  let tooSlow = false;
  let spinTarget = 0;
  const motion: Motion = {
    time: 0,
    intro: 0,
    scroll: 0,
    spin: 0,
    tangle: 0,
    shake: 0,
    strength: 0,
    gap: OPEN_GAP,
    still: false,
  };

  const isLanding = () => state.scene === "landing";
  const canvasHeight = () =>
    isLanding()
      ? innerHeight
      : Math.min(
          innerHeight * MAX_CANVAS_SCREENS,
          Math.max(innerHeight, document.getElementById("main")?.scrollHeight ?? 0),
        );

  const readAppearance = () => {
    motion.still = tooSlow || reduced.matches || root.dataset.motion === "off";
    if (motion.still) motion.intro = 1;
    const { theme } = root.dataset;
    palette = theme === "dark" || (theme !== "light" && systemDark.matches) ? DARK : LIGHT;
    engine.setColors(palette.text, palette.shadow);
  };

  const wake = () => {
    restAt = performance.now() + REST_AFTER_MS;
    if (!ready || frameRequest || document.hidden) return;
    previousTime = 0;
    frameRequest = requestAnimationFrame(draw);
  };

  const measure = () => {
    engine.resize(root.clientWidth, innerHeight, canvasHeight());
    scenes = new RopeScenes(engine);
    wake();
  };

  const ease = (from: number, to: number, rate: number) =>
    motion.still || Math.abs(to - from) < 0.002 ? to : from + (to - from) * rate;

  const watchSpeed = (elapsed: number) => {
    // Khung càng chậm càng nặng điểm, để máy rất yếu được hạ sau vài khung thay vì vài chục.
    slowness = slowness * 0.95 + (elapsed > 26 ? Math.min(0.4, elapsed / 520) : 0);
    if (slowness > 0.75) {
      slowness = 0;
      if (!engine.degrade()) {
        tooSlow = true;
        readAppearance();
      }
    }
  };

  function followScroll(dt: number) {
    const story = document.querySelector<HTMLElement>("[data-rope-story]");
    if (!story) return;
    const target = clamp(-story.getBoundingClientRect().top / (story.offsetHeight - innerHeight));
    if (motion.still) {
      motion.scroll = STILL_STOPS.reduce((best, stop) =>
        Math.abs(stop - target) < Math.abs(best - target) ? stop : best,
      );
    } else if (Math.abs(target - motion.scroll) < 0.0004) {
      motion.scroll = target;
    } else {
      motion.scroll += (target - motion.scroll) * (1 - 0.88 ** (dt * 60));
    }
    story.querySelectorAll<HTMLElement>("[data-rope-text]").forEach((element, i) => {
      const [inFrom, inTo, outFrom, outTo] = TEXT_WINDOWS[i]!;
      const p = motion.scroll;
      const visible = segment(p, inFrom, inTo) * (1 - segment(p, outFrom, outTo));
      const drift = motion.still
        ? 0
        : i === 0
          ? clamp(p / 0.1, 0, 1)
          : i === 3
            ? clamp((p - 1) / 0.12, -1, 0)
            : clamp((p - (inFrom + outTo) * 0.5) / ((outTo - inFrom) * 0.5), -1, 1);
      const baseOffset = (1 - visible) * (i === 0 ? -40 : 22);
      const parallaxOffset = motion.still ? 0 : drift * -8;
      element.style.opacity = String(visible);
      element.style.transform = `translate3d(0, ${(baseOffset + parallaxOffset).toFixed(2)}px, 0)`;
      element.style.visibility = visible < 0.01 ? "hidden" : "visible";
      element.style.setProperty("--scene-drift", drift === 0 ? "0" : drift.toFixed(4));
      if (i === 3) {
        if (motion.still) {
          delete element.dataset.entryReveal;
        } else {
          element.dataset.entryReveal = visible > 0.12 ? "shown" : "waiting";
        }
      }
      const heading = element.querySelector<HTMLElement>("h1, h2");
      if (motion.still || i === 0) {
        element.style.clipPath = "";
        if (heading) heading.style.letterSpacing = "";
      } else {
        const insetBottom = Math.max(0, (1 - visible) * 18);
        element.style.clipPath = insetBottom > 0.2 ? `inset(0 0 ${insetBottom.toFixed(1)}% 0)` : "none";
        if (heading && i === 1) {
          heading.style.letterSpacing = `${((1 - visible) * 0.045).toFixed(4)}em`;
        }
      }
    });

    const rail = story.querySelector<HTMLElement>("[data-rope-rail]");
    if (rail) {
      const p = clamp(motion.scroll);
      const rect = story.getBoundingClientRect();
      const inStory = rect.bottom > innerHeight * 0.65;
      rail.dataset.inStory = inStory ? "true" : "false";
      rail.style.setProperty("--rail-p", p.toFixed(4));
      const progressLine = rail.querySelector<SVGPathElement>("[data-rail-progress]");
      if (progressLine) {
        progressLine.style.strokeDashoffset = (1 - p).toFixed(4);
      }
      const activeIdx = p < 0.16 ? 0 : p < 0.44 ? 1 : p < 0.84 ? 2 : 3;
      rail.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((btn, i) => {
        if (i === activeIdx) btn.setAttribute("aria-current", "step");
        else btn.removeAttribute("aria-current");
      });
    }
  }

  function placeLabels(stations: { x: number; y: number; z: number }[]) {
    const holder = document.querySelector<HTMLElement>("[data-rope-labels]");
    if (!holder) return;
    const p = motion.scroll;
    const outFade = 1 - segment(p, 0.75, 0.78);
    const visible = stations.length > 0 ? segment(p, 0.5, 0.55) * outFade : 0;
    holder.style.opacity = stations.length > 0 && (motion.still ? visible > 0 : p >= 0.49 && p <= 0.79) ? (motion.still ? String(visible) : "1") : "0";
    if (visible === 0 && (motion.still || p < 0.49 || p > 0.79)) return;
    const lift = scenes.radius * (scenes.narrow ? 1.45 : 1.4);
    const labelDrift = motion.still ? 0 : (p - 0.64) * -18;
    const minY = scenes.narrow ? 122 : 160;
    const maxY = scenes.narrow ? innerHeight - 66 : innerHeight - 82;
    Array.from(holder.children).forEach((label, i) => {
      const station = stations[i];
      if (!station) return;
      const el = label as HTMLElement;
      const [x, rawY] = engine.project(station.x, station.y - lift, station.z);
      const y = clamp(rawY + labelDrift, minY, maxY);
      if (motion.still) {
        el.style.opacity = "";
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${clamp(rawY, minY, maxY).toFixed(1)}px, 0) translateX(-50%)`;
      } else {
        const delay = (i % 3) * 0.012 + Math.floor(i / 3) * 0.005;
        const spanIn = segment(p, 0.5 + delay, 0.545 + delay);
        const spanOpacity = spanIn * outFade;
        const staggerY = (1 - spanIn) * 10;
        el.style.opacity = spanOpacity.toFixed(3);
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + staggerY).toFixed(1)}px, 0) translateX(-50%)`;
      }
    });
  }

  function draw(now: number) {
    frameRequest = 0;
    const elapsed = previousTime ? now - previousTime : 16.7;
    const dt = Math.min(0.05, elapsed / 1000);
    previousTime = now;
    watchSpeed(elapsed);
    if (!motion.still) {
      motion.time += dt;
      if (motion.intro < 1) {
        motion.intro = Math.min(1, motion.intro + dt / 1.05);
      }
    }

    if (isLanding()) followScroll(dt);
    motion.spin = ease(motion.spin, spinTarget, 0.12);
    motion.tangle = ease(motion.tangle, motion.shake > 0 && state.scene === "coil" ? 1 : 0, 0.1);
    motion.shake = motion.still ? 0 : Math.max(0, motion.shake - dt * 2.2);
    motion.strength = ease(motion.strength, state.strength, 0.09);
    motion.gap = ease(motion.gap, state.gap, 0.12);

    const frame = scenes.frame(state, motion, palette);
    const moving = engine.render(frame, dt, motion.still ? 0 : TRANSITION_SECONDS);
    if (isLanding()) placeLabels(frame.stations);
    canvas.dataset.drawn = "true";
    if (moving || (!motion.still && (motion.intro < 1 || now < restAt))) frameRequest = requestAnimationFrame(draw);
  }

  const unsubscribe = ropeBus.subscribe(() => {
    const next = ropeBus.get();
    const changed = next.scene !== state.scene;
    if (next.mistakes !== state.mistakes) motion.shake = 1;
    spinTarget = next.keystrokes * 0.16;
    state = next;
    if (changed) {
      canvas.dataset.scene = next.scene;
      motion.scroll = 0;
      engine.beginTransition(motion.still);
      measure();
    } else {
      wake();
    }
  });

  const appearance = new MutationObserver(() => {
    readAppearance();
    wake();
  });
  appearance.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  for (const query of [reduced, systemDark]) {
    query.addEventListener("change", () => (readAppearance(), wake()), { signal: abort.signal });
  }

  let resizeTimer = 0;
  const resizing = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const changed =
        root.clientWidth !== engine.width ||
        Math.abs(innerHeight - engine.height) > TOOLBAR_HEIGHT ||
        (!isLanding() && canvasHeight() !== engine.canvasHeight);
      if (changed) measure();
    }, 120);
  });
  resizing.observe(document.body);

  document.addEventListener("visibilitychange", wake, { signal: abort.signal });
  // Tắt chuyển động thì không có vòng vẽ, nên phải gọi dậy khi cuộn. Hàm này chỉ xin một khung hình.
  document.addEventListener("scroll", () => isLanding() && wake(), passive);
  addEventListener(
    "pointermove",
    (event) => {
      if (motion.still || event.pointerType === "touch") return;
      wake();
      const { pointer, lean } = engine;
      const x = engine.worldX(event.clientX);
      const y = engine.worldY(event.clientY + (isLanding() ? 0 : scrollY));
      if (pointer.x > -8e3) {
        pointer.dx = clamp(pointer.dx + x - pointer.x, -60, 60);
        pointer.dy = clamp(pointer.dy + y - pointer.y, -60, 60);
      }
      pointer.x = x;
      pointer.y = y;
      lean.targetX = (event.clientX / engine.width) * 2 - 1;
      lean.targetY = 1 - (event.clientY / engine.height) * 2;
    },
    passive,
  );

  canvas.dataset.scene = state.scene;
  spinTarget = motion.spin = state.keystrokes * 0.16;
  readAppearance();
  measure();
  void engine.prepare().finally(() => {
    if (abort.signal.aborted) return;
    ready = true;
    wake();
  });

  return () => {
    cancelAnimationFrame(frameRequest);
    clearTimeout(resizeTimer);
    abort.abort();
    unsubscribe();
    appearance.disconnect();
    resizing.disconnect();
    engine.dispose();
  };
}
