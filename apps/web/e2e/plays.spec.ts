import type { Page } from "@playwright/test";
import { BUG_HUNT_CASES } from "../src/features/bug-hunt/bug-hunt-data";
import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

interface Saved {
  id: string;
  body: { results: { key: string; misses: number }[]; track: number[] };
}

/** Bài có màn chơi "Kẻ đường ray"; máy chủ giả nhớ các lượt đã lưu và lần đổi trạng thái. */
async function openLesson(page: Page, extra: object = {}, failures = 0) {
  const server = { plays: [] as Saved[], patches: [] as object[], failures };
  const item = {
    id: "i1", weekId: "w1", roadmapId: "r1", title: "Bốn thanh và thanh nhẹ", descriptionMd: "Bài giảng về thanh điệu.", resourceUrl: null,
    status: "todo", version: 1, notes: [], errorLogs: [], playKey: "tone-track", lastPlay: null, ...extra,
  };
  await fakeSession(page);
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({ json: { id: "r1", title: "Tiếng Trung", structureVersion: 1, percent: 0, doneCount: 0, totalCount: 1, weeks: [] } }),
  );
  await page.route("**/bff/api/items/i1", (route) => {
    if (route.request().method() === "PATCH") {
      const change = route.request().postDataJSON() as object;
      server.patches.push(change);
      Object.assign(item, change, { version: item.version + 1 });
    }
    return route.fulfill({ json: item });
  });
  await page.route("**/bff/api/items/i1/plays/*", (route) => {
    server.plays.push({ id: route.request().url().split("/").pop()!, body: route.request().postDataJSON() as Saved["body"] });
    return server.failures-- > 0 ? route.abort() : route.fulfill({ json: {} });
  });
  await page.goto("/items/i1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(item.title);
  return server;
}

const scene = (page: Page) => page.getByRole("img", { name: "Đoàn tàu đứng trước khe núi cần kẻ đường ray" });
const drawing = (page: Page) => expect(scene(page)).toHaveAttribute("data-mode", "draw", { timeout: 15_000 });

async function pullLever(page: Page) {
  const slider = page.getByRole("slider", { name: "Cần khởi hành" });
  await slider.scrollIntoViewIfNeeded();
  const lever = (await slider.boundingBox())!;
  const x = lever.x + lever.width / 2;
  await page.mouse.move(x, lever.y + lever.height - 28);
  await page.mouse.down();
  await page.mouse.move(x, lever.y + 20, { steps: 6 });
  await page.mouse.up();
}

