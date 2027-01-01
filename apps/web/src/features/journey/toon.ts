import { BackSide, BufferGeometry, Color, DataTexture, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat, type Texture } from "three";

/** Ba nấc sáng như tô màu phim hoạt hình: mặt khuất, mặt nghiêng, mặt nắng. */
function steps(): DataTexture {
  const map = new DataTexture(new Uint8Array([46, 46, 150, 255, 255]), 5, 1, RedFormat);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}

export function toonMaterial(map: Texture | null = null): MeshToonMaterial {
  return new MeshToonMaterial({ vertexColors: true, gradientMap: steps(), map });
}

const INK = "#1c2a44";

/** Nét viền mực: vẽ lại hình to hơn một chút theo hướng ra ngoài, chỉ lấy mặt sau. */
export function inkOutline(source: BufferGeometry, width = 0.045): Mesh {
  const position = source.getAttribute("position");
  const normal = source.getAttribute("normal");
  const corners = new Map<string, [number, number, number]>();
  const keys: string[] = [];
  // Khối hộp có ba đỉnh trùng chỗ ở mỗi góc, mỗi đỉnh một hướng. Cộng lại thì nét viền không hở ở góc.
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 200)},${Math.round(position.getY(i) * 200)},${Math.round(position.getZ(i) * 200)}`;
    keys.push(key);
    const sum = corners.get(key) ?? [0, 0, 0];
    sum[0] += normal.getX(i);
    sum[1] += normal.getY(i);
    sum[2] += normal.getZ(i);
    corners.set(key, sum);
  }
  const moved = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = corners.get(keys[i]!)!;
    const size = width / (Math.hypot(x, y, z) || 1);
    moved.set([position.getX(i) + x * size, position.getY(i) + y * size, position.getZ(i) + z * size], i * 3);
  }
  const shell = new BufferGeometry();
  shell.setAttribute("position", new Float32BufferAttribute(moved, 3));
  return new Mesh(shell, new MeshBasicMaterial({ color: new Color(INK), side: BackSide }));
}
