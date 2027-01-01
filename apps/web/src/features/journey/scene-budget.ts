interface DeviceHints {
  /** Số nhân CPU và RAM (GB). Safari và Firefox không cho biết đủ, khi đó coi như máy khỏe. */
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
}

/** Cảnh 3D chỉ để trang trí, nên máy yếu, mạng chậm hoặc đang tiết kiệm dữ liệu thì bỏ. */
export function isWeakDevice({ hardwareConcurrency = 8, deviceMemory = 8, connection }: DeviceHints): boolean {
  const slowNetwork = connection?.effectiveType !== undefined && connection.effectiveType !== "4g";
  return hardwareConcurrency <= 2 || deviceMemory <= 2 || connection?.saveData === true || slowNetwork;
}

/** Thử WebGL trước khi tải: máy không có GPU thì khỏi tốn 140 KB cho three.js. */
export function canAffordScene(): boolean {
  if (isWeakDevice(navigator as DeviceHints)) return false;
  const context = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}

/** Trang tải xong và luồng chính rảnh. Safari chưa có requestIdleCallback nên chờ một nhịp ngắn. */
export function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    const wait = () =>
      "requestIdleCallback" in window ? requestIdleCallback(() => resolve(), { timeout: 2_000 }) : setTimeout(resolve, 300);
    if (document.readyState === "complete") wait();
    else addEventListener("load", wait, { once: true });
  });
}
