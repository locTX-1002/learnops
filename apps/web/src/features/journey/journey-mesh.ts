import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Triple = readonly [number, number, number];

/** Mỗi mặt một hướng sáng, để mái và chóp có cạnh rõ. */
function faceted(geometry: BufferGeometry): BufferGeometry {
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Vật càng nhỏ càng ít cạnh: từ xa không ai thấy ống 3 cm có 20 cạnh, nhưng máy vẫn phải vẽ đủ. */
const sidesFor = (radius: number) => (radius < 0.08 ? 6 : radius < 0.2 ? 10 : radius < 0.6 ? 14 : 20);

/** Gom nhiều khối nhỏ thành một hình có màu theo đỉnh, để cả cảnh chỉ tốn vài lượt vẽ. */
export class MeshBuilder {
  private readonly parts: BufferGeometry[] = [];

  add(geometry: BufferGeometry, color: string, at: Triple, turn: Triple = [0, 0, 0], scale: Triple = [1, 1, 1]): this {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    part.deleteAttribute("uv");
    const placement = new Matrix4().compose(
      new Vector3(...at),
      new Quaternion().setFromEuler(new Euler(...turn)),
      new Vector3(...scale),
    );
    part.applyMatrix4(placement);
    const { r, g, b } = new Color(color);
    const count = part.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
    part.setAttribute("color", new Float32BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }

  box(size: Triple, color: string, at: Triple, turn?: Triple): this {
    return this.add(new BoxGeometry(...size), color, at, turn);
  }

  /** Khối bo cạnh, để cạnh bắt sáng thay vì sắc như giấy gấp. */
  block(size: Triple, color: string, at: Triple, turn?: Triple): this {
    if (Math.min(...size) < 0.16) return this.box(size, color, at, turn);
    return this.add(new RoundedBoxGeometry(...size, 1, 0.05), color, at, turn);
  }

  /** Mái dốc hai bên, sống mái chạy theo chiều ngang. `at` là giữa đáy mái. */
  gable([wide, high, deep]: Triple, color: string, [x, y, z]: Triple): this {
    const roof = new CylinderGeometry(1, 1, wide, 3, 1);
    roof.rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
    roof.computeBoundingBox();
    const { min, max } = roof.boundingBox!;
    roof.translate(0, -min.y, -(min.z + max.z) / 2);
    return this.add(faceted(roof), color, [x, y, z], [0, 0, 0], [1, high / (max.y - min.y), deep / (max.z - min.z)]);
  }

  /** Chóp nhọn, `at` là tâm. Bốn cạnh thì `reach` là nửa bề ngang và các mặt quay vuông góc với cảnh. */
  spire(reach: number, height: number, sides: number, color: string, at: Triple): this {
    const isSquare = sides === 4;
    const cone = new ConeGeometry(isSquare ? reach * Math.SQRT2 : reach, height, sides);
    if (isSquare) cone.rotateY(Math.PI / 4);
    return this.add(sides > 8 ? cone : faceted(cone), color, at);
  }

  /** Nửa quả cầu, `at` là giữa đáy. */
  dome(radius: number, color: string, at: Triple): this {
    return this.add(new SphereGeometry(radius, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2), color, at);
  }

  tube(top: number, bottom: number, height: number, color: string, at: Triple, turn?: Triple): this {
    return this.add(new CylinderGeometry(top, bottom, height, sidesFor(Math.max(top, bottom))), color, at, turn);
  }

  ball(radius: number, color: string, at: Triple): this {
    return this.add(new SphereGeometry(radius, sidesFor(radius), Math.max(4, Math.round(sidesFor(radius) * 0.6))), color, at);
  }

  arch(radius: number, thickness: number, color: string, at: Triple): this {
    return this.add(new TorusGeometry(radius, thickness, thickness < 0.08 ? 6 : 10, 22, Math.PI), color, at);
  }

  geometry(): BufferGeometry {
    const geometry = mergeGeometries(this.parts);
    this.parts.forEach((part) => part.dispose());
    return geometry;
  }

  build(material: Material): Mesh {
    const geometry = this.geometry();
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}
