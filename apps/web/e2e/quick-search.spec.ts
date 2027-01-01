import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const note = (id: string, displayTitle: string) => ({ id, displayTitle, itemTitle: null });

/** Ghi chú "Docker" trả ngay; từ khóa khác bị giữ lại tới khi gọi `letGo`. */
async function openNotes(page: Page) {
  const server = { roadmaps: [{ id: "r1", title: "DevOps", percent: 10 }], online: true, letGo: () => {} };
  const held = new Promise<void>((resolve) => (server.letGo = resolve));
  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/bff/api/", "");
    const q = url.searchParams.get("q");
    if (path.endsWith("/notebook")) return route.fulfill({ json: { lessons: [], mistakes: [] } });
    if (path === "roadmaps") return route.fulfill({ json: { items: server.roadmaps } });
    if (q && !server.online) return route.abort();
    if (path === "notes" && q === "docker") return route.fulfill({ json: { items: [note("n1", "Docker cơ bản")], nextCursor: null } });
    if (path === "notes" && q === "linux") {
      await held;
      return route.fulfill({ json: { items: [note("n2", "Linux cơ bản")], nextCursor: null } });
    }
    return route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.goto("/notes");
  // Tiêu đề có sẵn từ máy chủ; danh sách tải xong thì trang mới chạy xong và nghe được phím tắt.
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();
  return server;
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Tìm nhanh trong LearnOps" });
const box = (page: Page) => page.getByRole("combobox", { name: "Tìm bài học, trò chơi" });
const openButton = (page: Page) => page.getByRole("button", { name: "Tìm nhanh" });

for (const colorScheme of ["light", "dark"] as const) {
  test(`tìm nhanh ${colorScheme}: mở từ đầu trang, axe sạch, Enter mở đúng ghi chú`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openNotes(page);
    await openButton(page).click();
    await expect(box(page)).toBeFocused();
    await box(page).fill("docker");
    await expect(page.getByRole("option", { name: "Docker cơ bản" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await box(page).press("Enter");
    await expect(page).toHaveURL(/\/notes\/n1$/);
    await expect(dialog(page)).toHaveCount(0);
  });
}

test("đổi từ khóa thì bỏ ngay kết quả cũ, Enter không mở nhầm", async ({ page }) => {
  const server = await openNotes(page);
  await openButton(page).click();
  await box(page).fill("docker");
  await expect(page.getByRole("option", { name: "Docker cơ bản" })).toBeVisible();
  await box(page).fill("linux");
  await expect(page.getByRole("option", { name: "Docker cơ bản" })).toHaveCount(0);
  await box(page).press("Enter");
  await expect(page).toHaveURL(/\/notes$/);
  server.letGo();
  await expect(page.getByRole("option", { name: "Linux cơ bản" })).toBeVisible();
  await box(page).press("Enter");
  await expect(page).toHaveURL(/\/notes\/n2$/);
});

test("mở lại thì thấy khóa vừa thêm và không còn khóa đã xóa", async ({ page }) => {
  const server = await openNotes(page);
  await openButton(page).click();
  await expect(page.getByRole("option", { name: "DevOps" })).toBeVisible();
  await page.keyboard.press("Escape");
  server.roadmaps = [{ id: "r2", title: "Tiếng Nhật", percent: 0 }];
  await openButton(page).click();
  await expect(page.getByRole("option", { name: "Tiếng Nhật" })).toBeVisible();
  await expect(page.getByRole("option", { name: "DevOps" })).toHaveCount(0);
});

test("mất mạng thì báo chưa tải được chứ không báo không có kết quả; Thử lại thì ra kết quả", async ({ page }) => {
  const server = await openNotes(page);
  server.online = false;
  await openButton(page).click();
  await box(page).fill("docker");
  await expect(page.getByText("Chưa tải được hết kết quả.")).toBeVisible();
  await expect(page.getByText("Không tìm thấy gì. Bạn thử từ khác nhé.")).toHaveCount(0);
  await expectNoAxeViolations(page);
  server.online = true;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("option", { name: "Docker cơ bản" })).toBeVisible();
});

test("phím Tab không lọt ra trang phía sau; Esc đóng được từ nút Đóng và trả con trỏ về nút mở", async ({ page }) => {
  await openNotes(page);
  await openButton(page).focus();
  await page.keyboard.press("Control+k");
  await expect(box(page)).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    // Ra ngoài hộp thì chỉ được tới thanh của trình duyệt (body), không tới nút của trang phía sau.
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog"))).toBe(true);
  }
  await dialog(page).getByRole("button", { name: "Đóng" }).focus();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(openButton(page)).toBeFocused();
});

test("tìm được bài trong khóa đang học và trò chơi, gõ không dấu hoặc từ gần nghĩa cũng ra", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    if (path.endsWith("/notebook")) return route.fulfill({ json: { lessons: [], mistakes: [] } });
    if (path === "roadmaps") return route.fulfill({ json: { items: [{ id: "r1", title: "DevOps", percent: 10, status: "studying" }, { id: "r2", title: "Khóa cũ", percent: 0, status: "paused" }] } });
    if (path === "roadmaps/r1") return route.fulfill({ json: { id: "r1", title: "DevOps", weeks: [{ id: "w1", items: [{ id: "i1", title: "Mạng trong Docker" }] }] } });
    return route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.goto("/notes");
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();
  await openButton(page).click();
  await box(page).fill("thanh dieu");
  await expect(page.getByRole("option", { name: "Kẻ đường ray" })).toBeVisible();
  await box(page).fill("mang trong");
  await expect(page.getByRole("option", { name: "Mạng trong Docker" })).toBeVisible();
  await expectNoAxeViolations(page);
  await box(page).press("Enter");
  await expect(page).toHaveURL(/\/items\/i1$/);
});
