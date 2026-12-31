import { gapAt, GAP, LEVEL, TrackGame, type TrackView } from "./track-game";
import { paintScene, sceneFrame, type SceneLabels, type View } from "./track-painter";
import { TrackSound } from "./track-sound";
import type { Point } from "./tones";

const SLOW_FRAME_MS = 28;

/** Nối màn chơi với trang: vẽ khi canvas đang hiện, nhận nét kẻ bằng tay hoặc chuột. */
export function startTrack(canvas: HTMLCanvasElement, labels: SceneLabels, onView: (view: TrackView) => void) {
  const root = document.documentElement;
  const context = canvas.getContext("2d");
  const abort = new AbortController();
  const { signal } = abort;
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || root.dataset.motion === "off";
  const sound = new TrackSound();
  const game = new TrackGame(sound, still, (view) => {
    // Lúc cần kẻ thì ngón tay thuộc về nét kẻ; lúc khác vẫn cuộn trang được.
    canvas.dataset.mode = view.mode;
    onView(view);
  });
  const font = getComputedStyle(canvas).fontFamily;
  const view: View = { width: 0, height: 0, ratio: 1 };
  let request = 0;
  let last = 0;
  let isVisible = false;
  let sharpness = 2;
  let slowFrames = 0;

  function draw(now: number) {
    request = requestAnimationFrame(draw);
    // Máy vẽ không kịp nhiều khung liền thì giảm độ nét, để tàu không chạy chậm lại trên màn hình rộng.
    slowFrames = now - last > SLOW_FRAME_MS ? slowFrames + 1 : 0;
    if (slowFrames === 8 && sharpness > 1) {
      sharpness = 1;
      resize();
    }
    const seconds = Math.min(0.04, (now - last) / 1000);
    last = now;
    if (!context || view.width === 0) return;
    const base = sceneFrame(view);
    game.step(seconds, now, view.width / base.scale);
    const { scale, ground } = sceneFrame(view, game.zoom);
    const isNight = root.dataset.theme === "dark" || (root.dataset.theme !== "light" && systemDark.matches);
    paintScene(context, game, view, isNight, labels, font);
    if (game.mode !== "draw") return;
    // Cho test biết khe nằm ở đâu: mép trái, mép phải, mặt đất, chiều cao một bậc.
    const left = view.width / 2 + (gapAt(game.index) - game.camera) * scale;
    canvas.dataset.gap = [left, left + GAP * scale, ground, LEVEL * scale].map(Math.round).join(" ");
  }
  function run() {
    cancelAnimationFrame(request);
    if (isVisible && !document.hidden) {
      last = performance.now();
      request = requestAnimationFrame(draw);
    } else {
      game.cancelStroke();
    }
  }
  function resize() {
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    view.ratio = Math.min(sharpness, devicePixelRatio || 1);
    canvas.width = view.width * view.ratio;
    canvas.height = view.height * view.ratio;
  }

  const pointAt = ({ clientX, clientY }: PointerEvent): Point => {
    const box = canvas.getBoundingClientRect();
    const { scale, ground } = sceneFrame(view, game.zoom);
    return [(clientX - box.left - view.width / 2) / scale + game.camera, (clientY - box.top - ground) / scale];
  };
  canvas.addEventListener("pointerdown", (event) => {
    sound.wake();
    if (game.press(pointAt(event))) canvas.setPointerCapture(event.pointerId);
  }, { signal });
  // Không để trình duyệt bôi đen hay kéo-thả phần đã bôi đen: Safari sẽ nuốt mất nét đang kẻ.
  canvas.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
  canvas.addEventListener("pointermove", (event) => {
    if (!game.stroke) return;
    const steps = event.getCoalescedEvents?.() ?? [];
    for (const step of steps.length > 0 ? steps : [event]) game.drag(pointAt(step));
  }, { signal });
  canvas.addEventListener("pointerup", () => game.release(), { signal });
  canvas.addEventListener("pointercancel", () => game.cancelStroke(), { signal });
  document.addEventListener("visibilitychange", run, { signal });

  const resizing = new ResizeObserver(resize);
  resizing.observe(canvas);
  const seeing = new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting;
    run();
  });
  seeing.observe(canvas);
  resize();

  return {
    game,
    sound,
    stop() {
      cancelAnimationFrame(request);
      abort.abort();
      resizing.disconnect();
      seeing.disconnect();
      sound.close();
    },
  };
}
export type TrackStage = ReturnType<typeof startTrack>;
