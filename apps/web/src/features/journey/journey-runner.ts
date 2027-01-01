import { ACESFilmicToneMapping, PCFShadowMap, Plane, Raycaster, Vector2, Vector3, WebGLRenderer } from "three";
import { JourneyCamera, LABEL_AHEAD } from "./journey-camera";
import type { CargoItem } from "./journey-cargo";
import { journeyColumns, journeyLayout, nearestIndex, stationsInView } from "./journey-layout";
import { JourneyScene, type Picked } from "./journey-scene";
import type { TrainColors } from "./journey-train";
import { fitLabels, measureLabels, type Box, type LabelSpot } from "./label-fit";

/** Hẹp hơn mức này thì camera bám ga đang học. */
const NARROW = 600;
/** Con trỏ đi quá từng này px thì là kéo, không phải bấm. */
const DRAG_START = 6;
/** Tầm với quanh thân tàu. Ngón tay to hơn con trỏ chuột. */
const REACH = { mouse: 1.5, touch: 2.6 };
const HOP_SECONDS = 0.9;
const PUFF_EVERY = 0.07;
/** Độ cao của thùng hàng khi đang cầm trên tay. */
const CARRY_HEIGHT = 3;

export interface JourneyState {
  done: readonly boolean[];
  /** Ga tàu đang đứng. Bằng số tuần nghĩa là đã tới ga cuối. */
  current: number;
  /** Bài của tuần đang học. Không có thì cảnh không vẽ thùng hàng. */
  cargo: readonly CargoItem[] | null;
}

export interface JourneyOptions {
  canvas: HTMLCanvasElement;
  /** Các nhãn DOM theo thứ tự ga. */
  labels: HTMLElement[];
  /** Tờ giấy bên phải che cảnh, nên camera chừa chỗ cho nó. Không có thì cảnh dùng hết bề ngang. */
  sheet: HTMLElement | null;
  /** Thẻ của ga đang ghé, đặt ngay chỗ nhãn ga. */
  card: HTMLElement;
  /** Lời mời nằm góc trên cảnh, có thể đã biến mất. */
  hint: () => HTMLElement | null;
  /** Tên thùng hàng, đi theo con trỏ. */
  tag: HTMLElement;
  colors: TrainColors;
  /** Loại đầu máy (0..5) ứng với chỉ số màu lộ trình. */
  kind?: number;
  finalLabel: string;
  /** Mã khóa mẫu, để công trình ở ga hợp với môn học. */
  templateId: string | null;
  state: JourneyState;
  onLost: () => void;
  /** Người dùng cho tàu ghé một ga, hoặc về ga đang học (null). */
  onVisit: (station: number | null) => void;
  /** Thùng hàng được xếp lên tàu hoặc dỡ xuống. Xong lời hứa thì thùng về đúng chỗ theo dữ liệu thật. */
  onLoad: (id: string) => Promise<void>;
  /** Người dùng vừa cầm vào một vật. */
  onTouch: () => void;
}

interface Hold {
  picked: Picked | null;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  /** Chỗ trên ray mà tay đang kéo tàu tới. */
  want: number;
}

