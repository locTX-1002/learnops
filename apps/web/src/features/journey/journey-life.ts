import { BufferGeometry, Float32BufferAttribute, DoubleSide, Group, Mesh, MeshBasicMaterial, Sprite, SpriteMaterial, type Scene, type Vector3 } from "three";
import { puffTexture } from "./puff-texture";

const PUFFS = 28;
const PUFF_SECONDS = 1.5;
const BIRDS = 7;
const FLIGHT_SECONDS = 9;

/** Khói tàu: mỗi cụm nằm lại chỗ nó được thả rồi bay lên và tan. */
export class Smoke {
  private readonly puffs: { sprite: Sprite; age: number; size: number }[];
  private next = 0;

  constructor(scene: Scene) {
    const map = puffTexture();
    this.puffs = Array.from({ length: PUFFS }, () => {
      const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, opacity: 0, depthWrite: false }));
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, age: PUFF_SECONDS, size: 1 };
    });
  }

  release(at: Vector3, size: number) {
    const puff = this.puffs[this.next]!;
    this.next = (this.next + 1) % PUFFS;
    puff.age = 0;
    puff.size = size;
    puff.sprite.position.copy(at);
  }

  /** Trả true khi còn khói trên màn hình. */
  frame(seconds: number): boolean {
    let alive = false;
    for (const puff of this.puffs) {
      puff.age += seconds;
      const life = puff.age / PUFF_SECONDS;
      puff.sprite.visible = life < 1;
      if (life >= 1) continue;
      alive = true;
      puff.sprite.position.y += seconds * 1.6;
      puff.sprite.scale.setScalar(puff.size * (0.7 + life * 1.8));
      puff.sprite.material.opacity = 0.8 * (1 - life);
    }
    return alive;
  }
}

/** Đàn chim bay ngang mỗi khi tàu khởi hành. */
export class Birds {
  private readonly flock = new Group();
  private time = FLIGHT_SECONDS;

  constructor(scene: Scene, private readonly reach: number) {
    const geometry = new BufferGeometry();
    // Hai tam giác chung sống lưng; vỗ cánh bằng cách co giãn theo chiều cao.
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0.16, 0, 0, -0.1, 0.62, 0.3, -0.22, 0, 0, 0.16, -0.62, 0.3, -0.22, 0, 0, -0.1], 3));
    const material = new MeshBasicMaterial({ color: "#33464c", side: DoubleSide });
    for (let i = 0; i < BIRDS; i++) {
      const bird = new Mesh(geometry, material);
      const rank = Math.ceil(i / 2);
      bird.position.set((i % 2 ? 1 : -1) * rank * 1.3, rank * 0.12, -rank * 1.1);
      this.flock.add(bird);
    }
    this.flock.rotation.y = Math.PI / 2 - 0.25;
    this.flock.visible = false;
    scene.add(this.flock);
  }

  fly() {
    if (this.time >= FLIGHT_SECONDS) this.time = 0;
  }

  frame(seconds: number): boolean {
    this.time += seconds;
    const way = this.time / FLIGHT_SECONDS;
    this.flock.visible = way < 1;
    if (way >= 1) return false;
    const x = (way * 2 - 1) * this.reach;
    this.flock.position.set(x, 9, 6 + x * 0.25);
    this.flock.children.forEach((bird, i) => (bird.scale.y = Math.cos(this.time * 9 + i)));
    return true;
  }
}
