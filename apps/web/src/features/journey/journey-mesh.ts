import {
  BoxGeometry,
  BufferGeometry,
  Color,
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
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Triple = readonly [number, number, number];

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

  tube(top: number, bottom: number, height: number, color: string, at: Triple, turn?: Triple): this {
    return this.add(new CylinderGeometry(top, bottom, height, 20), color, at, turn);
  }

  ball(radius: number, color: string, at: Triple): this {
    return this.add(new SphereGeometry(radius, 14, 10), color, at);
  }

  arch(radius: number, thickness: number, color: string, at: Triple): this {
    return this.add(new TorusGeometry(radius, thickness, 10, 26, Math.PI), color, at);
  }

  build(material: Material): Mesh {
    const geometry = mergeGeometries(this.parts);
    this.parts.forEach((part) => part.dispose());
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}
