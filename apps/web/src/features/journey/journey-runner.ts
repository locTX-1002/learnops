import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { journeyColumns, journeyLayout, stationsInView } from "./journey-layout";
import { JourneyScene } from "./journey-scene";
import type { TrainColors } from "./journey-train";

const PITCH = 0.88;
const FIELD_OF_VIEW = 30;
const TRAVEL_SECONDS = 2.6;
/** Chỗ trống quanh cảnh, tính theo phần của khung nhìn. */
const MARGIN = 0.94;
/** Hẹp hơn mức này thì camera bám ga đang học. */
const NARROW = 600;

export interface JourneyState {
  done: readonly boolean[];
  /** Ga tàu đang đứng. Bằng số tuần nghĩa là đã tới ga cuối. */
  current: number;
}

export interface JourneyOptions {
  canvas: HTMLCanvasElement;
  /** Các nhãn DOM theo thứ tự ga. */
  labels: HTMLElement[];
  /** Tờ giấy bên phải che cảnh, nên camera chừa chỗ cho nó. Không có thì cảnh dùng hết bề ngang. */
  sheet: HTMLElement | null;
  colors: TrainColors;
  finalLabel: string;
  state: JourneyState;
  onLost: () => void;
}

/** Vẽ hành trình. Chỉ vẽ khi có gì đổi, nên trang mở lâu không làm nóng máy. */
export function startJourney({ canvas, labels, sheet, colors, finalLabel, state, onLost }: JourneyOptions) {
  const root = document.documentElement;
  const abort = new AbortController();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 320);
  const weekCount = state.done.length;
  let columns = 0;
  let layout = journeyLayout(weekCount, 4);
  let world: JourneyScene | undefined;
  let from = 0;
  let train = -1;
  let startedAt = 0;
  let request = 0;

  const isStill = () => reduced.matches || root.dataset.motion === "off";
  const isNight = () => root.dataset.theme === "dark" || (root.dataset.theme !== "light" && systemDark.matches);

  function redraw() {
    if (!request) request = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    request = 0;
    if (!world) return;
    const target = world.stops[state.current]!;
    const time = isStill() ? 1 : Math.min(1, (now - startedAt) / 1000 / TRAVEL_SECONDS);
    const eased = time < 0.5 ? 4 * time ** 3 : 1 - (2 - 2 * time) ** 3 / 2;
    train = from + (target - from) * eased;
    world.placeTrain(train);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(world.scene, camera);
    canvas.dataset.drawn = "true";
    if (time < 1) redraw();
  }

  function travel(start: number) {
    from = start;
    startedAt = performance.now();
    redraw();
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const beforeSheet = sheet ? sheet.getBoundingClientRect().left - canvas.getBoundingClientRect().left : width;
    // Màn hẹp thì tờ giấy nằm dưới cảnh, mép trái gần sát lề nên không che gì.
    const free = beforeSheet > width / 3 ? beforeSheet : width;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    if (columns !== journeyColumns(free)) {
      columns = journeyColumns(free);
      world?.dispose();
      layout = journeyLayout(weekCount, columns);
      world = new JourneyScene(layout, colors, finalLabel);
      world.setNight(isNight());
      world.setBuilt(state.done);
      // Lần đầu mở trang, tàu chạy từ ga trước vào ga đang học.
      travel(world.stops[Math.max(0, state.current - 1)]!);
    }
    camera.aspect = free / height;
    camera.setViewOffset(free, height, 0, 0, width, height);
    aim(free, height);
    redraw();
  }

  /** Lùi camera tới khi mọi ga nằm gọn trong phần không bị che, rồi đặt nhãn dưới từng ga. */
  function aim(free: number, height: number) {
    const inView = stationsInView(layout.stations.length, columns, state.current, free < NARROW);
    const shown = inView.map((index) => layout.stations[index]!);
    const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    const target = new Vector3(middleOf(shown.map(({ x }) => x)), 0, middleOf(shown.map(({ z }) => z)) - 1.5);
    const points = shown.flatMap(({ x, z }) => [new Vector3(x - 5, 0, z + 4), new Vector3(x + 5, 4, z - 6)]);
    const fits = (distance: number) => {
      camera.position.set(target.x, target.y + distance * Math.sin(PITCH), target.z + distance * Math.cos(PITCH));
      camera.lookAt(target);
      camera.clearViewOffset();
      camera.updateMatrixWorld();
      return points.every((point) => {
        const { x, y } = point.clone().project(camera);
        return Math.abs(x) < MARGIN && Math.abs(y) < MARGIN;
      });
    };
    let near = 20;
    let far = 220;
    for (let i = 0; i < 12; i++) {
      const middle = (near + far) / 2;
      if (fits(middle)) far = middle;
      else near = middle;
    }
    fits(far);
    layout.stations.forEach(({ x, z }, i) => {
      const { x: left, y: top } = new Vector3(x, 0, z + 1.9).project(camera);
      labels[i]!.hidden = !inView.includes(i);
      labels[i]!.style.transform =
        `translate(${(((left + 1) / 2) * free).toFixed(1)}px, ${(((1 - top) / 2) * height).toFixed(1)}px) translateX(-50%)`;
    });
    camera.setViewOffset(free, height, 0, 0, canvas.clientWidth, height);
  }

  const appearance = () => {
    world?.setNight(isNight());
    redraw();
  };
  const watching = new MutationObserver(appearance);
  watching.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  systemDark.addEventListener("change", appearance, { signal: abort.signal });
  reduced.addEventListener("change", redraw, { signal: abort.signal });
  canvas.addEventListener("webglcontextlost", onLost, { signal: abort.signal });
  const resizing = new ResizeObserver(resize);
  resizing.observe(canvas);
  resize();

  return {
    update(next: JourneyState) {
      state = next;
      world?.setBuilt(next.done);
      resize();
      travel(Math.max(0, train));
    },
    stop() {
      cancelAnimationFrame(request);
      abort.abort();
      watching.disconnect();
      resizing.disconnect();
      world?.dispose();
      renderer.dispose();
      // Trả ngữ cảnh đồ họa ngay, không chờ trình duyệt dọn.
      renderer.forceContextLoss();
    },
  };
}
