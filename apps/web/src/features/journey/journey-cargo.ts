import { Vector3, type Material, type Mesh, type Object3D, type Scene } from "three";
import type { GroundPoint } from "./journey-layout";
import { MeshBuilder } from "./journey-mesh";

export interface CargoItem {
  id: string;
  title: string;
  loaded: boolean;
}

interface Crate {
  item: CargoItem;
  mesh: Mesh;
  /** Còn cách chỗ của nó bao xa. Buông tay thì co dần về 0. */
  away: Vector3;
}

const SIZE = 1.6;
/** Vừa một toa. Tuần dài hơn thì bài chưa xong được ưu tiên, phần còn lại tích ở danh sách. */
const MOST = 9;
const COLORS = ["#d98f3d", "#4f8fb0", "#c65a43", "#7d9c4b"];

/** Mỗi bài của tuần đang học là một thùng hàng: chưa xong thì ở sân ga, xong thì nằm trên toa. */
export class Cargo {
  private crates: Crate[] = [];
  private station: GroundPoint = { x: 0, z: 0 };

  constructor(
    private readonly scene: Scene,
    private readonly material: Material,
    private readonly wagon: Object3D,
  ) {}

  get meshes(): Mesh[] {
    return this.crates.map(({ mesh }) => mesh);
  }

  set(items: readonly CargoItem[], station: GroundPoint) {
    const shown = items.length <= MOST ? items : [...items].sort((a, b) => Number(a.loaded) - Number(b.loaded)).slice(0, MOST);
    const known = new Map(this.crates.map((crate) => [crate.item.id, crate]));
    this.crates = shown.map((item, index) => {
      const crate = known.get(item.id) ?? { item, mesh: this.build(index), away: new Vector3() };
      const wasKnown = known.delete(item.id);
      const before = crate.mesh.position.clone();
      crate.item = item;
      if (wasKnown) crate.away.copy(before).sub(this.place(crate, index, station));
      return crate;
    });
    for (const { mesh } of known.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.station = station;
  }

  item(index: number): CargoItem {
    return this.crates[index]!.item;
  }

  /** Thùng đang cầm trên tay đi theo con trỏ. */
  hold(index: number, at: Vector3) {
    const crate = this.crates[index]!;
    crate.away.copy(at).sub(this.place(crate, index, this.station));
  }

  /** Trả true khi còn thùng đang về chỗ. */
  frame(seconds: number, held: number): boolean {
    let moving = false;
    this.crates.forEach((crate, index) => {
      if (index !== held) {
        crate.away.multiplyScalar(Math.exp(-seconds * 9));
        if (crate.away.lengthSq() < 1e-4) crate.away.set(0, 0, 0);
        else moving = true;
      }
      crate.mesh.position.copy(this.place(crate, index, this.station)).add(crate.away);
      crate.mesh.rotation.y = crate.item.loaded ? this.wagon.rotation.y : 0;
    });
    return moving;
  }

  private place(crate: Crate, index: number, { x, z }: GroundPoint): Vector3 {
    if (crate.item.loaded) {
      const along = ((index % 3) - 1) * (SIZE + 0.02);
      const [sin, cos] = [Math.sin(this.wagon.rotation.y), Math.cos(this.wagon.rotation.y)];
      const { x: wx, y: wy, z: wz } = this.wagon.position;
      return new Vector3(wx + along * sin, wy + 0.42 + SIZE / 2 + Math.floor(index / 3) * SIZE, wz + along * cos);
    }
    return new Vector3(x - 0.7 + (index % 3) * (SIZE + 0.2), 0.33 + SIZE / 2 + Math.floor(index / 3) * SIZE, z - 1.9);
  }

  private build(index: number): Mesh {
    const mesh = new MeshBuilder();
    const half = SIZE / 2;
    mesh.box([SIZE * 0.94, SIZE * 0.94, SIZE * 0.94], COLORS[index % COLORS.length]!, [0, 0, 0]);
    for (const side of [-1, 1]) {
      mesh.box([SIZE, SIZE, 0.16], "#f4ead4", [0, 0, side * (half - 0.08)]);
      mesh.box([SIZE * 0.66, SIZE * 0.66, 0.18], COLORS[index % COLORS.length]!, [0, 0, side * (half - 0.08)]);
      mesh.box([0.2, SIZE * 1.01, SIZE * 1.01], "#f4ead4", [side * SIZE * 0.24, 0, 0]);
    }
    const crate = mesh.build(this.material);
    this.scene.add(crate);
    return crate;
  }
}
