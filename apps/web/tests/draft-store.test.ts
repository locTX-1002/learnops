import { expect, it } from "vitest";
import { DRAFT_MAX_AGE_MS, isFresh } from "@/features/drafts/draft-store";

it("nháp đúng 7 ngày còn dùng được, quá một mili giây thì bỏ (BR-43)", () => {
  const draft = { userId: "u", key: "note:n1", content: "", version: 1, savedAt: 0 };
  expect(isFresh(draft, DRAFT_MAX_AGE_MS)).toBe(true);
  expect(isFresh(draft, DRAFT_MAX_AGE_MS + 1)).toBe(false);
});
