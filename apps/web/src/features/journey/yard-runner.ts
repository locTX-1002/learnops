import { startStage } from "./stage";
import { YardScene, type YardOptions } from "./yard-scene";

export interface YardRunnerOptions extends YardOptions {
  canvas: HTMLCanvasElement;
  selected: number;
  onSelect: (index: number) => void;
  onLost: () => void;
}

export function startYard({ canvas, selected, onSelect, onLost, ...options }: YardRunnerOptions) {
  const world = new YardScene(options);
  world.select(selected);
  const stage = startStage(canvas, world, onLost);
  const hover = (index: number) => {
    world.hover(index);
    canvas.dataset.over = String(index >= 0);
    stage.redraw();
  };
  const pick = (event: PointerEvent | MouseEvent) => world.pick(event.offsetX, event.offsetY);
  canvas.addEventListener("pointermove", (event) => hover(pick(event)), { signal: stage.signal });
  canvas.addEventListener("pointerleave", () => hover(-1), { signal: stage.signal });
  canvas.addEventListener(
    "click",
    (event) => {
      const index = pick(event);
      if (index >= 0) onSelect(index);
    },
    { signal: stage.signal },
  );
  return {
    hover,
    select(index: number) {
      world.select(index);
      stage.redraw();
    },
    depart() {
      world.depart(performance.now());
      stage.redraw();
    },
    stop: stage.stop,
  };
}
