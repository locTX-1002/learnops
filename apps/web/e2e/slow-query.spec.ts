import type { Locator, Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const say = (page: Page) => page.locator("[data-bench]").getByRole("status");
const run = (page: Page) => page.getByRole("button", { name: "Cho tàu chạy" });
const place = (page: Page, id: string) => page.locator(`[data-place="${id}"]`);
const piece = (page: Page, id: string) => page.locator(`[data-piece="${id}"]`);
/** Dòng của một cách sửa trong danh sách các lần chạy. */
const ride = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

async function open(page: Page) {
  await fakeSession(page);
  await page.goto("/practice/games/sql-optimizer");
  // Trò chơi tải riêng sau khung trang, nên chờ nó hiện rồi mới kiểm.
  await expect(piece(page, "index")).toBeVisible();
}

async function dragTo(page: Page, from: Locator, to: Locator, drop = true) {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const [start, end] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  if (drop) await page.mouse.up();
}

test("kéo index sai cột thì tàu vẫn đọc cả bảng, kéo lại đúng cột thì chỉ đọc 18 dòng", async ({ page }) => {
  await open(page);
  // Lượt đầu tự chạy câu gốc để thấy vì sao chậm.
  await expect(page.getByRole("button", { name: "Xem ngay kết quả" })).toBeVisible();
  await expect(say(page)).toContainText("phải xem từng dòng một", { timeout: 15_000 });

  await dragTo(page, piece(page, "index"), place(page, "created_at"), false);
  await expect(place(page, "created_at")).toHaveAttribute("data-over", "");
  await page.mouse.up();
  await expect(place(page, "created_at").locator("[data-piece]")).toBeVisible();
  await run(page).click();
  await page.getByRole("button", { name: "Xem ngay kết quả" }).click();
  await expect(say(page)).toContainText("Index này xếp đơn theo ngày tạo");
  await expect(ride(page, "Index trên created_at")).toContainText("đọc 250.000 dòng");
  await expect(page.getByRole("button", { name: "Sang truy vấn tiếp theo" })).toHaveCount(0);

  await dragTo(page, piece(page, "index"), place(page, "user_id"));
  await run(page).click();
  await expect(say(page)).toContainText("Tàu đi thẳng tới 18 đơn của khách 42.", { timeout: 15_000 });
  await expect(ride(page, "Index trên user_id")).toContainText("đọc 18 dòng");
  await expect(ride(page, "Câu gốc")).toContainText("840 ms");
  await expect(page.getByText("Số mili giây là ví dụ để bạn so sánh, không phải kết quả đo thật.")).toBeVisible();
});

test("thả mảnh ra ngoài thì mảnh về chỗ cũ và không tính là một lần thử", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(say(page)).toContainText("250.000 dòng");
  await dragTo(page, piece(page, "index"), page.getByRole("heading", { level: 3 }));
  await expect(place(page, "home").locator("[data-piece]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Chạy lại" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: " ms" })).toHaveCount(1);
});

