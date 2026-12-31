import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const DUE = { dueCount: 6, newCount: 0, newRemainingToday: 10, incompleteErrorLogCount: 0, reviewedTodayCount: 0, cards: [] };

for (const colorScheme of ["light", "dark"] as const) {
  test(`trang Luyện tập ${colorScheme}: thẻ đến hạn ở trên, lọc sẵn theo khóa đang học, đổi môn được, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.route("**/bff/api/review/due*", (route) => route.fulfill({ json: DUE }));
    await page.route("**/bff/api/roadmaps", (route) =>
      route.fulfill({
        json: {
          items: [
            { id: "r0", title: "Tiếng Nhật", templateId: "japanese", status: "paused", percent: 5 },
            { id: "r1", title: "Tiếng Trung", templateId: "chinese", status: "studying", percent: 10 },
          ],
        },
      }),
    );
    // Đường dẫn sảnh trò chơi cũ vẫn dùng được.
    await page.goto("/practice/games");
    await expect(page).toHaveURL(/\/practice$/);
    await expect(page.getByRole("heading", { level: 1, name: "Luyện tập" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "6 thẻ đang chờ bạn ôn" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ôn 5 câu" })).toHaveAttribute("href", "/review");

    await expect(page.getByRole("button", { name: "Tiếng Trung" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("link", { name: "Kẻ đường ray" })).toHaveAttribute("href", "/practice/games/tone-track");
    await expect(page.getByRole("link", { name: "Sửa truy vấn chậm" })).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.getByRole("button", { name: "Lập trình" }).click();
    await expect(page.getByRole("link", { name: "Kẻ đường ray" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Kính hiển vi HTTP" })).toHaveAttribute("href", "/practice/http-microscope");
    await page.getByRole("button", { name: "Tất cả" }).click();
    await expect(page.locator("main section li")).toHaveCount(18);
    await expectNoSidewaysScroll(page);
  });
}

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
