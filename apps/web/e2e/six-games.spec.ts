import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const DUE = {
  dueCount: 7,
  newCount: 4,
  newRemainingToday: 2,
  incompleteErrorLogCount: 0,
  reviewedTodayCount: 0,
  decks: [
    { roadmapId: "r1", dueCount: 4, newCount: 4 },
    { roadmapId: "r2", dueCount: 2, newCount: 0 },
  ],
  cards: [],
};
const QUESTIONS: Record<string, string> = { r1: "Chữ `mǎ` đọc thanh mấy?", r2: "Khi nào nên thêm index cho một cột?" };

for (const colorScheme of ["light", "dark"] as const) {
  test(`trang Luyện tập ${colorScheme}: mỗi khóa một bộ thẻ và trò chơi riêng, đổi khóa được, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.route("**/bff/api/review/due*", (route) => {
      const id = new URL(route.request().url()).searchParams.get("roadmapId");
      return route.fulfill({ json: id && QUESTIONS[id] ? { ...DUE, cards: [{ prompt: QUESTIONS[id] }] } : DUE });
    });
    await page.route("**/bff/api/roadmaps", (route) =>
      route.fulfill({
        json: {
          items: [
            { id: "r0", title: "Tiếng Nhật", templateId: "japanese", status: "paused", percent: 5, nextStep: { type: "item", id: "i9", title: "Kana", weekPosition: 1 } },
            { id: "r1", title: "Tiếng Trung", templateId: "chinese", status: "studying", percent: 10 },
            { id: "r2", title: "DevOps", templateId: "devops", status: "studying", percent: 0 },
          ],
        },
      }),
    );
    // Đường dẫn sảnh trò chơi cũ vẫn dùng được.
    await page.goto("/practice/games");
    await expect(page).toHaveURL(/\/practice$/);
    await expect(page.getByRole("heading", { level: 1, name: "Luyện tập" })).toBeVisible();

    // Khóa đang học đứng trước khóa tạm dừng. 4 thẻ đến hạn cộng 2 thẻ mới còn lại của hôm nay.
    const deck = page.getByRole("region", { name: "Tiếng Trung" });
    await expect(deck).toContainText("Chữ mǎ đọc thanh mấy?");
    await expect(deck).toContainText("6 thẻ chờ bạn ôn");
    await expect(deck.getByRole("link", { name: "Ôn thẻ" })).toHaveAttribute("href", "/review?roadmapId=r1");
    await expect(page.getByRole("button", { name: /Tiếng Trung/ })).toHaveAttribute("aria-pressed", "true");
    const games = page.getByRole("region", { name: "Trò chơi của khóa này" });
    await expect(games.getByRole("link", { name: "Kẻ đường ray" })).toHaveAttribute("href", "/practice/games/tone-track");
    await expect(games.getByRole("link", { name: "Kính hiển vi HTTP" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ôn lẫn thẻ của mọi khóa (7 thẻ đến hạn)" })).toHaveAttribute("href", "/review");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.getByRole("button", { name: /DevOps/ }).click();
    await expect(page.getByRole("region", { name: "DevOps" })).toContainText("Khi nào nên thêm index cho một cột?");
    await expect(games.getByRole("link", { name: "Kính hiển vi HTTP" })).toHaveAttribute("href", "/practice/http-microscope");
    await expect(games.getByRole("link", { name: "Sửa truy vấn chậm" })).toHaveCount(0);
    // Tải lại hay ôn xong quay về vẫn đúng khóa vừa chọn.
    await expect(page).toHaveURL(/\?course=r2$/);
    await page.reload();
    await expect(page.getByRole("button", { name: /DevOps/ })).toHaveAttribute("aria-pressed", "true");
    await expectNoAxeViolations(page);

    // Khóa chưa có thẻ thì mời học tiếp, không để nút ôn dẫn vào trang trống.
    await page.getByRole("button", { name: /Tiếng Nhật/ }).click();
    await expect(page.getByRole("region", { name: "Tiếng Nhật" }).getByRole("link", { name: "Học tiếp" })).toHaveAttribute("href", "/items/i9");

    await page.getByText(/^Trò chơi của môn khác/).click();
    await expect(page.locator("main li")).toHaveCount(18);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("chưa học khóa nào thì trang Luyện tập mời chọn khóa và vẫn chơi được mọi trò", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/review/due*", (route) => route.fulfill({ json: { ...DUE, dueCount: 0, newCount: 0, decks: [] } }));
  await page.route("**/bff/api/roadmaps", (route) => route.fulfill({ json: { items: [] } }));
  await page.goto("/practice");
  await expect(page.getByRole("region", { name: "Bạn chưa học khóa nào" }).getByRole("link", { name: "Xem các khóa" })).toHaveAttribute("href", "/roadmaps");
  await expect(page.locator("main li")).toHaveCount(18);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("chơi một trò kỹ thuật và một trò ngôn ngữ ngoài bài học, chơi xong không gửi kết quả", async ({ page }) => {
  await fakeSession(page);
  const saved: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/plays/")) saved.push(request.url());
  });

  await page.goto("/practice/games/sql-optimizer");
  await expect(page.getByRole("heading", { level: 1, name: "Sửa truy vấn chậm" })).toBeVisible();
  const game = page.getByRole("region", { name: "Sửa truy vấn chậm" });
  await expect(game.getByRole("status")).toContainText("PostgreSQL đã mở cả 250.000 dòng để tìm 18 đơn.", { timeout: 15_000 });
  await page.getByRole("button", { name: "user_id" }).click();
  await page.getByRole("button", { name: "Cho tàu chạy" }).click();
  await expect(game.getByRole("status")).toContainText("Tàu đi thẳng tới 18 đơn của khách 42.", { timeout: 15_000 });
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  await page.goto("/practice/games/sentence-switchyard");
  await page.getByRole("button", { name: /わたし/ }).click();
  await page.getByRole("button", { name: /は/ }).click();
  await page.getByRole("button", { name: /アン/ }).click();
  await page.getByRole("button", { name: /です/ }).click();
  await page.getByRole("button", { name: "Cho tàu chạy" }).click();
  await expect(page.getByText(/Tàu lăn bánh!/)).toBeVisible();
  await expectNoAxeViolations(page);
  expect(saved).toEqual([]);

  await page.goto("/practice/games/bug-hunt");
  await expect(page).toHaveURL(/\/practice\/bug-hunt$/);
  // Khung trang được gửi trước nên mã trả lời vẫn là 200; điều cần giữ là người học thấy trang không tìm thấy.
  await page.goto("/practice/games/khong-co");
  await expect(page.locator('meta[name="robots"][content="noindex"]')).not.toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Không tìm thấy trang này");
});

test("ghép tàu: kéo toa vào đúng chỗ, bấm để tháo, chạy rồi thì không tháo được nữa", async ({ page }) => {
  await fakeSession(page);
  await page.goto("/practice/games/sentence-switchyard");
  const yard = page.getByRole("group", { name: "Các toa chưa ghép" });
  const train = page.getByRole("group", { name: "Đoàn tàu đang ghép" });
  const words = () => train.getByRole("button").allInnerTexts();
  await yard.getByRole("button", { name: /わたし/ }).click();
  await yard.getByRole("button", { name: /です/ }).click();
  await expect(train.getByRole("button")).toHaveCount(2);

  // Kéo toa "は" từ bãi vào giữa hai toa đã nối.
  const ha = yard.getByRole("button", { name: /は/ });
  await ha.scrollIntoViewIfNeeded();
  const last = (await train.getByRole("button").nth(1).boundingBox())!;
  await ha.hover();
  await page.mouse.down();
  await page.mouse.move(last.x + 4, last.y + last.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(train.getByRole("button")).toHaveCount(3);
  expect((await words())[1]).toContain("は");

  // Bấm toa đã nối thì nó về bãi; ghép lại cho đúng rồi chạy.
  await train.getByRole("button", { name: /です/ }).click();
  await expect(train.getByRole("button")).toHaveCount(2);
  await yard.getByRole("button", { name: /アン/ }).click();
  await yard.getByRole("button", { name: /です/ }).click();
  await page.getByRole("button", { name: "Cho tàu chạy" }).click();
  await expect(page.getByText(/Tàu lăn bánh!/)).toBeVisible();
  await train.getByRole("button", { name: /です/ }).click({ force: true });
  await expect(train.getByRole("button")).toHaveCount(4);
  await expectNoSidewaysScroll(page);
});

test("bắt nhịp câu: sai lần đầu chỉ báo số từ, sai lần hai mới gợi ý, đúng thì sang câu sau", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/practice/games/shadowing-beat");
  const words = page.getByRole("group", { name: "I wake up early every morning." });
  const check = page.getByRole("button", { name: "Kiểm tra nhịp nhấn" });
  const notice = page.getByText("Chưa đúng. Câu này có 4 từ được nhấn.");
  await words.getByRole("button", { name: "wake" }).click();
  await check.click();
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText("Nhấn wake");
  await check.click();
  await expect(notice).toContainText("Nhấn wake, early, every, morning");
  for (const name of ["early", "every", "morning."]) await words.getByRole("button", { name }).click();
  await check.click();
  await expect(page.getByText(/^Đúng nhịp!/)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Câu tiếp theo" }).click();
  await expect(page.getByRole("group", { name: "I take the train to the office." })).toBeVisible();
});