test("đi hết bốn truy vấn chỉ bằng bàn phím, kết quả ghi đúng số lần thử sai", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const press = async (target: Locator, key = "Enter") => {
    await target.focus();
    await page.keyboard.press(key);
  };
  const goOn = page.getByRole("button", { name: "Sang truy vấn tiếp theo" });

  await press(page.getByRole("button", { name: "user_id" }));
  // Đặt xong thì tiêu điểm nằm sẵn ở nút chạy.
  await expect(run(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await press(goOn);
  await expect(page.getByRole("heading", { level: 3, name: "Lấy bài học của 100 lộ trình" })).toBeFocused();

  await press(page.getByRole("button", { name: "Lấy trước vòng lặp" }));
  await expect(page.getByText("var items = db.Items.ToList();")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(say(page)).toContainText("phải chở 40.100 dòng");
  // Chạy lại đúng cách vừa thử thì không tính thêm lần sai.
  await press(page.getByRole("button", { name: "Chạy lại" }));
  await press(page.getByRole("button", { name: "Nối vào câu này" }));
  await page.keyboard.press("Enter");
  await expect(say(page)).toContainText("Tàu chỉ chạy một chuyến.");
  await press(goOn);

  // Ba mảnh thì phải cầm một mảnh trước.
  await press(page.getByRole("button", { name: "Nối vào câu truy vấn" }));
  await expect(say(page)).toContainText("chọn một mảnh màu vàng trước");
  await press(piece(page, "no-tracking"));
  await expect(piece(page, "no-tracking")).toHaveAttribute("aria-pressed", "true");
  await press(page.getByRole("button", { name: "Thêm một dòng sau đó" }));
  await page.keyboard.press("Enter");
  await expect(say(page)).toContainText("Code không biên dịch được");
  await press(piece(page, "no-tracking"));
  await press(page.getByRole("button", { name: "Nối vào câu truy vấn" }));
  await page.keyboard.press("Enter");
  await expect(say(page)).toContainText("đúng 5.000 thẻ bạn cần");
  await press(goOn);

  const [start, end] = [page.getByRole("slider", { name: "Cọc đầu" }), page.getByRole("slider", { name: "Cọc cuối" })];
  await press(start, "ArrowRight");
  await press(start, "ArrowRight");
  await expect(start).toHaveAttribute("aria-valuetext", "31/12");
  await press(end, "ArrowLeft");
  await press(end, "ArrowLeft");
  await expect(page.getByText("reviewed_at < '2027-01-01'")).toBeVisible();
  await press(run(page));
  await expect(say(page)).toContainText("Tàu đi thẳng tới đúng ngày 31/12.");
  await press(page.getByRole("button", { name: "Xem kết quả" }));

  await expect(page.getByRole("heading", { level: 3, name: "Bạn đã sửa xong bốn truy vấn" })).toBeFocused();
  await expect(ride(page, "Tìm đơn của một khách")).toContainText("Đúng ngay");
  await expect(ride(page, "Lấy bài học của 100 lộ trình")).toContainText("Chưa đúng 1 lần");
  await expect(ride(page, "Tải thẻ chỉ để xem")).toContainText("Chưa đúng 1 lần");
  await expect(ride(page, "Lọc lượt ôn của một ngày")).toContainText("Đúng ngay");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`bốn truy vấn ${colorScheme}: axe sạch, không cuộn ngang, chỗ chạm đủ 44 px, kéo cọc bằng chuột`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    test.slow();
    await open(page);
    const check = async () => {
      await expectNoAxeViolations(page, "[data-bench]");
      await expectNoSidewaysScroll(page);
      const small = await page
        .locator("[data-bench]")
        .locator("button, [role=slider]")
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width < 43.5 || height < 43.5).length);
      expect(small).toBe(0);
    };
    const goOn = page.getByRole("button", { name: "Sang truy vấn tiếp theo" });

    await check();
    await dragTo(page, piece(page, "index"), place(page, "user_id"));
    await run(page).click();
    await check();
    await goOn.click();
    await check();
    await dragTo(page, piece(page, "items"), place(page, "before-loop"));
    await run(page).click();
    await check();
    await dragTo(page, piece(page, "items"), place(page, "include"));
    await run(page).click();
    await check();
    await goOn.click();
    await check();
    await dragTo(page, piece(page, "no-tracking"), place(page, "in-query"));
    await run(page).click();
    await check();
    await goOn.click();
    await check();

    const days = page.locator("[data-strip] text");
    const grip = (post: string) => page.locator(`[data-post="${post}"] [data-part="grip"]`);
    // Thả gần giữa ngày thì cọc hít vào nửa đêm gần nhất, nên nhắm lệch hẳn về mốc cần tới.
    const pull = async (post: string, day: number) => {
      await grip(post).scrollIntoViewIfNeeded();
      const [from, to] = [(await grip(post).boundingBox())!, (await days.nth(day).boundingBox())!];
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x - 4, to.y, { steps: 8 });
      await page.mouse.up();
    };
    await pull("from", 2);
    await expect(page.getByRole("slider", { name: "Cọc đầu" })).toHaveAttribute("aria-valuetext", "31/12");
    await pull("to", 3);
    await expect(page.getByRole("slider", { name: "Cọc cuối" })).toHaveAttribute("aria-valuetext", "1/1");
    await run(page).click();
    await expect(say(page)).toContainText("Tàu đi thẳng tới đúng ngày 31/12.");
    await check();
  });
}

test("chạm trên điện thoại: chạm một cọc rồi chạm vào mốc ngày, và tắt chuyển động trong app thì có kết quả ngay", async ({ page }) => {
  await open(page);
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  const goOn = page.getByRole("button", { name: "Sang truy vấn tiếp theo" });
  for (const [held, id] of [["index", "user_id"], ["items", "include"], ["no-tracking", "in-query"]] as const) {
    await piece(page, held).click();
    await place(page, id).getByRole("button").click();
    await run(page).click();
    await expect(goOn).toBeVisible({ timeout: 1_000 });
    await goOn.click();
  }
  const day = page.locator("[data-strip] text");
  const tapBefore = async (index: number) => {
    const box = (await day.nth(index).boundingBox())!;
    await page.mouse.click(box.x - 4, box.y + box.height / 2);
  };
  await day.first().scrollIntoViewIfNeeded();
  await page.locator('[data-post="to"] [data-part="grip"]').click();
  await tapBefore(3);
  await page.locator('[data-post="from"] [data-part="grip"]').click();
  await tapBefore(2);
  await run(page).click();
  await expect(say(page)).toContainText("Tàu đi thẳng tới đúng ngày 31/12.");
});
