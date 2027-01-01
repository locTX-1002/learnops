// Bốn sợi dây sống suốt các trang công khai: mỗi trang chỉ là một thế dây khác nên chuyển trang luôn liền mạch.
// Đơn vị thế giới = 1 px màn hình ở mặt z = 0, để dây bám đúng vị trí phần tử HTML.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { clamp, lerp, POINTS, Pose, smooth } from "./rope-math";

const RING = 14;
const RING_COS = Float64Array.from({ length: RING + 1 }, (_, j) => Math.cos((j / RING) * Math.PI * 2));
const RING_SIN = Float64Array.from({ length: RING + 1 }, (_, j) => Math.sin((j / RING) * Math.PI * 2));
const FONT_PX = 64;
const FONT_SCALE = 1.22;
const STATION_COUNT = 12;
const CAR_COUNT = 12;

/** Vật nằm trên dây: at là vị trí theo chỉ số điểm, để vật nhích theo khi dây bị con trỏ gạt. */
export interface OnRope {
  rope: number;
  at: number;
}

export interface Station {
  on?: OnRope;
  x: number;
  y: number;
  z: number;
  pitch: number;
  turn: number;
  size: number;
  label: string;
  shell: Color;
  face: Color;
}

/** Một toa tàu. along là hướng chạy, up là hướng rời mặt ray; hai vectơ đơn vị vuông góc nhau. */
export interface Car {
  on: OnRope;
  position: Vector3;
  along: Vector3;
  up: Vector3;
  size: number;
  body: Color;
  glass: Color;
}

export interface Backdrop {
  pitch: number;
  turn: number;
  depth: number;
  x: number;
  y: number;
}

export interface Frame {
  pose: (target: Pose, rope: number) => void;
  backdrop: Backdrop;
  stations: Station[];
  cars: Car[];
  textOpacity: number;
  radius: number;
  interactive: boolean;
}

function textTexture(sentence: string) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `600 ${FONT_PX}px "JetBrains Mono", monospace`;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(sentence).width);
  canvas.height = Math.round(((Math.PI * 2) / FONT_SCALE) * FONT_PX);
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = font;
  context.fillStyle = "#fff";
  context.textBaseline = "middle";
  context.fillText(sentence, 0, canvas.height * 0.25);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 8;
  return { texture, length: (canvas.width / FONT_PX) * FONT_SCALE };
}

class Rope {
  readonly mesh: Mesh;
  readonly offset = new Float32Array(POINTS * 2);
  readonly velocity = new Float32Array(POINTS * 2);
  readonly uniforms = {
    uText: { value: new Color() },
    uTextOpacity: { value: 1 },
    uHover: { value: 0 },
  };
  hover = 0;
  private readonly geometry = new BufferGeometry();
  private readonly material: MeshStandardMaterial;
  private readonly path = new Float32Array(POINTS * 3);
  private readonly textLength: number;

