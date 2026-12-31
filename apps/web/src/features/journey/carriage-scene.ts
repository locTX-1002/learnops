import {
  Color,
  ConeGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
} from "three";
import { MeshBuilder } from "./journey-mesh";
import { startStage, type StageScene } from "./stage";

const WINDOWS = [-10.5, -3.5, 3.5, 10.5];
const SCENERY_WIDTH = 90;
/** Mở bài thì tàu còn chạy, rồi chậm dần và dừng hẳn để không làm phân tâm khi đọc. */
const ARRIVE_SECONDS = 5;
const ARRIVE_DISTANCE = 26;

const DAY = { sky: "#b9dbe0", sun: 3.4, ambient: 2.1, lamp: 0.4 };
const NIGHT = { sky: "#101f31", sun: 0.25, ambient: 0.3, lamp: 4 };

export class CarriageScene implements StageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.5, 160);
  private readonly painted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  private readonly lamps = new MeshStandardMaterial({ color: "#fff3da", emissive: "#ffcf87" });
  private readonly sun = new DirectionalLight("#fff1d6");
  private readonly ambient = new HemisphereLight("#ffffff", "#b59a78");
  private readonly scenery = new Group();
  private startedAt = -1;

  constructor(
    private readonly sheet: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.addWall();
    this.addDesk();
    this.addScenery();
    this.sun.position.set(-14, 16, 16);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.06;
    Object.assign(this.sun.shadow.camera, { left: -18, right: 18, top: 14, bottom: -14, near: 1, far: 60 });
    this.scene.add(this.sun, this.ambient, this.scenery);
  }

  setNight(night: boolean) {
    const mood = night ? NIGHT : DAY;
    this.scene.background = new Color(mood.sky);
    this.scene.fog = new Fog(mood.sky, 40, 110);
    this.sun.intensity = mood.sun;
    this.ambient.intensity = mood.ambient;
    this.lamps.emissiveIntensity = mood.lamp;
    // Tờ bài ban đêm màu tối, nên phòng phải tối hơn nữa thì mắt mới ở lại với chữ.
    if (night) this.scene.environmentIntensity = 0.08;
    this.painted.color.set(night ? "#6d7683" : "#ffffff");
  }

  resize(width: number, height: number) {
    const beforeSheet = this.sheet.getBoundingClientRect().left - this.canvas.getBoundingClientRect().left;
    const free = beforeSheet > width / 4 ? beforeSheet : width;
    this.camera.aspect = free / height;
    this.camera.setViewOffset(free, height, 0, 0, width, height);
    // Khung hẹp thì lùi ra cho thấy bàn học, nhưng không lùi quá mép trần và mép sàn.
    this.camera.position.set(0, 4.6, 19 * Math.min(1.35, Math.max(1, 1.2 / this.camera.aspect)));
    this.camera.lookAt(0, 3.3, 0);
  }

  frame(now: number, still: boolean): boolean {
    if (this.startedAt < 0) this.startedAt = now;
    const time = still ? 1 : Math.min(1, (now - this.startedAt) / 1000 / ARRIVE_SECONDS);
    this.scenery.position.x = ARRIVE_DISTANCE * (1 - time) ** 2.4;
    return time < 1;
  }

  private addWall() {
    const mesh = new MeshBuilder();
    const cream = "#efe6d4";
    mesh.box([60, 3.4, 0.4], cream, [0, 1.1, 0]).box([60, 16, 0.4], cream, [0, 14.9, 0]);
    mesh.box([60, 0.14, 0.7], "#a8683f", [0, 2.85, 0.2]).box([60, 0.16, 0.5], "#c9bda4", [0, 6.9, 0.2]);
    mesh.box([60, 0.3, 40], "#7b5a45", [0, -0.7, 18]);
    for (const x of [-21, -14, -7, 0, 7, 14, 21]) mesh.box([1.5, 4.4, 0.4], cream, [x, 4.8, 0]);
    for (const x of WINDOWS) {
      for (const side of [-1, 1]) {
        for (let fold = 0; fold < 4; fold++) {
          mesh.tube(0.17, 0.2, 4, fold % 2 ? "#a81f12" : "#8c190f", [x + side * (2.55 - fold * 0.24), 4.85, 0.42]);
        }
      }
      mesh.tube(0.05, 0.05, 5.6, "#c79a3e", [x, 6.85, 0.45], [0, 0, Math.PI / 2]);
    }
    // Giá hành lý chạy dọc toa.
    mesh.box([60, 0.14, 1.7], "#c79a3e", [0, 8.15, 0.9]);
    for (const x of [-18, -12, -6, 0, 6, 12, 18]) mesh.box([0.14, 0.9, 1.5], "#a8683f", [x, 7.7, 0.8]);
    const bags = ["#1f5e8c", "#a81f12", "#2f6b57", "#e0a92e", "#74462c"];
    bags.concat(bags).forEach((color, i) => {
      const wide = 1.7 + (i % 3) * 0.5;
      const tall = 1.1 + (i % 2) * 0.35;
      const x = -14.2 + i * 3.1;
      mesh.box([wide, tall, 1.1], color, [x, 8.22 + tall / 2, 0.95]);
      mesh.box([0.6, 0.12, 0.2], "#3a2a20", [x, 8.28 + tall, 0.95]);
    });
    this.scene.add(mesh.build(this.painted));
  }

  private addDesk() {
    const mesh = new MeshBuilder();
    const lamps = new MeshBuilder();
    const wood = "#8f5a3a";
    mesh.box([15, 0.28, 3.4], wood, [0, 2.1, 3.4]);
    for (const x of [-6.6, 6.6]) mesh.box([0.5, 2.6, 2.6], "#74462c", [x, 0.8, 3.4]);
    // Máy tính, cốc nước, chồng sách, đèn bàn.
    mesh.box([2.8, 0.1, 1.8], "#c9ced0", [-0.4, 2.3, 3.7]);
    mesh.box([2.8, 1.8, 0.1], "#26343b", [-0.4, 3.2, 2.8], [-0.16, 0, 0]);
    ["#e2a93b", "#7fc8bb", "#f1ece0", "#e2a93b", "#7fc8bb"].forEach((color, row) =>
      mesh.box([0.7 + ((row * 37) % 10) / 8, 0.1, 0.02], color, [-1.1 + (row % 3) * 0.2, 3.72 - row * 0.24, 2.92 + row * 0.035]),
    );
    mesh.tube(0.3, 0.25, 0.62, "#fffdf7", [2.3, 2.55, 3.7]);
    ["#0b5a58", "#e2a93b", "#0d4391"].forEach((color, i) =>
      mesh.box([2 - i * 0.2, 0.28, 1.4], color, [-4.4, 2.4 + i * 0.29, 3.4], [0, i * 0.14, 0]),
    );
    mesh.tube(0.5, 0.55, 0.12, "#26343b", [4.7, 2.3, 3.3]).tube(0.06, 0.06, 1.9, "#26343b", [4.7, 3.2, 3.3]);
    mesh.tube(0.32, 0.72, 0.6, "#a81f12", [4.7, 4.2, 3.3]);
    lamps.ball(0.24, "#fff3da", [4.7, 3.92, 3.3]);
    for (const x of [-3.6, 3.6]) {
      mesh.box([3, 2.9, 0.7], "#a81f12", [x, 1.6, 7.6]).box([3.2, 0.7, 2.2], "#8c190f", [x, 0.3, 6.6]);
      mesh.box([1.7, 0.8, 0.1], "#f1ece0", [x, 2.5, 8]);
    }
    this.scene.add(mesh.build(this.painted), lamps.build(this.lamps));
  }

  private addScenery() {
    const mesh = new MeshBuilder();
    mesh.box([SCENERY_WIDTH * 2, 0.4, 90], "#8fb25c", [0, -1, -48]);
    for (let i = 0; i < 9; i++) {
      mesh.add(new IcosahedronGeometry(9, 2), i % 2 ? "#7fa356" : "#9db865", [-70 + i * 18, -3, -48], [0, 0, 0], [1.6, 0.8, 1]);
    }
    for (let i = 0; i < 46; i++) {
      const x = -SCENERY_WIDTH + ((i * 41) % (SCENERY_WIDTH * 2));
      const z = -7 - ((i * 17) % 26);
      const size = 1.2 + ((i * 7) % 5) / 5;
      mesh.tube(0.2, 0.26, 2 * size, "#6b4a38", [x, 0, z]);
      if (i % 3 === 0) mesh.add(new ConeGeometry(1.6 * size, 5 * size, 10), "#4d7f4f", [x, 3 * size, z]);
      else mesh.add(new IcosahedronGeometry(1.7 * size, 2), i % 5 === 0 ? "#d98f3d" : "#6d9a4a", [x, 2.6 * size, z]);
    }
    const scenery = mesh.build(this.painted);
    scenery.castShadow = false;
    this.scenery.add(scenery);
  }
}

export function startCarriage(canvas: HTMLCanvasElement, sheet: HTMLElement, onLost: () => void) {
  return startStage(canvas, new CarriageScene(sheet, canvas), onLost);
}
