import { expect, it } from "vitest";
import { OPEN_AI_ROUTES } from "@/server/ai-stream-gateway";

// BFF chỉ mở đường API thật sự có, để không chuyển tiếp yêu cầu vào chỗ trống.
it("cổng AI chỉ mở route có ở API", () => {
  expect([...OPEN_AI_ROUTES].sort()).toEqual(["chat/stream", "roadmap/from-text"]);
});
