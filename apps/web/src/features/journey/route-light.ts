import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, type Vector3 } from "three";

/** Mặt cắt ngang của vệt sáng: giữa ray sáng nhất, hai mép tắt hẳn. */
const ACROSS = [
  { offset: -2.6, power: 0 },
  { offset: -0.9, power: 0.5 },
  { offset: 0, power: 1 },
  { offset: 0.9, power: 0.5 },
  { offset: 2.6, power: 0 },
] as const;
const WARM = new Color("#ffc861");
/** Độ sáng còn lại tới tận ga cuối, để nhìn ra cả lộ trình. */
const FAR = 0.2;
/** Quãng đường (mét) mà đèn pha giảm còn khoảng một phần ba. */
const REACH = 13;

/** Đèn đầu tàu rọi dọc đường ray từ chỗ tàu đứng tới ga cuối; đoạn đã đi thì tối. */
export class RouteLight {
  readonly mesh: Mesh;
  private readonly colors: BufferAttribute;

  constructor(
    private readonly samples: readonly Vector3[],
    private readonly length: number,
  ) {
    const positions: number[] = [];
    const index: number[] = [];
    samples.forEach((point, i) => {
      const before = samples[Math.max(0, i - 1)]!;
      const after = samples[Math.min(samples.length - 1, i + 1)]!;
      const [dx, dz] = [after.x - before.x, after.z - before.z];
      const size = Math.hypot(dx, dz) || 1;
      for (const { offset } of ACROSS) positions.push(point.x - (dz / size) * offset, 0.42, point.z + (dx / size) * offset);
      if (i === 0) return;
      for (let k = 0; k < ACROSS.length - 1; k++) {
        const [a, b] = [(i - 1) * ACROSS.length + k, i * ACROSS.length + k];
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    });
    this.colors = new BufferAttribute(new Float32Array(positions.length), 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute("color", this.colors);
    geometry.setIndex(index);
    this.mesh = new Mesh(
      geometry,
      new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: 2, fog: false }),
    );
    this.mesh.renderOrder = 1;
  }

  /** `nose` là vị trí mũi tàu trên đường ray, 0 đến 1. */
  shineFrom(nose: number) {
    const last = this.samples.length - 1;
    for (let i = 0; i <= last; i++) {
      const ahead = (i / last - nose) * this.length;
      const strength = ahead < 0 ? 0 : Math.min(1, ahead / 0.8) * (FAR + (1 - FAR) * Math.exp(-ahead / REACH));
      ACROSS.forEach(({ power }, k) => {
        const light = strength * power;
        this.colors.setXYZ(i * ACROSS.length + k, WARM.r * light, WARM.g * light, WARM.b * light);
      });
    }
    this.colors.needsUpdate = true;
  }
}