  constructor(sentence: string) {
    const vertices = POINTS * (RING + 1);
    const attributes = { position: 3, normal: 3, color: 3, uv: 2 };
    for (const [name, size] of Object.entries(attributes)) {
      this.geometry.setAttribute(name, new BufferAttribute(new Float32Array(vertices * size), size));
    }
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      for (let j = 0; j < RING; j++) {
        const a = i * (RING + 1) + j;
        const b = a + RING + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    this.geometry.setIndex(index);

    const { texture, length } = textTexture(sentence);
    this.textLength = length;
    this.material = new MeshStandardMaterial({ map: texture, vertexColors: true, roughness: 0.5 });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader =
        "uniform vec3 uText; uniform float uTextOpacity; uniform float uHover;\n" +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            "vec3 ropeBase = mix( vColor.rgb, mix( vColor.rgb, vec3(1.0), 0.14 ), uHover ); diffuseColor.rgb = mix( ropeBase, uText, texture2D( map, vMapUv ).r * clamp(uTextOpacity + uHover * 0.25, 0.0, 1.0) );",
          )
          .replace("#include <color_fragment>", "");
    };
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Dựng ống quanh đường tâm. Mặt có chữ luôn quay về phía người xem. */
  build(pose: Pose, baseRadius: number) {
    const position = this.geometry.getAttribute("position").array as Float32Array;
    const normal = this.geometry.getAttribute("normal").array as Float32Array;
    const color = this.geometry.getAttribute("color").array as Float32Array;
    const uv = this.geometry.getAttribute("uv").array as Float32Array;
    const path = this.path;
    path.set(pose.position);
    for (let i = 0; i < POINTS; i++) {
      path[i * 3]! += this.offset[i * 2]!;
      path[i * 3 + 1]! += this.offset[i * 2 + 1]!;
    }
    const step = (k: number) =>
      Math.hypot(path[k]! - path[k - 3]!, path[k + 1]! - path[k - 2]!, path[k + 2]! - path[k - 1]!);
    let length = 0;
    for (let i = 1; i < POINTS; i++) length += step(i * 3);

    const repeat = this.textLength * baseRadius;
    let travelled = 0;
    let previousX = 0;
    let previousY = 1;
    let out = 0;
    let outUv = 0;
    for (let i = 0; i < POINTS; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(POINTS - 1, i + 1) * 3;
      const k = i * 3;
      let tx = path[b]! - path[a]!;
      let ty = path[b + 1]! - path[a + 1]!;
      let tz = path[b + 2]! - path[a + 2]!;
      const tangent = Math.hypot(tx, ty, tz) || 1;
      tx /= tangent;
      ty /= tangent;
      tz /= tangent;
      // Cộng một phần hướng cũ để ống không xoắn gãy khi dây chĩa thẳng vào mắt.
      let sx = -ty + previousX * 0.12;
      let sy = tx + previousY * 0.12;
      const along = sx * tx + sy * ty;
      sx -= along * tx;
      sy -= along * ty;
      let sz = -along * tz;
      const side = Math.hypot(sx, sy, sz) || 1;
      sx /= side;
      sy /= side;
      sz /= side;
      previousX = sx;
      previousY = sy;
      const nx = ty * sz - tz * sy;
      const ny = tz * sx - tx * sz;
      const nz = tx * sy - ty * sx;
      if (i) travelled += step(k);
      const radius = pose.radius[i]!;
      const u = (travelled - length / 2) / repeat;
      for (let j = 0; j <= RING; j++) {
        // Chạy hơn 15.000 lần mỗi khung hình, nên viết thẳng từng trục thay vì tạo mảng tạm.
        const c = RING_COS[j]!;
        const s = RING_SIN[j]!;
        const dx = sx * c + nx * s;
        const dy = sy * c + ny * s;
        const dz = sz * c + nz * s;
        position[out] = path[k]! + dx * radius;
        position[out + 1] = path[k + 1]! + dy * radius;
        position[out + 2] = path[k + 2]! + dz * radius;
        normal[out] = dx;
        normal[out + 1] = dy;
        normal[out + 2] = dz;
        color[out] = pose.color[k]!;
        color[out + 1] = pose.color[k + 1]!;
        color[out + 2] = pose.color[k + 2]!;
        out += 3;
        uv[outUv++] = u;
        uv[outUv++] = 1 - j / RING;
      }
    }
    for (const name of ["position", "normal", "color", "uv"]) {
      this.geometry.getAttribute(name).needsUpdate = true;
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}

class StationMesh {
  readonly group = new Group();
  readonly shell = new MeshStandardMaterial({ roughness: 0.5 });
  readonly face = new MeshStandardMaterial({ roughness: 0.7 });
  label = "";
  scale = 0;
  /** Đang thu nhỏ để nhường chỗ cho cảnh mới. */
  closing = false;

  constructor(
    rimGeometry: CylinderGeometry,
    plateGeometry: CylinderGeometry,
    plateSideMaterial: MeshStandardMaterial,
  ) {
    const rim = new Mesh(rimGeometry, this.shell);
    const plate = new Mesh(plateGeometry, [
      plateSideMaterial,
      this.face,
      plateSideMaterial,
    ]);
    for (const mesh of [rim, plate]) {
      mesh.rotation.x = Math.PI / 2;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.visible = false;
  }

  dispose() {
    this.shell.dispose();
    this.face.dispose();
  }
}

class CarMesh {
  readonly group = new Group();
  readonly body = new MeshStandardMaterial({ roughness: 0.35 });
  readonly glass = new MeshStandardMaterial({ roughness: 0.2 });
  scale = 0;

  constructor(bodyGeometry: CapsuleGeometry, glassGeometry: CapsuleGeometry) {
    const body = new Mesh(bodyGeometry, this.body);
    const glass = new Mesh(glassGeometry, this.glass);
    body.rotation.z = glass.rotation.z = Math.PI / 2;
    glass.position.z = 0.46;
    body.castShadow = true;
    this.group.add(body, glass);
    this.group.visible = false;
  }

  dispose() {
    this.body.dispose();
    this.glass.dispose();
  }
}

export class RopeEngine {
  width = 0;
  height = 0;
  canvasHeight = 0;
  readonly pointer = { x: -9e3, y: -9e3, dx: 0, dy: 0 };
  readonly lean = { x: 0, y: 0, targetX: 0, targetY: 0 };
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 10, 20000);
  private readonly sun = new DirectionalLight(0xffffff, 2.5);
  private readonly wallMaterial = new ShadowMaterial({ opacity: 0.16 });
  private readonly wall = new Mesh(new PlaneGeometry(9000, 9000), this.wallMaterial);
  private readonly stationRimGeometry = new CylinderGeometry(1, 1, 0.46, 40);
  private readonly stationPlateGeometry = new CylinderGeometry(0.74, 0.74, 0.5, 40);
  private readonly stationPlateSideMaterial = new MeshStandardMaterial();
  private readonly carBodyGeometry = new CapsuleGeometry(0.72, 1.5, 8, 20);
  private readonly carGlassGeometry = new CapsuleGeometry(0.36, 1.3, 6, 16);
  private readonly ropes: Rope[];
  private readonly shown: Pose[];
  private readonly from: Pose[];
  private readonly target: Pose[];
  private readonly stations: StationMesh[];
  private readonly cars: CarMesh[];
  private readonly labels = new Map<string, CanvasTexture>();
  private readonly scratch = new Vector3();
  private readonly basis = new Matrix4();
  private backdrop: Backdrop = { pitch: 0, turn: 0, depth: -120, x: 0, y: 0 };
  private backdropFrom: Backdrop = { ...this.backdrop };
  private progress = 1;
  private textOpacity = 1;
  private distance = 1;
  private pixelRatio = Math.min(devicePixelRatio, 1.75);

  constructor(canvas: HTMLCanvasElement, sentences: readonly string[]) {
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      // Máy phải vẽ 3D bằng CPU sẽ ì cả trang, form cũng khó gõ: thà dùng bản tĩnh.
      failIfMajorPerformanceCaveat: true,
      powerPreference: "low-power",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    // Hỏi lỗi shader buộc trang đứng chờ card đồ họa biên dịch xong; chỉ cần khi phát triển.
    this.renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 5;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 1.5;
    this.stations = Array.from(
      { length: STATION_COUNT },
      () => new StationMesh(this.stationRimGeometry, this.stationPlateGeometry, this.stationPlateSideMaterial),
    );
    this.cars = Array.from(
      { length: CAR_COUNT },
      () => new CarMesh(this.carBodyGeometry, this.carGlassGeometry),
    );
    this.wall.receiveShadow = true;
    this.scene.add(
      this.sun,
      this.sun.target,
      new HemisphereLight(0xffffff, 0xb9c4d8, 1.75),
      this.wall,
      ...this.cars.map((car) => car.group),
      ...this.stations.map((station) => station.group),
    );
    this.ropes = sentences.map((sentence) => new Rope(sentence));
    this.ropes.forEach((rope) => this.scene.add(rope.mesh));
    this.shown = sentences.map(() => new Pose());
    this.from = sentences.map(() => new Pose());
    this.target = sentences.map(() => new Pose());
  }

  /** Biên dịch shader ở nền trước khung hình đầu tiên, để trang không khựng. */
  async prepare() {
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  /** Khung nhìn luôn theo màn hình, nên đổi chiều cao canvas không làm hình nhảy. */
  resize(width: number, height: number, canvasHeight = height) {
    this.width = width;
    this.height = height;
    this.canvasHeight = canvasHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, canvasHeight, false);
    this.renderer.domElement.style.height = `${canvasHeight}px`;
    this.distance = height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.aspect = width / height;
    this.camera.near = this.distance * 0.2;
    this.camera.far = this.distance * 4;
    this.camera.setViewOffset(width, height, 0, 0, width, canvasHeight);
    this.camera.updateProjectionMatrix();
    const shadow = this.sun.shadow.camera;
    const centerY = (height - canvasHeight) / 2;
    const reach = Math.max(width, canvasHeight) * 0.8;
    this.sun.position.set(-width * 0.22, centerY + height * 0.75, this.distance * 0.75);
    this.sun.target.position.set(0, centerY, 0);
    shadow.left = shadow.bottom = -reach;
    shadow.right = shadow.top = reach;
    shadow.near = 10;
    shadow.far = this.distance * 3;
    shadow.updateProjectionMatrix();
  }

  /** Máy yếu: hạ độ nét trước, tắt bóng đổ sau. Trả về false khi không còn gì để hạ. */
  degrade() {
    if (this.pixelRatio > 1) {
      this.pixelRatio = 1;
      this.resize(this.width, this.height, this.canvasHeight);
    } else if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.enabled = false;
      this.wall.visible = false;
    } else {
      return false;
    }
    return true;
  }

  setColors(text: Color[], shadowOpacity: number) {
    this.ropes.forEach((rope, i) => rope.uniforms.uText.value.copy(text[i]!));
    this.wallMaterial.opacity = shadowOpacity;
  }

  // Tọa độ trang (gốc trên trái) sang thế giới.
  worldX(x: number) {
    return x - this.width / 2;
  }
  worldY(y: number) {
    return this.height / 2 - y;
  }

  /** Điểm thế giới sang px trên màn hình, để đặt nhãn HTML. */
  project(x: number, y: number, z: number) {
    const v = this.scratch.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    const k = this.distance / -v.z;
    return [this.width / 2 + v.x * k, this.height / 2 - v.y * k] as const;
  }

  /** Lấy thế đang hiện làm điểm xuất phát; gọi giữa chừng vẫn mượt vì không giả định đã tới đích. */
  beginTransition(instant: boolean) {
    this.shown.forEach((pose, i) => this.from[i]!.copy(pose));
    this.backdropFrom = { ...this.backdrop };
    this.progress = instant ? 1 : 0;
    this.stations.forEach((station) => (station.closing = true));
  }

  /** seconds = 0 nghĩa là nhảy thẳng tới thế mới. Trả về true nếu còn chuyển động. */
  render(frame: Frame, dt: number, seconds: number) {
    const animate = seconds > 0;
    let moving = false;
    if (this.progress < 1) {
      this.progress = animate ? Math.min(1, this.progress + dt / seconds) : 1;
      moving = true;
    }
    this.ropes.forEach((_, rope) => this.blend(frame, rope));
    moving = this.swing(frame.interactive) || moving;

    this.textOpacity += (frame.textOpacity - this.textOpacity) * (animate ? 0.16 : 1);
    if (Math.abs(frame.textOpacity - this.textOpacity) > 0.01) moving = true;
    this.ropes.forEach((rope, i) => {
      rope.uniforms.uTextOpacity.value = this.textOpacity;
      rope.uniforms.uHover.value = rope.hover;
      rope.build(this.shown[i]!, frame.radius);
    });

    this.placeBackdrop(frame.backdrop);
    const ready = this.progress > 0.78;
    moving = this.placeStations(ready ? frame.stations : [], animate) || moving;
    moving = this.placeCars(ready ? frame.cars : [], animate) || moving;
    moving = this.moveCamera(frame.interactive) || moving;
    this.renderer.render(this.scene, this.camera);
    return moving;
  }

  dispose() {
    this.ropes.forEach((rope) => rope.dispose());
    this.stations.forEach((station) => station.dispose());
    this.cars.forEach((car) => car.dispose());
    this.stationRimGeometry.dispose();
    this.stationPlateGeometry.dispose();
    this.stationPlateSideMaterial.dispose();
    this.carBodyGeometry.dispose();
    this.carGlassGeometry.dispose();
    this.wall.geometry.dispose();
    this.wallMaterial.dispose();
    this.labels.forEach((texture) => texture.dispose());
    this.renderer.dispose();
    // Trả ngữ cảnh đồ họa ngay, nếu không vào ra trang nhiều lần sẽ chạm trần của trình duyệt.
    this.renderer.forceContextLoss();
  }

  private blend(frame: Frame, rope: number) {
    const shown = this.shown[rope]!;
    const from = this.from[rope]!;
    const target = this.target[rope]!;
    frame.pose(target, rope);
    if (this.progress >= 1) {
      shown.copy(target);
      return;
    }
    for (let i = 0; i < POINTS; i++) {
      // Sóng chạy dọc dây: đầu này tới nơi trước, đầu kia theo sau; mỗi sợi lệch nhau một nhịp.
      const u = rope % 2 ? 1 - i / (POINTS - 1) : i / (POINTS - 1);
      const local = clamp(this.progress * 1.42 - u * 0.3 - rope * 0.04);
      const t = smooth((1 - (1 - local) ** 3) * 0.55 + local * 0.45);
      for (let axis = 0; axis < 3; axis++) {
        const j = i * 3 + axis;
        shown.position[j] = lerp(from.position[j]!, target.position[j]!, t);
        shown.color[j] = lerp(from.color[j]!, target.color[j]!, t);
      }
      shown.position[i * 3 + 2]! += Math.sin(Math.PI * t) * frame.radius * 5 * (1 + rope * 0.5);
      shown.radius[i] = lerp(from.radius[i]!, target.radius[i]!, t);
    }
  }

  /** Dây rung và dạt nhẹ khi con trỏ lại gần hoặc gạt qua, rồi bật về chỗ cũ bằng lò xo giảm chấn. */
  private swing(active: boolean) {
    const pointer = this.pointer;
    if (!active) pointer.dx = pointer.dy = 0;
    let moving = false;
    let closestRope = -1;
    let closestDistSq = 150 * 150;

    if (active && pointer.x > -8e3) {
      this.ropes.forEach((rope, r) => {
        const position = this.shown[r]!.position;
        for (let i = 0; i < POINTS; i += 2) {
          const dx = position[i * 3]! + rope.offset[i * 2]! - pointer.x;
          const dy = position[i * 3 + 1]! + rope.offset[i * 2 + 1]! - pointer.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < closestDistSq) {
            closestDistSq = dSq;
            closestRope = r;
          }
        }
      });
    }

    this.ropes.forEach((rope, r) => {
      const hoverTarget = active && r === closestRope ? 1 : 0;
      rope.hover += (hoverTarget - rope.hover) * 0.14;
      if (Math.abs(hoverTarget - rope.hover) > 0.01) moving = true;

      const position = this.shown[r]!.position;
      const repelRadius = 155;
      const repelRadiusSq = repelRadius * repelRadius;
      for (let i = 0; i < POINTS; i++) {
        const x = position[i * 3]! + rope.offset[i * 2]! - pointer.x;
        const y = position[i * 3 + 1]! + rope.offset[i * 2 + 1]! - pointer.y;
        const distSq = x * x + y * y;
        const force = Math.exp(-distSq / 5200) * 0.18;
        let rx = 0;
        let ry = 0;
        if (active && distSq > 1 && distSq < repelRadiusSq) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / repelRadius;
          const repel = falloff * falloff * 1.45;
          rx = (x / dist) * repel;
          ry = (y / dist) * repel;
        }
        for (let axis = 0; axis < 2; axis++) {
          const j = i * 2 + axis;
          const push = (axis ? pointer.dy : pointer.dx) * force + (axis ? ry : rx);
          rope.velocity[j] = (rope.velocity[j]! + push - rope.offset[j]! * 0.075) * 0.86;
          rope.offset[j]! += rope.velocity[j]!;
          if (Math.abs(rope.velocity[j]!) > 0.03 || Math.abs(rope.offset[j]!) > 0.06) moving = true;
        }
      }
    });
    pointer.dx *= 0.8;
    pointer.dy *= 0.8;
    return moving;
  }

  private placeBackdrop(target: Backdrop) {
    const t = smooth(this.progress);
    const from = this.backdropFrom;
    this.backdrop = {
      pitch: lerp(from.pitch, target.pitch, t),
      turn: lerp(from.turn, target.turn, t),
      depth: lerp(from.depth, target.depth, t),
      x: lerp(from.x, target.x, t),
      y: lerp(from.y, target.y, t),
    };
    const { pitch, turn, depth, x, y } = this.backdrop;
    this.wall.rotation.set(pitch, 0, turn, "XYZ");
    this.wall.position.set(x, y, 0).add(this.scratch.set(0, 0, depth).applyEuler(this.wall.rotation));
  }

  private placeStations(stations: Station[], animate: boolean) {
    let moving = false;
    this.stations.forEach((mesh, i) => {
      if (mesh.closing && (mesh.scale < 0.5 || !animate)) mesh.closing = false;
      const station = mesh.closing ? undefined : stations[i];
      const size = station?.size ?? 0;
      mesh.scale += (size - mesh.scale) * (animate ? 0.2 : 1);
      if (Math.abs(size - mesh.scale) > 0.2) moving = true;
      mesh.group.visible = mesh.scale > 0.6;
      if (!mesh.group.visible) return;
      mesh.group.scale.setScalar(mesh.scale);
      if (!station) return;
      mesh.group.position.set(station.x, station.y, station.z);
      if (station.on) this.followSwing(mesh.group.position, station.on);
      mesh.group.rotation.set(station.pitch, 0, station.turn);
      mesh.shell.color.copy(station.shell);
      mesh.face.color.copy(station.face);
      if (mesh.label !== station.label || !mesh.face.map) {
        mesh.label = station.label;
        mesh.face.map = this.labelTexture(station.label);
        mesh.face.needsUpdate = true;
      }
    });
    return moving;
  }

  private placeCars(cars: Car[], animate: boolean) {
    let moving = false;
    this.cars.forEach((mesh, i) => {
      const car = cars[i];
      mesh.group.visible = car !== undefined;
      if (!car) {
        mesh.scale = 0;
        return;
      }
      mesh.scale = lerp(mesh.scale, car.size, animate ? 0.2 : 1);
      if (Math.abs(mesh.scale - car.size) > 0.2) moving = true;
      const side = this.scratch.crossVectors(car.up, car.along);
      mesh.group.quaternion.setFromRotationMatrix(this.basis.makeBasis(car.along, side, car.up));
      mesh.group.position.copy(car.position);
      this.followSwing(mesh.group.position, car.on);
      mesh.group.scale.setScalar(mesh.scale);
      mesh.body.color.copy(car.body);
      mesh.glass.color.copy(car.glass);
    });
    return moving;
  }

  private followSwing(position: Vector3, { rope, at }: OnRope) {
    const offset = this.ropes[rope]!.offset;
    const i = Math.round(at) * 2;
    position.x += offset[i]!;
    position.y += offset[i + 1]!;
  }

  /** Nghiêng máy ảnh theo con trỏ rất ít, đủ thấy chiều sâu. */
  private moveCamera(active: boolean) {
    const lean = this.lean;
    const targetX = active ? lean.targetX : 0;
    const targetY = active ? lean.targetY : 0;
    lean.x += (targetX - lean.x) * 0.07;
    lean.y += (targetY - lean.y) * 0.07;
    this.camera.position.set(lean.x * this.distance * 0.13, lean.y * this.distance * 0.09, this.distance);
    this.camera.lookAt(0, 0, 0);
    return Math.abs(targetX - lean.x) + Math.abs(targetY - lean.y) > 0.004;
  }

  private labelTexture(label: string) {
    const cached = this.labels.get(label);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = "#17123a";
    context.font = '800 74px "Be Vietnam Pro", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, 64, 70);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    texture.center.set(0.5, 0.5);
    texture.rotation = Math.PI / 2;
    this.labels.set(label, texture);
    return texture;
  }
}
