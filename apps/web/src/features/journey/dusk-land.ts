import {
  BackSide,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MirroredRepeatWrapping,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import skyImage from "./yard-sky.webp";

/** Ánh chiều dùng chung cho các cảnh 3D nhỏ, cùng giờ với sân ga và phim trang giới thiệu. */
export const DUSK = { fog: "#8f86b0", sun: "#ffd2a8", sky: "#a9b2ec", bounce: "#5a4a48" } as const;

const FIELDS = ["#4f8a3f", "#3c7442", "#a9b6dc", "#63994a", "#457f48", "#c2b3cf", "#76a350", "#b9a25c"];
const TILE = 1024;

/** Ruộng nhìn từ trên: thửa lúa có luống, thửa nước phản trời, bờ đất viền nét mực. */
function fieldTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TILE;
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#6b5140";
  pen.fillRect(0, 0, TILE, TILE);
  const rows = 6;
  const tall = TILE / rows;
  for (let row = 0; row < rows; row++) {
    const columns = 3 + (row % 2);
    const wide = TILE / columns;
    for (let column = 0; column < columns; column++) {
      const pick = (row * 3 + column * 5) % FIELDS.length;
      const color = FIELDS[pick]!;
      const [x, y, w, h] = [column * wide + 7, row * tall + 7, wide - 14, tall - 14];
      pen.beginPath();
      pen.roundRect(x, y, w, h, 16);
      pen.fillStyle = color;
      pen.fill();
      pen.save();
      pen.clip();
      if (pick === 2 || pick === 5) {
        // Ruộng nước: vệt mây hồng nằm ngang.
        pen.fillStyle = "rgba(255,214,206,0.55)";
        for (let k = 0; k < 3; k++) {
          pen.beginPath();
          pen.ellipse(x + w * (0.25 + k * 0.27), y + h * (0.3 + (k % 2) * 0.35), w * 0.18, h * 0.09, 0, 0, Math.PI * 2);
          pen.fill();
        }
      } else {
        pen.strokeStyle = "rgba(22,48,34,0.3)";
        pen.lineWidth = 4;
        for (let line = y + 14; line < y + h; line += 17) {
          pen.beginPath();
          pen.moveTo(x, line);
          pen.lineTo(x + w, line);
          pen.stroke();
        }
      }
      pen.restore();
      pen.strokeStyle = "#2a1c33";
      pen.lineWidth = 4;
      pen.stroke();
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = MirroredRepeatWrapping;
  map.repeat.set(5, 5);
  map.anisotropy = 8;
  return map;
}

/** Đồng ruộng và dải trời núi bao quanh một cảnh nhỏ. `onReady` gọi khi ảnh trời tải xong để vẽ lại. */
export function buildDuskLand(y: number, onReady: () => void): { group: Group; dispose: () => void } {
  const group = new Group();
  const map = fieldTexture();
  const land = new Mesh(new PlaneGeometry(190, 190), new MeshStandardMaterial({ map, roughness: 1 }));
  land.rotation.x = -Math.PI / 2;
  land.position.set(4, y, -30);
  land.receiveShadow = true;

  const paint = new MeshBasicMaterial({ side: BackSide, fog: false });
  const sky = new Mesh(new CylinderGeometry(100, 100, 46, 40, 1, true, Math.PI * 0.6, Math.PI * 0.8), paint);
  sky.position.y = 20;
  sky.visible = false;
  group.add(land, sky);

  let isGone = false;
  new TextureLoader().load(skyImage.src, (loaded) => {
    if (isGone) return loaded.dispose();
    loaded.colorSpace = SRGBColorSpace;
    loaded.wrapS = MirroredRepeatWrapping;
    loaded.repeat.set(2, 1);
    paint.map = loaded;
    paint.needsUpdate = true;
    sky.visible = true;
    onReady();
  });
  return {
    group,
    dispose() {
      isGone = true;
      map.dispose();
      paint.map?.dispose();
      for (const mesh of [land, sky]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
