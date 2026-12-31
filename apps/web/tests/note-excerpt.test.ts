import { expect, test } from "vitest";
import { plainExcerpt } from "@/features/notes/note-list";

test("đoạn trích ghi chú bỏ ký hiệu định dạng, giữ nguyên chữ", () => {
  expect(plainExcerpt("## Ghi nhớ Một **đơn hàng** thuộc về `user_id`")).toBe("Ghi nhớ Một đơn hàng thuộc về user_id");
  expect(plainExcerpt("- 200: xong - 404: [không thấy](https://a.b)")).toBe("200: xong 404: không thấy");
  expect(plainExcerpt("a*b và C# và 3-2")).toBe("a*b và C# và 3-2");
});
