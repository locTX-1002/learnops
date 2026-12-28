import { InstancedMesh, Matrix4, Object3D, Quaternion, Vector3 } from "three";

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  size: number;
}

interface Tree {
  mesh: InstancedMesh;
  index: number;
  spot: TreeSpot;
  lift: number;
  lean: Vector3;
  push: Vector3;
}

const MOST_LEAN = 0.75;
const UP = new Vector3(0, 1, 0);

/** Cây nắm nghiêng được, buông ra thì bật lại vài nhịp. */
export class Grove {
  private readonly leaning = new Map<string, Tree>();
  private readonly helper = new Object3D();

  constructor(private readonly kinds: { mesh: InstancedMesh; spots: TreeSpot[]; lift: number }[]) {}

  get meshes(): InstancedMesh[] {
    return this.kinds.map(({ mesh }) => mesh);
  }

  grab(mesh: Object3D, index: number): string {
    const kind = this.kinds.findIndex((entry) => entry.mesh === mesh);
    const key = `${kind}-${index}`;
    if (!this.leaning.has(key)) {
      const { mesh: trees, spots, lift } = this.kinds[kind]!;
      this.leaning.set(key, { mesh: trees, index, spot: spots[index]!, lift, lean: new Vector3(), push: new Vector3() });
    }
    return key;
  }

  /** Ngả ngọn cây về phía con trỏ. */
  bend(key: string, to: Vector3) {
    const tree = this.leaning.get(key);
    if (!tree) return;
    tree.lean.set(to.x - tree.spot.x, 0, to.z - tree.spot.z).multiplyScalar(0.3).clampLength(0, MOST_LEAN);
    tree.push.set(0, 0, 0);
  }

  frame(seconds: number, held: string | null, still: boolean): boolean {
    for (const [key, tree] of this.leaning) {
      if (key !== held) {
        tree.push.addScaledVector(tree.lean, -170 * seconds).multiplyScalar(Math.exp(-seconds * 3.4));
        tree.lean.addScaledVector(tree.push, seconds);
        if (still || tree.lean.length() + tree.push.length() * 0.1 < 0.01) {
          tree.lean.set(0, 0, 0);
          this.leaning.delete(key);
        }
      }
      this.draw(tree);
    }
    return [...this.leaning.keys()].some((key) => key !== held);
  }

  private draw({ mesh, index, spot, lift, lean }: Tree) {
    const angle = lean.length();
    const axis = angle > 0 ? new Vector3(lean.z, 0, -lean.x).normalize() : UP;
    const turn = new Quaternion().setFromAxisAngle(axis, angle);
    const top = new Vector3(0, lift * spot.size, 0).applyQuaternion(turn);
    this.helper.matrix = new Matrix4().compose(top.add(new Vector3(spot.x, spot.y, spot.z)), turn, new Vector3(spot.size, spot.size, spot.size));
    mesh.setMatrixAt(index, this.helper.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
}
