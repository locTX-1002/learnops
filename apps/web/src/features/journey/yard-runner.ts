import { startStage } from "./stage";
import { YardScene, type YardOptions, type YardState } from "./yard-scene";

export interface YardRunnerOptions extends YardOptions {
  canvas: HTMLCanvasElement;
  state: YardState;
  onSelect: (index: number) => void;
  onWeek: (week: number) => void;
  onLost: () => void;
}

/** Kéo quá mức này (px) thì là kéo sàn, không phải bấm. */
const DRAG_FROM = 6;

export function startYard({ canvas, state, onSelect, onWeek, onLost, ...options }: YardRunnerOptions) {
  const world = new YardScene(options);
  world.show(state);
  const stage = startStage(
    canvas,
    {
      scene: world.scene,
      camera: world.camera,
      resize: (width, height) => world.resize(width, height),
      setNight: () => world.setNight(),
      frame(now, still) {
        const isMoving = world.frame(now, still);
        canvas.dataset.lit = String(world.lit);
        return isMoving;
      },
    },
    onLost,
  );
  const { signal } = stage;
  let dragged = 0;

  const hover = (train: number, week = -1) => {
    world.hover(train);
    world.pointWeek(week);
    canvas.dataset.over = String(train >= 0 || week >= 0);
    stage.redraw();
  };
  const at = ({ offsetX, offsetY }: MouseEvent) => {
    const week = world.pickWeek(offsetX, offsetY);
    return { week, train: week >= 0 ? -1 : world.pick(offsetX, offsetY) };
  };
  canvas.addEventListener("pointerdown", () => (dragged = 0), { signal });
  canvas.addEventListener(
    "pointermove",
    (event) => {
      // Ngón tay vuốt dọc là cuộn trang, nên chỉ chuột mới kéo sàn.
      if (event.pointerType === "mouse" && event.buttons === 1) {
        dragged += Math.abs(event.movementY);
        world.slideBy(event.movementY);
        stage.redraw();
        return;
      }
      const { train, week } = at(event);
      hover(train, week);
    },
    { signal },
  );
  canvas.addEventListener("pointerleave", () => hover(-1), { signal });
  canvas.addEventListener(
    "click",
    (event) => {
      if (dragged > DRAG_FROM) return;
      const { train, week } = at(event);
      if (week >= 0) onWeek(week);
      else if (train >= 0) onSelect(train);
    },
    { signal },
  );
  return {
    hover: (train: number) => hover(train),
    show(next: YardState) {
      world.show(next);
      stage.redraw();
    },
    depart() {
      world.depart(performance.now());
      stage.redraw();
    },
    resetDepart() {
      world.resetDepart();
      stage.redraw();
    },
    stop: stage.stop,
  };
}
