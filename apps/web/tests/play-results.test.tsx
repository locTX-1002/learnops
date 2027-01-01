import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { CiDominoResults } from "@/features/play/ci-domino-game";
import { SentenceSwitchyardResults } from "@/features/play/sentence-switchyard-game";
import { CI_DOMINO_ITEMS, SWITCHYARD_ITEMS } from "@/features/play/six-games-data";

// FR-11: đang xem tiếng Anh thì bảng kết quả không được hiện tiếng Việt hay mã nội bộ.
vi.mock("@/features/preferences/preferences-provider", () => ({
  usePreferences: () => ({ locale: "en", t: (key: string) => key }),
}));

test("kết quả Sentence Switchyard theo ngôn ngữ đang chọn", () => {
  const item = SWITCHYARD_ITEMS[0];
  const html = renderToStaticMarkup(createElement(SentenceSwitchyardResults, { results: [{ key: item.key, misses: 0 }] }));
  expect(html).toContain(item.meaning.en);
  expect(html).not.toContain(item.meaning.vi);
});

test("kết quả CI Domino hiện đề bài thay cho mã màn", () => {
  const item = CI_DOMINO_ITEMS[0];
  const html = renderToStaticMarkup(createElement(CiDominoResults, { results: [{ key: item.key, misses: 1 }] }));
  expect(html).toContain(item.prompt.en);
  expect(html).not.toContain(item.key);
});