/** Kẻ nét qua các điểm [x từ 0 đến 1, bậc 1 đến 5]. */
async function draw(page: Page, points: [number, number][]) {
  await drawing(page);
  await scene(page).scrollIntoViewIfNeeded();
  // Máy quay còn trượt nhẹ khi vừa tới khe; đếm theo khung hình đã vẽ, vì máy bận thì hai lần đọc theo giờ có thể trúng cùng một khung.
  const gap = await scene(page).evaluate(
    (canvas) =>
      new Promise<string>((done) => {
        let [last, same] = ["", 0];
        const look = () => {
          const now = canvas.dataset.gap ?? "";
          same = now === last ? same + 1 : 0;
          last = now;
          if (now && same >= 5) done(now);
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  const [left, right, ground, level] = gap.split(" ").map(Number);
  const box = (await scene(page).boundingBox())!;
  const at = ([x, height]: [number, number]) => [box.x + left + (right - left) * x, box.y + ground - (height - 1) * level] as const;
  await page.mouse.move(...at(points[0]));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 8 });
  await page.mouse.up();
}

test("kẻ đường ray bằng tay: nét ngắn được nhắc, nhầm thanh thì vật khác ra đón, đúng thì lên tàu", async ({ page }) => {
  await openLesson(page);
  // Màn chơi nằm trên bài giảng.
  const play = page.getByRole("region", { name: "Màn chơi: Kẻ đường ray" });
  expect((await play.boundingBox())!.y).toBeLessThan((await page.getByText("Bài giảng về thanh điệu.").boundingBox())!.y);
  await pullLever(page);
  await drawing(page);
  await expect(play).toContainText("妈 nghĩa là mẹ");
  await draw(page, [[0.1, 4], [0.3, 4]]);
  await expect(play.getByRole("status")).toHaveText("Nét ngắn quá. Bạn kéo từ mép trái sang tận mép phải nhé.");
  await draw(page, [[0.05, 5], [0.95, 1]]);
  await expect(play.getByRole("status")).toHaveText("Bạn vừa gọi mà, nên ông hay mắng ra đón. Muốn gọi mā, nét phải ngang ở trên cao.", { timeout: 15_000 });
  await draw(page, [[0.05, 4.7], [0.95, 4.7]]);
  await expect(play.getByRole("status")).toHaveText("Đúng rồi! Bạn gọi mā, mẹ lên tàu.", { timeout: 15_000 });
});

test("chỉ dùng bàn phím và tắt chuyển động: chơi hết chuyến, mất mạng thì thử lại cùng mã lượt, rồi xong bài", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const server = await openLesson(page, {}, 1);
  await page.getByRole("slider", { name: "Cần khởi hành" }).press("Enter");
  const pick = page.getByRole("button", { name: "Chọn hình" });
  await expect(pick).toBeFocused();
  await pick.press("Enter");
  await drawing(page);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  // Khe đầu chọn nhầm thanh 4, nên cuối chuyến hỏi lại thanh 1.
  await page.keyboard.press("4");
  await expect(page.getByText("Bạn vừa gọi mà")).toBeVisible();
  for (const tone of [1, 2, 3, 4, 5, 3, 2, 4, 1]) {
    await drawing(page);
    await page.keyboard.press(String(tone));
    await expect(page.getByText("Đúng rồi!")).toBeVisible();
    await expect(scene(page)).not.toHaveAttribute("data-mode", "board");
  }

  await expect(page.getByRole("heading", { name: "Tàu đã tới ga Pinyin" })).toBeFocused();
  await expect(page.getByText("Bạn nên xem lại: mā (mẹ).")).toBeVisible();
  await expect(page.getByText("Chưa lưu được kết quả lượt này.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Chưa lưu được kết quả lượt này.")).toBeHidden();
  expect(server.plays).toHaveLength(2);
  expect(server.plays[1]).toEqual(server.plays[0]);
  expect(server.plays[0].body.results).toEqual([1, 2, 3, 4, 5].map((tone) => ({ key: `ma${tone}`, misses: tone === 1 ? 1 : 0 })));
  expect(server.plays[0].body.track).toHaveLength(9 * 21);

  // Chơi xong không tự tích bài (BR-61); bấm "Xong bài" mới tích.
  expect(server.patches).toEqual([]);
  const finish = page.getByRole("button", { name: "Xong bài" });
  // Nút từng bị ép còn cao bằng một dòng chữ.
  expect((await finish.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  await finish.click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  expect(server.patches).toEqual([expect.objectContaining({ status: "done" })]);
});

test("bỏ qua được; bài đã chơi thì hiện kết quả cũ; bài thường không có màn chơi", async ({ page }) => {
  const server = await openLesson(page);
  await page.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await drawing(page);
  await page.getByRole("button", { name: "Bỏ qua" }).click();
  await expect(scene(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bắt đầu chơi" })).toBeVisible();
  expect(server.plays).toEqual([]);

  await openLesson(page, { status: "done", lastPlay: { results: [{ key: "ma3", misses: 2 }] } });
  await expect(scene(page)).toHaveCount(0);
  await page.getByText("Kết quả lần gần nhất").click();
  await expect(page.getByRole("listitem").filter({ hasText: "con ngựa" })).toContainText("sai 2 lần");
  await page.getByRole("button", { name: "Chơi lại" }).click();
  // Bấm nút chơi rồi thì tàu chạy luôn, không phải đẩy cần thêm lần nữa.
  await drawing(page);

  await openLesson(page, { playKey: "unknown-play" });
  await expect(page.getByRole("heading", { name: /Màn chơi/ })).toHaveCount(0);
});

for (const has3d of [true, false]) test(`màn rộng ${has3d ? "có" : "không có"} cảnh 3D: đang chơi thì màn chơi chiếm gần hết bề ngang và nằm trọn trong màn hình; bỏ qua thì bài học về cỡ cũ`, async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 730 });
  if (has3d) await allowSoftwareWebGl(page);
  else {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: object) => unknown;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
        return type.includes("webgl") ? null : original.call(this, type, options);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
  }
  await openLesson(page, { status: "done" });
  const sheet = page.getByRole("article");
  const before = (await sheet.boundingBox())!.width;
  await page.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await drawing(page);
  const box = (await scene(page).boundingBox())!;
  expect(box.width).toBeGreaterThan(1536 * 0.85);
  await expect(page.getByRole("button", { name: "Tắt tiếng" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("heading", { name: "Màn chơi: Kẻ đường ray" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Bỏ qua" }).click();
  expect((await sheet.boundingBox())!.width).toBe(before);
});

test("tìm dòng lỗi trong bài: chỉ chạy khi bấm, chơi xong thì lưu số lần sai và mời xong bài", async ({ page }) => {
  const server = await openLesson(page, { title: "Quét lỗ hổng trong thư viện", playKey: "bug-hunt" });
  const game = page.getByRole("region", { name: "Màn chơi: Tìm dòng lỗi" });
  // Đồng hồ không được chạy khi người học chưa bấm.
  await expect(game).not.toContainText("1/5");
  await game.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await expect(game).toContainText("1/5");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  for (const [index, { bugLine, lines, fixes }] of BUG_HUNT_CASES.entries()) {
    const line = (number: number) => game.getByRole("button", { name: new RegExp(`^Dòng ${number}\\b`) });
    if (index === 0) await line(lines.find((entry) => entry.line !== bugLine)!.line).click();
    await line(bugLine).click();
    await game.getByRole("button", { name: fixes.find((fix) => fix.correct)!.label.vi, exact: true }).click();
    await game.getByRole("button", { name: index === BUG_HUNT_CASES.length - 1 ? "Xem kết quả" : "Câu tiếp theo" }).click();
  }

  await expect(game.getByRole("button", { name: "Xong bài" })).toBeVisible();
  expect(server.plays).toHaveLength(1);
  expect(server.plays[0]!.body).toEqual({
    results: BUG_HUNT_CASES.map(({ key }, index) => ({ key, misses: index === 0 ? 1 : 0 })),
    track: null,
  });
  expect(server.patches).toEqual([]);
  await expectNoAxeViolations(page);
});

test("kính hiển vi HTTP trong bài: đoán trước, đủ 4 tình huống thì lưu số lần sai", async ({ page }) => {
  const server = await openLesson(page, { title: "Phân biệt phiên và token", playKey: "http-microscope" });
  const game = page.getByRole("region", { name: "Màn chơi: Kính hiển vi HTTP" });
  await game.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await expect(game.getByTestId("hm-fallback")).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  const stations = { "Hết phiên": ["api", "bff"], "Thiếu trường": ["api"], "Lệch version": ["db"], "Hợp lệ": ["db"] };
  for (const [scenario, guesses] of Object.entries(stations)) {
    await game.getByRole("button", { name: scenario }).click();
    for (const guess of guesses) await game.locator(`button[data-station="${guess}"]`).click();
  }

  await expect(game.getByRole("button", { name: "Xong bài" })).toBeVisible();
  await expect.poll(() => server.plays.map(({ body }) => body)).toEqual([
    {
      results: [
        { key: "valid-201", misses: 0 },
        { key: "invalid-400", misses: 0 },
        { key: "expired-401", misses: 1 },
        { key: "conflict-409", misses: 0 },
      ],
      track: null,
    },
  ]);
  expect(server.patches).toEqual([]);
});

test("điều độ ga tàu trong bài: thua thì chỉ lưu những đợt đã tới, không tính đợt chưa chơi là đúng", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  const server = await openLesson(page, { title: "Đặt 2 bản app sau Nginx", playKey: "load-balancer" });
  const game = page.getByRole("region", { name: "Màn chơi: Điều độ ga tàu" });
  await game.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await game.getByRole("button", { name: "Bắt đầu ca trực" }).click();
  await page.keyboard.press("1");
  const card = game.getByTestId("lb-result-card");
  for (let second = 0; second < 45 && !(await card.isVisible()); second++) await page.clock.runFor(1_000);

  await expect(card.getByRole("button", { name: "Xong bài" })).toBeVisible();
  await expect.poll(() => server.plays.length).toBe(1);
  const { results } = server.plays[0]!.body;
  expect(results.map(({ key }) => key)).toEqual(["round-robin-split", "redis-cache-shield"]);
  expect(results[0]!.misses).toBe(0);
  expect(results[1]!.misses).toBeGreaterThan(0);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("nghe thanh: đọc đúng chữ Hán bằng giọng Phổ thông của máy; tắt tiếng thì im", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: { text: string; voice: string }[] = [];
    const voices = [["Google 粤語（香港）", "zh-HK"], ["Tingting", "zh-CN"]].map(([name, lang]) => ({ name, lang }));
    class Word {
      voice = { name: "" };
      constructor(readonly text: string) {}
    }
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => voices,
      speak: ({ text, voice }: Word) => spoken.push({ text, voice: voice.name }),
      cancel: () => undefined,
    });
    Object.defineProperty(window, "speechSynthesis", { value: synth });
    Object.assign(window, { SpeechSynthesisUtterance: Word, spoken });
  });
  const spoken = () => page.evaluate(() => (window as unknown as { spoken: { text: string; voice: string }[] }).spoken);
  await openLesson(page, { status: "done" });
  await page.getByRole("button", { name: "Bắt đầu chơi" }).click();
  await drawing(page);
  await expect(page.getByText("Máy bạn chưa có giọng đọc tiếng Trung")).toHaveCount(0);
  await expect.poll(spoken).toEqual([{ text: "妈", voice: "Tingting" }]);
  await page.getByRole("button", { name: "Nghe thanh" }).click();
  await expect.poll(spoken).toHaveLength(2);
  await page.getByRole("button", { name: "Tắt tiếng" }).click();
  await expect(page.getByRole("button", { name: "Nghe thanh" })).toHaveAttribute("aria-disabled", "true");
  expect(await spoken()).toHaveLength(2);
});

for (const { playKey, name, listen } of [
  { playKey: "shadowing-beat", name: "Nhịp điệu Shadowing", listen: "Nghe chậm 0.75x" },
  { playKey: "stroke-race", name: "Đua nét chữ", listen: "Nghe phát âm" },
]) {
  test(`${name}: máy không có giọng đọc thì báo rõ thay vì im lặng`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "speechSynthesis", {
        value: Object.assign(new EventTarget(), { getVoices: () => [], speak: () => undefined, cancel: () => undefined }),
      });
    });
    await openLesson(page, { title: name, playKey });
    await page.getByRole("button", { name: "Bắt đầu chơi" }).click();
    await expect(page.getByRole("button", { name: listen })).toBeVisible();
    await expect(page.getByText("Máy này chưa có giọng đọc cho ngôn ngữ này.")).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

async function dragSvgLocator(
  page: Page,
  from: ReturnType<Page["locator"]>,
  to: ReturnType<Page["locator"]>,
) {
  await from.evaluate((el) => {
    const svg = el.closest("svg") ?? el;
    svg.scrollIntoView({ block: "center", inline: "center" });
  });
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

test("nối ga ERD bằng chuột: kéo ngược khóa ngoại bị trật ray, tách bảng giữa, chọn chính sách xóa và lưu đúng số lần sai", async ({ page }) => {
  const server = await openLesson(page, {
    title: "Vẽ ERD cho app của mình",
    descriptionMd: "Bài giảng về ERD.",
    playKey: "erd-stations",
  });
  const game = page.getByRole("region", { name: "Màn chơi: Nối ga" });
  await expect(game).toBeVisible();
  expect((await game.boundingBox())!.y).toBeLessThan((await page.getByText("Bài giảng về ERD.").boundingBox())!.y);
  await expectNoSidewaysScroll(page);

  // Chặng 1: kéo ngược users.id -> orders.id
  await dragSvgLocator(page, game.locator('[data-port="users.id"]'), game.locator('[data-port="orders.id"]'));
  await expect(game.getByRole("status")).toHaveText("Một ô chỉ chứa được một đơn. Khóa ngoại phải nằm ở phía nhiều.");
  await expect(game.locator('[data-derailed="true"]')).toBeVisible();

  await dragSvgLocator(page, game.locator('[data-port="orders.user_id"]'), game.locator('[data-port="users.id"]'));
  await expect(game.getByRole("status")).toContainText("Chuẩn rồi!");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).click();

  // Chặng 2: thử nối thẳng gây dồn cục, rồi kéo order_items vào giữa
  await dragSvgLocator(page, game.locator('[data-port="orders.id"]'), game.locator('[data-port="products.id"]'));
  await expect(game.locator('[data-jammed="true"]')).toBeVisible();
  await dragSvgLocator(page, game.locator('[data-draggable="order-items"]'), game.locator('[data-dropzone="order-items"]'));
  await expect(game.getByRole("status")).toContainText("Thông rồi!");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).click();

  // Chặng 3: thử Xóa theo (CASCADE), rồi gạt về Chặn xóa (RESTRICT)
  await game.locator('[data-lever-stop="cascade"]').click();
  await expect(game.getByRole("status")).toContainText("CASCADE");
  await game.locator('[data-lever-stop="restrict"]').click();
  await expect(game.getByRole("status")).toContainText("RESTRICT");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).click();

  // Chặng 4: tự nhớ thư viện
  await dragSvgLocator(page, game.locator('[data-port="loans.reader_id"]'), game.locator('[data-port="readers.id"]'));
  await dragSvgLocator(page, game.locator('[data-port="loans.book_id"]'), game.locator('[data-port="books.id"]'));
  await expect(game.getByRole("status")).toContainText("Xong cả ba ga!");
  await game.getByRole("button", { name: "Xem kết quả" }).click();

  await expect(game.getByRole("heading", { name: "Bạn đã nối xong mạng đường ray ERD" })).toBeFocused();
  await expect.poll(() => server.plays.map(({ body }) => body)).toEqual([
    {
      results: [
        { key: "fk-many-side", misses: 1 },
        { key: "many-to-many-junction", misses: 1 },
        { key: "on-delete-policy", misses: 1 },
        { key: "library-recall", misses: 0 },
      ],
      track: null,
    },
  ]);
  expect(server.patches).toEqual([]);
  const finish = game.getByRole("button", { name: "Xong bài" });
  expect((await finish.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
});

test("nối ga ERD bằng bàn phím và tắt chuyển động: axe sáng và tối đạt, không cuộn ngang, bấm Xong bài", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const server = await openLesson(page, {
    title: "Vẽ ERD cho app của mình",
    descriptionMd: "Bài giảng về ERD.",
    playKey: "erd-stations",
  });
  const game = page.getByRole("region", { name: "Màn chơi: Nối ga" });
  await expect(game.locator('[data-stage="0"]')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);

  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expectNoAxeViolations(page);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  await game.getByRole("button", { name: "Chơi bằng bàn phím" }).press("Enter");
  // Chặng 1
  await game.getByRole("button", { name: "orders.user_id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "users.id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).press("Enter");

  // Chặng 2
  await game.getByRole("button", { name: "Đặt ga order_items vào giữa" }).press("Enter");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).press("Enter");

  // Chặng 3
  await game.getByRole("radio", { name: "Chặn xóa (RESTRICT)" }).press("Enter");
  await game.getByRole("button", { name: "Chặng tiếp theo" }).press("Enter");

  // Chặng 4
  await game.getByRole("button", { name: "loans.reader_id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "readers.id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "loans.book_id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "books.id", exact: true }).press("Enter");
  await game.getByRole("button", { name: "Xem kết quả" }).press("Enter");

  await expect(game.getByRole("heading", { name: "Bạn đã nối xong mạng đường ray ERD" })).toBeFocused();
  await expect.poll(() => server.plays.map(({ body }) => body)).toEqual([
    {
      results: [
        { key: "fk-many-side", misses: 0 },
        { key: "many-to-many-junction", misses: 0 },
        { key: "on-delete-policy", misses: 0 },
        { key: "library-recall", misses: 0 },
      ],
      track: null,
    },
  ]);
  await game.getByRole("button", { name: "Xong bài" }).click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  expect(server.patches).toEqual([expect.objectContaining({ status: "done" })]);
});
