import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Raycaster,
  type Scene,
} from "three";
import { weekAt, weekSpot, WIDE, LONG, type RouteWeek } from "./route-layout";

/** Đổi khổ vẽ ra điểm ảnh thật. */
const SCALE = 0.8;
const SECONDS = 2;
const TEXT_WIDTH = 640;
const FLOOR = "#10191c";

/** Bề ngang và chiều dài luồng đèn trên sàn, theo đơn vị của cảnh. */
export const ROUTE_SIZE = { wide: 10, long: 13.6 };

/** Vùng tối quanh luồng đèn, để chữ sáng đọc được cả ban ngày. */
function shadeTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  context.filter = "blur(7px)";
  context.fillStyle = "#04090b";
  context.beginPath();
  context.moveTo(92, 8);
  context.lineTo(164, 8);
  context.lineTo(248, 246);
  context.lineTo(8, 246);
  context.fill();
  return new CanvasTexture(canvas);
}

/** Lộ trình cả khóa do đèn tàu chiếu xuống sàn ga. Các tuần sáng lên lần lượt từ mũi tàu ra xa. */
export class YardRoute {
  /** Số tuần đã sáng. */
  lit = 0;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: CanvasTexture;
  private readonly light: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly shade: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private weeks: readonly RouteWeek[] = [];
  private progress = 0;
  private pointed = -1;
  private chosen = -1;
  private isStale = true;

  constructor(scene: Scene) {
    this.canvas.width = WIDE * SCALE;
    this.canvas.height = LONG * SCALE;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    const shared = { transparent: true, depthWrite: false, toneMapped: false, fog: false };
    const { wide, long } = ROUTE_SIZE;
    this.shade = new Mesh(
      new PlaneGeometry(wide * 1.16, long * 1.08),
      new MeshBasicMaterial({ ...shared, map: shadeTexture() }),
    );
    this.light = new Mesh(
      new PlaneGeometry(wide, long),
      new MeshBasicMaterial({ ...shared, map: this.texture }),
    );
    [this.shade, this.light].forEach((plane, i) => {
      plane.rotation.x = -Math.PI / 2;
      plane.renderOrder = 2 + i;
      plane.visible = false;
      scene.add(plane);
    });
  }

  /** Chiếu lại từ đầu lộ trình của tàu có mũi ở `nose`. */
  show(weeks: readonly RouteWeek[], x: number, nose: number) {
    this.weeks = weeks;
    this.progress = 0;
    this.lit = 0;
    this.pointed = -1;
    this.isStale = true;
    this.shade.position.set(x, 0.6, nose + ROUTE_SIZE.long / 2);
    this.light.position.set(x, 0.63, nose + ROUTE_SIZE.long / 2);
  }

  /** Tuần đang được chỉ chuột. */
  point(week: number) {
    if (week === this.pointed) return;
    this.pointed = week;
    this.isStale = true;
  }

  /** Tuần đang mở danh sách bài. */
  choose(week: number) {
    if (week === this.chosen) return;
    this.chosen = week;
    this.isStale = true;
  }

  /** Tuần nằm trên tia nhìn, hoặc -1. */
  pick(ray: Raycaster): number {
    if (!this.light.visible) return -1;
    const uv = ray.intersectObject(this.light)[0]?.uv;
    const week = uv ? weekAt(uv.x, 1 - uv.y, this.weeks.length) : -1;
    return week < this.lit ? week : -1;
  }

  /** `strength` 0 đến 1 là độ tối của nhà ga. Trả true khi đèn còn đang chiếu dần. */
  frame(seconds: number, strength: number, still: boolean): boolean {
    this.light.visible = this.shade.visible = strength > 0.05 && this.weeks.length > 0;
    if (!this.light.visible) return false;
    if (this.progress < 1 && (still || strength > 0.45)) {
      this.progress = still ? 1 : Math.min(1, this.progress + seconds / SECONDS);
      this.isStale = true;
    }
    if (this.isStale) this.draw();
    this.light.material.opacity = strength;
    this.shade.material.opacity = 0.74 * Math.min(1, this.progress * 3) * strength;
    return this.progress < 1;
  }