/** Vẽ hành trình và cho cầm nắm mọi vật trong cảnh. Chỉ vẽ khi có gì đổi, nên trang mở lâu không làm nóng máy. */
export function startJourney(options: JourneyOptions) {
  const { canvas, labels, sheet, card, hint, tag, colors, finalLabel, onLost, onVisit, onLoad, onTouch } = options;
  let { state } = options;
  const root = document.documentElement;
  const abort = new AbortController();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const camera = new JourneyCamera();
  const weekCount = state.done.length;
  let columns = 0;
  let layout = journeyLayout(weekCount, 4);
  let world: JourneyScene | undefined;
  let train = -1;
  let trip = { from: 0, to: 0, startedAt: 0, seconds: 1 };
  let visiting: number | null = null;
  let hovered = -1;
  let hop = 0;
  let puffWait = 0;
  let hold: Hold | null = null;
  const poses = labels.map(() => ({ lift: 0, turn: 0, spin: 0 }));
  let last = 0;
  let request = 0;
  let sizes: ReturnType<typeof measureLabels> = [];

  const isStill = () => reduced.matches || root.dataset.motion === "off";
  /** Bản đồ khóa học luôn là ban đêm để đèn tàu soi rõ lộ trình. */
  const isNight = () => canvas.dataset.night !== undefined || root.dataset.theme === "dark" || (root.dataset.theme !== "light" && systemDark.matches);
  const isHolding = (kind: Picked["kind"]) => Boolean(hold?.moved && hold.picked?.kind === kind);

  function redraw() {
    if (!request) request = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    request = 0;
    if (!world) return;
    const still = isStill();
    // Nghỉ vẽ một lúc rồi vẽ lại thì coi như một khung hình bình thường.
    const seconds = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    const before = train;
    const moving = [moveTrain(now, seconds, still)];
    const speed = (Math.abs(train - before) * world.length) / seconds;
    moving.push(steam(seconds, speed, still), poseStations(seconds, still));
    world.placeTrain(train);
    // Máy tắt chuyển động: cho cả một giây trôi qua trong một khung, mọi vật về thẳng chỗ của nó.
    const heldTree = isHolding("tree") && hold?.picked?.kind === "tree" ? hold.picked.key : null;
    const heldCrate = isHolding("crate") && hold?.picked?.kind === "crate" ? hold.picked.index : -1;
    moving.push(world.grove.frame(seconds, heldTree, still), world.cargo?.frame(still ? 2 : seconds, heldCrate) ?? false);
    const areThingsMoving = moving.includes(true);
    moving.push(camera.frame(still ? 1 : 1 - Math.exp(-seconds * 6)));
    placeLabels();
    canvas.dataset.station = String(nearestIndex(world.stops, train));
    // Chỉ xoay góc nhìn thì bóng đổ nằm yên, khỏi vẽ lại cả cảnh thêm một lượt.
    renderer.shadowMap.needsUpdate = areThingsMoving || !(hold?.moved && hold.picked === null);
    renderer.render(world.scene, camera.lens);
    canvas.dataset.drawn = "true";
    if (moving.includes(true)) redraw();
  }

  function moveTrain(now: number, seconds: number, still: boolean): boolean {
    if (hold && isHolding("train")) {
      train += (hold.want - train) * (still ? 1 : 1 - Math.exp(-seconds * 14));
      return Math.abs(hold.want - train) > 1e-4;
    }
    const time = still ? 1 : Math.min(1, Math.max(0, (now - trip.startedAt) / 1000 / trip.seconds));
    const eased = time < 0.5 ? 4 * time ** 3 : 1 - (2 - 2 * time) ** 3 / 2;
    train = trip.from + (trip.to - trip.from) * eased;
    return time < 1;
  }

  /** Khói, chim, tàu nhún. */
  function steam(seconds: number, speed: number, still: boolean): boolean {
    hop = still ? 0 : Math.max(0, hop - seconds / HOP_SECONDS);
    world!.setHop(hop);
    puffWait -= seconds;
    if (!still && (speed > 3 || hop > 0) && puffWait <= 0) {
      world!.smoke.release(world!.chimney(), hop > 0 ? 2.2 : 1.3);
      puffWait = PUFF_EVERY;
    }
    const smoking = world!.smoke.frame(still ? 99 : seconds);
    const flying = world!.birds.frame(still ? 99 : seconds);
    return smoking || flying || hop > 0;
  }

  function poseStations(seconds: number, still: boolean): boolean {
    let moving = false;
    const held = isHolding("station") && hold?.picked?.kind === "station" ? hold.picked.index : -1;
    poses.forEach((pose, i) => {
      const want = i === hovered || i === visiting || i === held ? 1 : 0;
      const settled = still || (Math.abs(want - pose.lift) < 0.004 && Math.abs(pose.spin) < 0.05);
      pose.lift = settled ? want : pose.lift + (want - pose.lift) * (1 - Math.exp(-seconds * 11));
      // Buông tay thì máy còn quay theo đà.
      pose.spin = settled ? 0 : pose.spin * Math.exp(-seconds * 1.8);
      if (i !== held) pose.turn += pose.spin * seconds;
      world!.poseStation(i, pose.lift, pose.turn);
      if (!settled) moving = true;
    });
    return moving;
  }

  function placeLabels() {
    const taken: Box[] = [];
    const spots = layout.stations.map(({ x, z }, i): LabelSpot | null => {
      const { left: anchor, top } = camera.onScreen(new Vector3(x, 0, z + LABEL_AHEAD));
      const edge = sizes[i]!.full.width / 2 + 12;
      const left = camera.size.free < NARROW ? Math.max(edge, Math.min(camera.size.free - edge, anchor)) : anchor;
      labels[i]!.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translateX(-50%)`;
      if (i !== visiting) return labels[i]!.hidden ? null : { center: left, top, ...sizes[i]! };
      const half = card.offsetWidth / 2 + 12;
      card.style.setProperty("--left", `${Math.max(half, Math.min(camera.size.free - half, left)).toFixed(1)}px`);
      card.style.setProperty("--top", `${Math.max(12, Math.min(camera.size.height - card.offsetHeight - 12, top)).toFixed(1)}px`);
      return null;
    });
    const invite = hint();
    if (invite) taken.push({ left: invite.offsetLeft, top: invite.offsetTop, width: invite.offsetWidth, height: invite.offsetHeight });
    fitLabels(spots, [hovered, state.current], taken).forEach((fit, i) => (labels[i]!.dataset.fit = fit));
    camera.crop();
  }

  function travel(to: number) {
    const distance = Math.abs(to - train) * world!.length;
    trip = { from: train, to, startedAt: performance.now(), seconds: Math.min(3.4, 0.8 + distance / 26) };
    if (distance > 5 && !isStill()) world!.birds.fly();
    redraw();
  }

  function visit(station: number | null) {
    if (!world) return;
    visiting = station;
    onVisit(station);
    camera.straighten();
    aim();
    travel(world.stops[station ?? state.current]!);
  }

  const setCargo = () => {
    if (state.cargo && state.current < weekCount) world?.setCargo(state.cargo, state.current);
    else world?.setCargo([], 0);
  };

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const beforeSheet = sheet ? sheet.getBoundingClientRect().left - canvas.getBoundingClientRect().left : width;
    // Màn hẹp thì tờ giấy nằm dưới cảnh, mép trái gần sát lề nên không che gì.
    const free = beforeSheet > width / 3 ? beforeSheet : width;
    camera.size = { free, width, height };
    sizes = measureLabels(labels);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    if (columns !== journeyColumns(free, height)) {
      columns = journeyColumns(free, height);
      world?.dispose();
      layout = journeyLayout(weekCount, columns);
      world = new JourneyScene(layout, colors, finalLabel, state.cargo !== null, options.templateId, options.kind ?? 0);
      world.setNight(isNight());
      world.setBuilt(state.done, state.current);
      setCargo();
      hold = null;
      // Lần đầu mở trang, tàu chạy từ ga trước vào ga đang học.
      train = world.stops[Math.max(0, state.current - 1)]!;
      travel(world.stops[visiting ?? state.current]!);
    }
    aim();
    camera.frame(1);
    redraw();
  }

  /** Màn rộng thấy cả lộ trình, màn hẹp chỉ thấy vài ga quanh chỗ tàu đang được kéo tới. */
  function aim() {
    const isNarrow = camera.size.free < NARROW;
    const focus = isNarrow && hold && isHolding("train") ? nearestIndex(world!.stops, hold.want) : (visiting ?? state.current);
    const inView = stationsInView(layout.stations.length, columns, focus, isNarrow);
    const near = visiting !== null && !isNarrow && !isStill() ? layout.stations[visiting]! : null;
    // Màn hẹp: chừa lời mời ở trên, tờ giấy đè mép dưới. Nhãn dài mấy thì cũng rút gọn được nên chỉ tính bề ngang bản gọn.
    const shown = inView.map((index) => sizes[index]!);
    const label = { width: Math.max(...shown.map(({ short }) => short.width)), height: Math.max(...shown.map(({ full }) => full.height)) };
    camera.aim(inView.map((index) => layout.stations[index]!), near, label, { top: 48, bottom: isNarrow ? 24 : 12 });
    labels.forEach((label, i) => (label.hidden = !inView.includes(i) || i === visiting));
  }

  const caster = new Raycaster();
  const floors = { ground: new Plane(new Vector3(0, 1, 0), -0.4), carry: new Plane(new Vector3(0, 1, 0), -CARRY_HEIGHT) };
  function under({ clientX, clientY }: { clientX: number; clientY: number }, floor: keyof typeof floors = "ground"): Vector3 | null {
    const box = canvas.getBoundingClientRect();
    caster.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera.lens);
    return caster.ray.intersectPlane(floors[floor], new Vector3());
  }

  /** Thùng hàng gần con trỏ nhất. Đo bằng px vì trên điện thoại thùng nhỏ hơn đầu ngón tay. */
  function crateNear({ clientX, clientY }: { clientX: number; clientY: number }, reach: number): Picked | null {
    const box = canvas.getBoundingClientRect();
    let best: Picked | null = null;
    let nearest = reach;
    world?.cargo?.meshes.forEach((mesh, index) => {
      const { x, y } = mesh.position.clone().project(camera.lens);
      const distance = Math.hypot(((x + 1) / 2) * box.width + box.left - clientX, ((1 - y) / 2) * box.height + box.top - clientY);
      if (distance < nearest) [best, nearest] = [{ kind: "crate", index }, distance];
    });
    return best;
  }

  function pick(at: { clientX: number; clientY: number }, isTouch: boolean): Picked | null {
    const crate = crateNear(at, isTouch ? 26 : 17);
    if (crate) return crate;
    const ground = under(at);
    const picked = world?.pick(caster, ground, isTouch ? REACH.touch : REACH.mouse) ?? null;
    // Ga ngoài tầm nhìn thì không có nhãn, bấm vào dễ là nhầm.
    return picked?.kind === "station" && labels[picked.index]!.hidden && picked.index !== visiting ? null : picked;
  }

  /** Tên bài hiện ngay trên thùng hàng. */
  function showTag(picked: Picked | null, event?: PointerEvent) {
    tag.hidden = picked?.kind !== "crate";
    if (picked?.kind !== "crate" || !event) return;
    const box = canvas.getBoundingClientRect();
    tag.textContent = world!.cargo!.item(picked.index).title;
    const half = tag.offsetWidth / 2 + 8;
    const left = Math.max(half, Math.min(camera.size.free - half, event.clientX - box.left));
    tag.style.transform = `translate(${left}px, ${Math.max(44, event.clientY - box.top - 26)}px) translate(-50%, -100%)`;
  }

  function onDown(event: PointerEvent) {
    if (!world || event.button !== 0 || hold) return;
    const picked = pick(event, event.pointerType === "touch");
    hold = { picked, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false, want: train };
    canvas.setPointerCapture(event.pointerId);
    showTag(picked, event);
  }

  function onMove(event: PointerEvent) {
    if (!world) return;
    if (!hold) {
      if (event.pointerType === "touch") return;
      const picked = pick(event, false);
      const station = picked?.kind === "station" ? picked.index : -1;
      canvas.style.cursor = "grab";
      showTag(picked, event);
      // Rê chuột mà không vào ga khác thì cảnh không đổi, nên không vẽ lại.
      if (station === hovered) return;
      hovered = station;
      redraw();
      return;
    }
    const [right, down] = [event.clientX - hold.x, event.clientY - hold.y];
    if (!hold.moved) {
      if (Math.hypot(event.clientX - hold.startX, event.clientY - hold.startY) <= DRAG_START) return;
      hold.moved = true;
      canvas.style.cursor = "grabbing";
      onTouch();
    }
    hold.x = event.clientX;
    hold.y = event.clientY;
    const { picked } = hold;
    if (picked === null) camera.turn(right, event.pointerType === "touch" ? 0 : down);
    else if (picked.kind === "train") pullTrain(event);
    else if (picked.kind === "tree") world.grove.bend(picked.key, under(event)!);
    else if (picked.kind === "crate") {
      world.cargo!.hold(picked.index, under(event, "carry")!);
      showTag(picked, event);
    } else {
      const pose = poses[picked.index]!;
      pose.turn += right * 0.02;
      pose.spin = right * 1.1;
    }
    redraw();
  }

  function pullTrain(event: PointerEvent) {
    if (visiting !== null) {
      visiting = null;
      onVisit(null);
    }
    const stops = world!.stops;
    const spot = under(event);
    if (spot) hold!.want = Math.min(stops.at(-1)!, Math.max(stops[0]!, world!.followTrack(spot, hold!.want)));
    hovered = nearestIndex(stops, hold!.want);
    aim();
  }

  function onUp(event: PointerEvent) {
    const ended = hold;
    hold = null;
    canvas.style.cursor = "";
    showTag(null);
    if (!world || !ended) return;
    const { picked, moved } = ended;
    if (picked?.kind === "train" && moved) {
      hovered = -1;
      const station = nearestIndex(world.stops, ended.want);
      visit(station === state.current ? null : station);
    } else if (picked?.kind === "train") cheer();
    else if (picked?.kind === "crate" && moved) drop(picked.index, event);
    else if (picked?.kind === "station" && !moved) visit(picked.index);
    redraw();
  }

  function cheer() {
    hop = isStill() ? 0 : 1;
  }

  /** Thả lên tàu là học xong, thả xuống sân ga là chưa xong. */
  function drop(index: number, event: PointerEvent) {
    const item = world!.cargo!.item(index);
    const ground = under(event);
    // Thùng được cầm cao hơn mặt đất, nên tính cả chỗ thùng lẫn chỗ con trỏ.
    const isOver = [ground, under(event, "carry")].some((spot) => spot && world!.isOnTrain(spot, REACH.touch));
    if (isOver === item.loaded) return;
    state = { ...state, cargo: state.cargo!.map((entry) => (entry.id === item.id ? { ...entry, loaded: isOver } : entry)) };
    setCargo();
    if (isOver) cheer();
    void onLoad(item.id);
  }

  function onCancel() {
    const wasPulling = isHolding("train");
    hold = null;
    hovered = -1;
    showTag(null);
    if (wasPulling) visit(null);
    else redraw();
  }

  const { signal } = abort;
  canvas.addEventListener("pointerdown", onDown, { signal });
  canvas.addEventListener("pointermove", onMove, { signal });
  canvas.addEventListener("pointerup", onUp, { signal });
  canvas.addEventListener("pointercancel", onCancel, { signal });
  canvas.addEventListener("pointerleave", () => { if (!hold) onCancel(); }, { signal });
  // Chạm vào tàu hoặc thùng hàng thì cầm lên; chạm chỗ khác thì trang vẫn cuộn dọc như thường.
  canvas.addEventListener("touchstart", (event) => {
    const kind = event.touches.length === 1 ? pick(event.touches[0]!, true)?.kind : null;
    if (kind === "train" || kind === "crate") event.preventDefault();
  }, { signal, passive: false });

  const appearance = () => {
    world?.setNight(isNight());
    redraw();
  };
  const watching = new MutationObserver(appearance);
  watching.observe(root, { attributeFilter: ["data-theme", "data-motion"] });
  systemDark.addEventListener("change", appearance, { signal });
  reduced.addEventListener("change", redraw, { signal });
  canvas.addEventListener("webglcontextlost", onLost, { signal });
  const resizing = new ResizeObserver(resize);
  resizing.observe(canvas);
  resize();
  // Font chữ về muộn thì nhãn to nhỏ khác đi.
  void document.fonts.ready.then(() => {
    if (!abort.signal.aborted) resize();
  });

  return {
    update(next: JourneyState) {
      const isNewStation = next.current !== state.current;
      state = next;
      world?.setBuilt(next.done, next.current);
      setCargo();
      if (isNewStation) visit(null);
      else redraw();
    },
    goHome: () => visit(null),
    /** Thẻ vừa đổi nội dung nên cao thấp khác đi. */
    placeCard: redraw,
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
