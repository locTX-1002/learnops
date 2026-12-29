import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

const row = (type: string, id: string, title: string | null, extra: object = {}) => ({
  type, id, title, childCount: null, purgeWeekCount: null, purgeItemCount: null,
  deletedAt: "2026-12-18T10:00:00Z", purgeAt: "2027-01-17T10:00:00Z", ...extra,
});
const ROWS = [
  row("roadmap", "r1", "Backend .NET", { childCount: 24, purgeWeekCount: 4, purgeItemCount: 26 }),
  row("week", "w1", null, { childCount: 2, purgeItemCount: 3 }),
  row("item", "i1", "Viết Dockerfile"),
  row("note", "n1", null),
  row("error-log", "e1", "x".repeat(200)),
];

async function fakeTrash(page: Page, rows: ReturnType<typeof row>[] = ROWS) {
  const server = { rows: [...rows], calls: [] as string[], lists: [] as string[], reply: null as Reply | null };
  await fakeSession(page);
  await page.route(/\/bff\/api\/trash(\?|$)/, (route) => {
    const params = new URL(route.request().url()).searchParams;
    server.lists.push(params.toString());
    const found = server.rows.filter((candidate) => !params.get("type") || candidate.type === params.get("type"));
    const from = Number(params.get("cursor") ?? 0);
    return route.fulfill({ json: { items: found.slice(from, from + 20), nextCursor: found.length > from + 20 ? String(from + 20) : null } });
  });
  await page.route(/\/bff\/api\/trash\/[a-z-]+\/[a-z0-9]+(\/restore)?$/, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/trash/", "");
    server.calls.push(`${route.request().method()} ${path}`);
    if (server.reply) return route.fulfill({ status: server.reply.status, json: server.reply.body });
    server.rows = server.rows.filter((candidate) => !path.startsWith(`${candidate.type}/${candidate.id}`));
    return route.request().method() === "DELETE" ? route.fulfill({ status: 204 }) : route.fulfill({ json: {} });
  });
  return server;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`thùng rác ${colorScheme}: vào từ menu tài khoản, axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeTrash(page);
    await page.goto("/trash");
    await expect(page.getByRole("heading", { name: "Backend .NET" })).toBeVisible();
    await expect(page.getByText("kèm 24 bài học")).toBeVisible();
    await expect(page.getByText("Xóa hẳn ngày 17 thg 1, 2027")).toHaveCount(5);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Tài khoản" }).click();
    await expect(page.getByRole("link", { name: "Thùng rác" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeInViewport();
    await expectNoAxeViolations(page, ".app-header");
    await expectNoSidewaysScroll(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Tài khoản" })).toBeFocused();
  });
}

test("bài tập trong thùng rác mang tên tuần; tuần đã có bài khác thì nói rõ vì sao chưa khôi phục được", async ({ page }) => {
  const server = await fakeTrash(page, [row("homework", "h1", "Truy vấn"), row("homework", "h2", null)]);
  await page.goto("/trash");
  await expect(page.getByRole("heading", { name: "Bài tập của Tuần chưa đặt tên" })).toBeVisible();
  server.reply = problem(409, "homework_exists");
  await page.getByRole("button", { name: "Khôi phục Bài tập của Truy vấn" }).click();
  await expect(page.getByText(/tuần đó đã có bài tập khác/)).toBeVisible();
  server.reply = null;
  await page.getByRole("button", { name: "Khôi phục Bài tập của Truy vấn" }).click();
  await expect(page.getByRole("link", { name: "Mở", exact: true })).toHaveAttribute("href", "/homeworks/h1");
});

test("TC-62 khôi phục không hỏi lại, dòng biến mất, có chỗ mở ra xem", async ({ page }) => {
  const server = await fakeTrash(page);
  await page.goto("/trash");
  await page.getByRole("button", { name: "Khôi phục Backend .NET" }).click();
  await expect(page.getByText("Đã khôi phục Backend .NET.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở" })).toHaveAttribute("href", "/roadmaps/r1");
  await expect(page.getByRole("heading", { name: "Backend .NET" })).toHaveCount(0);
  await page.getByRole("button", { name: "Khôi phục Tuần chưa đặt tên" }).click();
  await expect(page.getByText("Đã khôi phục Tuần chưa đặt tên.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở" })).toHaveCount(0);
  expect(server.calls).toEqual(["POST roadmap/r1/restore", "POST week/w1/restore"]);
});

test("TC-194 xóa vĩnh viễn: hỏi lại, nêu đúng phần sẽ mất, giữ lại thì không gọi API", async ({ page }) => {
  const server = await fakeTrash(page);
  await page.goto("/trash");
  await page.getByRole("button", { name: "Xóa vĩnh viễn Backend .NET" }).click();
  const dialog = page.getByRole("dialog", { name: "Xóa vĩnh viễn Backend .NET?" });
  await expect(dialog).toContainText("4 tuần, 26 bài và lịch sử của lộ trình cũng mất theo");
  await expect(dialog.getByRole("button", { name: "Giữ lại" })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(server.calls).toEqual([]);
  await page.getByRole("button", { name: "Xóa vĩnh viễn Tuần chưa đặt tên" }).click();
  await expect(page.getByRole("dialog")).toContainText("3 bài trong tuần cũng mất theo");
  await page.getByRole("button", { name: "Giữ lại" }).click();
  await page.getByRole("button", { name: "Xóa vĩnh viễn Viết Dockerfile" }).click();
  await expect(page.getByRole("dialog")).toContainText("Ghi chú và lỗi gắn với bài này vẫn còn");
  await page.getByRole("dialog").getByRole("button", { name: "Xóa vĩnh viễn" }).click();
  await expect(page.getByText("Đã xóa vĩnh viễn Viết Dockerfile.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Viết Dockerfile" })).toHaveCount(0);
  expect(server.calls).toEqual(["DELETE item/i1"]);
});

for (const [code, status, text, stays] of [
  ["parent_in_trash", 409, "Khôi phục lộ trình trước.", 1],
  ["week_required", 409, "lộ trình không còn tuần nào", 1],
  ["not_found", 404, "Viết Dockerfile không còn trong thùng rác.", 0],
] as const) {
  test(`TC-88 khôi phục bị từ chối vì ${code}: nói rõ phải làm gì`, async ({ page }) => {
    const server = await fakeTrash(page);
    server.reply = problem(status, code);
    await page.goto("/trash");
    await page.getByRole("button", { name: "Khôi phục Viết Dockerfile" }).click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Viết Dockerfile" })).toHaveCount(stays);
  });
}

test("lọc theo loại ghi vào địa chỉ; loại lạ thì coi như tất cả; hết dòng thì nói rõ", async ({ page }) => {
  const server = await fakeTrash(page);
  await page.goto("/trash?type=la");
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(5);
  expect(server.lists).toEqual([""]);
  await page.getByRole("group", { name: "Lọc theo loại" }).getByRole("button", { name: "Lỗi" }).click();
  await expect(page).toHaveURL(/type=error-log/);
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(1);
  await page.getByRole("button", { name: /^Khôi phục x/ }).click();
  await expect(page.getByText("Không có gì thuộc loại này trong thùng rác.")).toBeVisible();
  server.rows = [];
  await page.getByRole("button", { name: "Tất cả" }).click();
  await expect(page.getByText("Thùng rác trống.")).toBeVisible();
});

test("danh sách dài: xem thêm rồi khôi phục một dòng thì các dòng khác vẫn còn", async ({ page }) => {
  const server = await fakeTrash(page, Array.from({ length: 45 }, (_, i) => row("note", `n${i}`, `Ghi chú ${i}.`)));
  await page.goto("/trash");
  await page.getByRole("button", { name: "Xem thêm" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(40);
  await page.getByRole("button", { name: "Khôi phục Ghi chú 30." }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(39);
  expect(server.lists).toHaveLength(2);
});
