import { Group } from "three";
import { buildCommuterEmu } from "./train/faces/commuter-emu";
import { buildExpress70s } from "./train/faces/express-70s";
import { buildFreightDiesel } from "./train/faces/freight-diesel";
import { buildHighspeedStreamliner } from "./train/faces/highspeed-streamliner";
import { buildInspectionCar } from "./train/faces/inspection-car";
import { buildLocalRailcar } from "./train/faces/local-railcar";
import { buildFlatbedCar } from "./train/parts";
import type { HeadlightRig, TrainCar, TrainColors, TrainDetail, TrainKind } from "./train/types";

export type { HeadlightRig, TrainCar, TrainColors, TrainDetail, TrainKind };

/** Tàu trên bản đồ hành trình nhỏ hơn tàu ở sân ga (tỉ lệ 1). */
const MAP_SCALE = 0.27;
const FLATBED_LEN = 17.8;

/** Toa chở hàng đứng ngay sau đầu tàu, gần sân ga nhất. */
export const CARGO_CAR = 1;

const BUILDERS: readonly ((colors: TrainColors, scale: number, texSize: number, detail: TrainDetail) => TrainCar[])[] = [
  buildExpress70s,
  buildFreightDiesel,
  buildInspectionCar,
  buildCommuterEmu,
  buildHighspeedStreamliner,
  buildLocalRailcar,
];

/**
 * Cửa vào duy nhất để dựng cả sáu đoàn tàu LearnOps.
 * - `kind`: 0 Fullstack .NET (tốc hành 70s), 1 DevOps (diesel chở container), 2 AI Engineer (đo kiểm ray),
 *           3 Tiếng Anh (ngoại ô), 4 Tiếng Trung (cao tốc), 5 Tiếng Nhật (tàu địa phương 2 toa).
 * - Gốc tọa độ nằm giữa từng toa để đoàn tàu bám mượt theo đường cong.
 */
export function buildTrain(
  colors: TrainColors,
  scale = MAP_SCALE,
  textureSize = 256,
  hasFlatbed = false,
  kind = 0,
  detail: TrainDetail = "full",
): TrainCar[] {
  const safeKind = ((Math.trunc(kind) % BUILDERS.length) + BUILDERS.length) % BUILDERS.length;
  const cars = BUILDERS[safeKind]!(colors, scale, textureSize, detail);

  if (hasFlatbed && cars.length > CARGO_CAR) {
    const group = new Group();
    group.add(buildFlatbedCar(colors, FLATBED_LEN, detail));
    group.scale.setScalar(scale);
    cars[CARGO_CAR] = { group, length: FLATBED_LEN * scale };
  }

  return cars;
}
