import { describe, expect, it } from "vitest";
import { isWeakDevice } from "@/features/journey/scene-budget";

describe("isWeakDevice", () => {
  it.each([
    ["máy 2 nhân", { hardwareConcurrency: 2 }],
    ["RAM 2 GB", { deviceMemory: 2 }],
    ["đang tiết kiệm dữ liệu", { connection: { saveData: true, effectiveType: "4g" } }],
    ["mạng 3G", { connection: { effectiveType: "3g" } }],
  ])("%s: bỏ cảnh 3D", (_, hints) => expect(isWeakDevice(hints)).toBe(true));

  it.each([
    ["trình duyệt không cho biết gì", {}],
    ["máy 4 nhân, 4 GB, mạng 4G", { hardwareConcurrency: 4, deviceMemory: 4, connection: { effectiveType: "4g" } }],
  ])("%s: vẫn có dây", (_, hints) => expect(isWeakDevice(hints)).toBe(false));
});