  private draw() {
    this.isStale = false;
    const context = this.canvas.getContext("2d")!;
    const count = this.weeks.length;
    const open = Math.min(1, this.progress * 3);
    context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    context.globalAlpha = 1;
    context.clearRect(0, 0, WIDE, LONG);
    const glow = context.createLinearGradient(0, 0, 0, LONG);
    glow.addColorStop(0, `rgba(255,226,160,${0.42 * open})`);
    glow.addColorStop(0.25, `rgba(255,214,140,${0.2 * open})`);
    glow.addColorStop(1, "rgba(255,205,120,0.03)");
    context.fillStyle = glow;
    context.beginPath();
    context.moveTo(430, 0);
    context.lineTo(670, 0);
    context.lineTo(550 + 540 * open, LONG);
    context.lineTo(550 - 540 * open, LONG);
    context.fill();
    // Tuần đầu sáng ngay khi đèn vừa loe hết, tuần cuối sáng đúng lúc đèn dừng.
    const reach = Math.max(0, (this.progress - 0.12) / 0.88) * count;
    this.lit = this.progress === 1 ? count : Math.floor(reach);
    this.drawRail(context, reach, 34, "rgba(255,196,110,0.28)");
    this.drawRail(context, reach, 11, "#ffe2a6");
    this.weeks.forEach((week, index) => {
      this.drawWeek(context, week, index, Math.min(1, Math.max(0, (reach - index) * 2.2)));
    });
    this.texture.needsUpdate = true;
  }

  /** Đường ray sáng uốn qua từng tuần, đèn tới đâu vẽ tới đó. */
  private drawRail(context: CanvasRenderingContext2D, reach: number, thickness: number, color: string) {
    context.strokeStyle = color;
    context.lineWidth = thickness;
    context.lineCap = "round";
    context.beginPath();
    let from = { x: WIDE / 2, y: 0 };
    context.moveTo(from.x, from.y);
    for (let i = 0; i < this.weeks.length && i < reach; i++) {
      const to = weekSpot(i, this.weeks.length);
      const part = Math.min(1, reach - i);
      for (let step = 1; step <= 16; step++) {
        const at = (step / 16) * part;
        // Làm mềm theo chiều ngang để đường cong ôm vào từng tuần.
        const across = at * at * (3 - 2 * at);
        context.lineTo(from.x + (to.x - from.x) * across, from.y + (to.y - from.y) * at);
      }
      from = to;
    }
    context.stroke();
  }

  private drawWeek(context: CanvasRenderingContext2D, { name, state }: RouteWeek, index: number, shown: number) {
    if (shown === 0) return;
    const { x, y } = weekSpot(index, this.weeks.length);
    const isMarked = index === this.pointed || index === this.chosen;
    const isCurrent = state === "current";
    const side = index % 2 ? -1 : 1;
    context.globalAlpha = shown;
    context.textBaseline = "middle";
    if (isMarked) {
      context.fillStyle = "rgba(255,226,160,0.3)";
      context.beginPath();
      context.roundRect(side > 0 ? x - 64 : x - 716, y - 54, 780, 108, 54);
      context.fill();
    }
    context.fillStyle = state === "done" ? "#ffd27a" : isCurrent ? "#fff7e0" : FLOOR;
    context.strokeStyle = "#ffe9bb";
    context.lineWidth = 9;
    context.beginPath();
    context.arc(x, y, (isCurrent ? 46 : 38) * (1.7 - 0.7 * shown), 0, 7);
    context.fill();
    context.stroke();

    const font = (size: number) => `700 ${size}px "Barlow Condensed", "Be Vietnam Pro", sans-serif`;
    context.font = font(isCurrent ? 62 : 54);
    context.textAlign = "center";
    context.fillStyle = state === "todo" ? "#ffe9bb" : "#1a1206";
    context.fillText(String(index + 1), x, y + 3);

    const left = x + side * 72;
    context.font = font(isCurrent ? 80 : 68);
    context.textAlign = side > 0 ? "left" : "right";
    // Viền tối tách chữ khỏi đường ray sáng chạy phía sau.
    context.strokeStyle = FLOOR;
    context.lineWidth = 16;
    context.lineJoin = "round";
    context.strokeText(name, left, y + 3, TEXT_WIDTH);
    context.fillStyle = isCurrent || isMarked ? "#fff" : "#ffe7b8";
    context.fillText(name, left, y + 3, TEXT_WIDTH);
    if (isCurrent) this.drawTrain(context, x, y - 76);
    context.globalAlpha = 1;
  }

  /** Tàu nhỏ đỗ ở tuần đang học. */
  private drawTrain(context: CanvasRenderingContext2D, x: number, y: number) {
    context.fillStyle = "#fff7e0";
    context.beginPath();
    context.roundRect(x - 60, y - 20, 120, 38, [8, 30, 8, 8]);
    context.fill();
    context.fillStyle = "#5b3a08";
    for (const left of [-48, -22, 4]) context.fillRect(x + left, y - 11, 16, 13);
  }
}
