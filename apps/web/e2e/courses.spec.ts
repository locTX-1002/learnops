import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test } from "./support";

/** Sáu khóa mẫu như thật; mỗi khóa hai tuần, mỗi tuần một bài. */
const templates = [
  ["fullstack-dotnet", "Fullstack .NET", "programming", "beginner", 10],
  ["devops", "DevOps", "programming", "intermediate", 10],
  ["ai-engineer", "AI Engineer", "programming", "intermediate", 9],
  ["english", "Tiếng Anh", "languages", "beginner", 6],
  ["chinese", "Tiếng Trung", "languages", "beginner", 8],
  ["japanese", "Tiếng Nhật", "languages", "beginner", 6],
].map(([id, title, category, level, weekCount]) => ({
  id, title, category, level, weekCount,
  description: `Giới thiệu ${title}.`,
  itemCount: 2,
  weeks: ["Mở đầu", "Kết thúc"].map((name) => ({ name, items: [{ title: `${name} ${title}`, resourceUrl: null }] })),
}));

interface Course {
  id: string;
  templateId: string | null;
  title: string;
  percent: number;
  doneCount: number;
  totalCount: number;
  status: string;
  nextStep: object | null;
}
const course = (id: string, templateId: string, title: string, percent: number, status = "studying"): Course => ({
  id, templateId, title, percent, status,
  doneCount: Math.round((percent / 100) * 2),
  totalCount: 2,
  nextStep: status === "done" ? null : { type: "item", id: `bai-${id}`, title: `Bài của ${title}`, weekPosition: 1 },
});

const lesson = (id: string, roadmapId: string, title: string) => ({
  id, weekId: "w1", roadmapId, title, descriptionMd: null, resourceUrl: null, status: "todo", version: 1, notes: [], errorLogs: [],
});

/** API giả có trạng thái: tạm dừng, học tiếp và bắt đầu khóa đổi danh sách như API thật. */
async function fakeCourses(page: Page, courses: Course[], aiEnabled = false) {
  const server = { courses, calls: [] as string[] };
  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    const [resource, id, action] = path.split("/");
    if (method !== "GET") server.calls.push(`${method} ${path}`);
    if (path === "me") return route.fulfill({ json: { displayName: "Minh Thư" } });
    if (path === "notes") return route.fulfill({ json: { items: [], nextCursor: null } });
    if (path === "ai/status") {
      return route.fulfill({ json: { configured: aiEnabled, enabled: aiEnabled, regionBlocked: false, consented: true, dailyLimitTokens: 20000, tokensUsedToday: 0, usedPercent: 0, pausedUntil: null } });
    }
    if (path === "roadmap-templates") return route.fulfill({ json: { items: templates } });
    if (path === "roadmaps") return route.fulfill({ json: { items: server.courses } });
    if (path === "dashboard") {
      const roadmaps = server.courses
        .filter(({ status }) => status !== "paused")
        .map((entry) => ({ ...entry, currentWeek: null, weeks: [] }));
      return route.fulfill({ json: { roadmaps, errorLogsLast7Days: 0 } });
    }
    if (path === "roadmaps/from-template") {
      const { templateId } = route.request().postDataJSON() as { templateId: string };
      server.courses.unshift(course("moi", templateId, "Khóa mới", 0));
      return route.fulfill({ status: 201, json: { id: "moi" } });
    }
    const found = server.courses.find((entry) => entry.id === id || `bai-${entry.id}` === id);
    if (resource === "items" && found) return route.fulfill({ json: lesson(id!, found.id, `Bài của ${found.title}`) });
    if (resource === "roadmaps" && found) {
      if (action === "pause") found.status = "paused";
      if (action === "resume") found.status = "studying";
      if (action === "restart") return route.fulfill({ status: 201, json: { id: found.id } });
      if (action) return route.fulfill({ json: { id, pausedAt: null } });
      return route.fulfill({ json: { ...found, structureVersion: 1, weeks: [] } });
    }
    const missing = problem(404, "not_found");
    return route.fulfill({ status: missing.status, json: missing.body });
  });
  return server;
}

const three = () => [
  course("a", "fullstack-dotnet", "Fullstack .NET", 40),
  course("b", "japanese", "Tiếng Nhật", 20),
  course("c", "devops", "DevOps", 10),
];
const catalog = (page: Page) => page.getByRole("region", { name: "Các khóa học khác" });
const catalogRows = (page: Page) => catalog(page).locator("ul > li > button[aria-expanded]");
const primaryTicket = (page: Page) => page.getByRole("article", { name: "Khóa đang học chính" });
const otherRow = (page: Page, title: string) =>
  page.getByRole("region", { name: "Các khóa đang học khác" }).locator("li").filter({ has: page.getByRole("heading", { name: title }) });

for (const colorScheme of ["light", "dark"] as const) {
  test(`TC-225 ${colorScheme}: một chạm từ Ghi chú tới Khóa học, đủ trạng thái, không lặp khóa đang học`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeCourses(page, [
      course("a", "fullstack-dotnet", "Fullstack .NET", 40),
      course("b", "japanese", "Tiếng Nhật", 20, "paused"),
      course("c", "devops", "DevOps", 100, "done"),
    ]);
    await page.goto("/notes");
    const nav = page.getByRole("navigation", { name: "Trang chính" });
    await expect(nav.getByRole("link")).toHaveText(["Hôm nay", "Khóa học", "Luyện tập", "Sổ tay"]);
    await nav.getByRole("link", { name: "Khóa học" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Khóa học");
    await expect(primaryTicket(page)).toContainText("Fullstack .NET");
    await expect(primaryTicket(page)).toContainText("Tuần 1/10 · Đang học 40%");
    await expect(otherRow(page, "Tiếng Nhật")).toContainText("Tạm dừng ở 20%");
    await expect(otherRow(page, "DevOps")).toContainText("Đã xong");
    // Khóa đã đăng ký không lặp lại trong "Các khóa học khác".
    await expect(catalogRows(page)).toHaveCount(3);
    for (const enrolled of ["Fullstack .NET", "Tiếng Nhật", "DevOps"]) {
      await expect(catalogRows(page).filter({ hasText: enrolled })).toHaveCount(0);
    }
    await expect(page.getByLabel("Tên lộ trình")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("TC-226 tìm và lọc chỉ hiện khi có từ 6 khóa chưa học; lọc theo môn và tìm không dấu hoạt động đúng", async ({ page }) => {
  await fakeCourses(page, []);
  await page.goto("/roadmaps");
  await expect(catalogRows(page)).toHaveCount(6);
  await page.getByRole("button", { name: "Ngoại ngữ", exact: true }).click();
  await expect(catalogRows(page)).toHaveCount(3);
  await expect(catalogRows(page).nth(0)).toContainText("Tiếng Anh");
  await expect(catalogRows(page).nth(1)).toContainText("Tiếng Trung");
  await expect(catalogRows(page).nth(2)).toContainText("Tiếng Nhật");
  await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("tieng nhat");
  await expect(catalogRows(page)).toHaveCount(1);
  await expect(catalogRows(page).first()).toContainText("Tiếng Nhật");
  await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("khongco");
  await expect(page.getByText("Không có khóa nào khớp với bộ lọc này.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Bỏ lọc" }).click();
  await expect(catalogRows(page)).toHaveCount(6);

  // Ít hơn 6 khóa chưa học thì ẩn ô tìm và nút lọc môn.
  await fakeCourses(page, [course("a", "fullstack-dotnet", "Fullstack .NET", 40)]);
  await page.goto("/roadmaps");
  await expect(catalogRows(page)).toHaveCount(5);
  await expect(page.getByRole("searchbox", { name: "Tìm khóa học" })).toHaveCount(0);
  await expect(catalog(page).getByRole("group", { name: "Lọc theo môn học" })).toHaveCount(0);
});

test("mở hàng bảng khóa học bằng bàn phím và đóng lại được", async ({ page }) => {
  await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const rowBtn = catalogRows(page).filter({ hasText: "AI Engineer" });
  await expect(rowBtn).toHaveAttribute("aria-expanded", "false");
  await rowBtn.focus();
  await page.keyboard.press("Enter");
  await expect(rowBtn).toHaveAttribute("aria-expanded", "true");
  await expect(catalog(page).getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
  await expect(catalog(page).getByText("Tuần 1: Mở đầu")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Space");
  await expect(rowBtn).toHaveAttribute("aria-expanded", "false");
});

test("khóa đang học: nút chính là Học tiếp, đổi khóa chính được, Bắt đầu lại nằm trong menu", async ({ page }) => {
  const server = await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const ticket = primaryTicket(page);
  await expect(ticket.getByRole("button", { name: "Bắt đầu khóa này" })).toHaveCount(0);
  await expect(ticket.getByRole("link", { name: "Xem lộ trình" })).toHaveAttribute("href", "/roadmaps/a");

  // Đặt khóa khác làm khóa chính.
  await page.getByRole("button", { name: "Thao tác với Tiếng Nhật" }).click();
  await page.getByRole("button", { name: "Đặt làm khóa chính" }).click();
  await expect(ticket).toContainText("Tiếng Nhật");
  await expect(otherRow(page, "Fullstack .NET")).toBeVisible();

  await page.getByRole("button", { name: "Thao tác với Fullstack .NET" }).click();
  await page.getByRole("button", { name: "Bắt đầu lại" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fullstack .NET" })).toBeVisible();
  await expect(page).toHaveURL(/\/roadmaps\/a$/);

  await page.goto("/roadmaps");
  await ticket.getByRole("link", { name: "Học tiếp: Bài của Fullstack .NET" }).click();
  await expect(page).toHaveURL(/\/items\/bai-a$/);
  expect(server.calls).toEqual(["POST roadmaps/a/restart"]);
});

test("bấm lần nữa khi máy chủ đã trả lời nhưng trang chưa kịp chuyển thì vẫn chỉ gửi một lệnh", async ({ page }) => {
  const server = await fakeCourses(page, three());
  await page.goto("/roadmaps");
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(/\/roadmaps\/a(\?|$)/, async (route) => {
    if (!route.request().url().includes("/bff/")) await held;
    await route.fallback();
  });
  await page.getByRole("button", { name: "Thao tác với Fullstack .NET" }).click();
  const restart = page.getByRole("button", { name: "Bắt đầu lại" });
  const answered = page.waitForResponse("**/bff/api/roadmaps/a/restart");
  await restart.click();
  await (await answered).finished();
  await page.getByRole("button", { name: "Thao tác với Fullstack .NET" }).click();
  await restart.dispatchEvent("click");
  await page.getByRole("button", { name: "Thao tác với Fullstack .NET" }).click();
  await restart.dispatchEvent("click");
  letGo();
  await expect(page).toHaveURL(/\/roadmaps\/a$/);
  expect(server.calls).toEqual(["POST roadmaps/a/restart"]);
});

test("TC-230 đổi khóa từ bài học: hai chạm tới bài nên học tiếp; bàn phím mở được, Esc trả con trỏ về nút", async ({ page }) => {
  await fakeCourses(page, [...three(), course("d", "english", "Tiếng Anh", 5, "paused")]);
  await page.goto("/items/bai-a");
  const button = page.getByRole("button", { name: "Đổi khóa" });
  await button.press("Enter");
  const list = page.locator(".course-switcher .actions-list");
  await expect(list.getByRole("button")).toHaveText(["Tiếng Nhật20%. Bài của Tiếng Nhật", "DevOps10%. Bài của DevOps"]);
  await expect(list.getByRole("link", { name: "Xem mọi khóa" })).toHaveAttribute("href", "/roadmaps");
  await expectNoAxeViolations(page, ".course-switcher");
  await expectNoSidewaysScroll(page);
  await expect(list).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await list.getByRole("button", { name: /Tiếng Nhật/ }).click();
  await expect(page).toHaveURL(/\/items\/bai-b$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bài của Tiếng Nhật");
});

test("TC-230 khóa vừa bị xóa ở tab khác: báo khóa không còn và tải lại danh sách", async ({ page }) => {
  const server = await fakeCourses(page, three());
  await page.goto("/roadmaps/a");
  await page.getByRole("button", { name: "Đổi khóa" }).click();
  const japanese = page.locator(".course-switcher").getByRole("button", { name: /Tiếng Nhật/ });
  await expect(japanese).toBeVisible();
  server.courses = server.courses.filter(({ id }) => id !== "b");
  await japanese.click();
  await expect(page.getByText("Khóa Tiếng Nhật không còn trong danh sách đang học.")).toBeVisible();
  await expect(page).toHaveURL(/\/roadmaps\/a$/);
  await page.getByRole("button", { name: "Đổi khóa" }).click();
  await expect(page.locator(".course-switcher").getByRole("button", { name: /DevOps/ })).toBeVisible();
  await expect(japanese).toHaveCount(0);
});

test("TC-231 tạm dừng: rời Tổng quan, giữ phần trăm và thứ tự; Hoàn tác và Học tiếp đều cho học lại", async ({ page }) => {
  const server = await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const pause = async () => {
    await page.getByRole("button", { name: "Thao tác với Tiếng Nhật" }).click();
    await page.getByRole("button", { name: "Tạm dừng", exact: true }).click();
    await expect(otherRow(page, "Tiếng Nhật")).toContainText("Tạm dừng ở 20%");
  };
  await pause();
  await expect(page.getByRole("region", { name: "Các khóa đang học khác" }).locator("h3")).toHaveText(["Tiếng Nhật", "DevOps"]);
  await expect(page.getByText("Đã tạm dừng Tiếng Nhật. Tiến độ giữ nguyên.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(otherRow(page, "Tiếng Nhật")).toContainText("Đang học 20%");
  await pause();
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "DevOps" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tiếng Nhật" })).toHaveCount(0);
  await page.goto("/roadmaps");
  await otherRow(page, "Tiếng Nhật").getByRole("button", { name: "Học tiếp" }).click();
  await expect(page).toHaveURL(/\/items\/bai-b$/);
  expect(server.calls).toEqual(["pause", "resume", "pause", "resume"].map((action) => `POST roadmaps/b/${action}`));
});

test("TC-233 xem thử: đọc được bài và link, không có ô tích, không tạo lộ trình; bài không có thì báo", async ({ page }) => {
  const server = await fakeCourses(page, []);
  await page.route("**/bff/api/roadmap-templates/*/items/*", (route) => {
    const number = Number(route.request().url().split("/").pop());
    if (number > 2) return route.fulfill({ status: 404, json: problem(404, "not_found").body });
    return route.fulfill({
      json: {
        templateId: "fullstack-dotnet", templateTitle: "Fullstack .NET", number, itemCount: 2, weekPosition: number, weekName: "Mở đầu",
        title: `Bài thử ${number}`, descriptionMd: "Học để làm gì.\n\n**Xong khi:** đọc xong.\n\n# Thử nhanh\n\n1. Hỏi gì?\n\n**Đáp án:**\n\n1. Đáp án mẫu.", resourceUrl: "https://learn.microsoft.com/dotnet/",
      },
    });
  });
  await page.goto("/roadmaps");
  await catalogRows(page).filter({ hasText: "Fullstack .NET" }).click();
  await catalog(page).getByRole("link", { name: "Xem thử bài đầu" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bài thử 1");
  await expect(page.getByText("Đọc xong.")).toBeVisible();
  await expect(page.getByText("Đáp án mẫu.")).toBeHidden();
  await page.getByText("Xem đáp án").click();
  await expect(page.getByText("Đáp án mẫu.")).toBeVisible();
  await expect(page.getByRole("link", { name: /learn\.microsoft\.com/ })).toBeVisible();
  await expect(page.getByRole("main").locator("input")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Bài sau" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bài thử 2");
  await expect(page.getByRole("link", { name: "Bài sau" })).toHaveCount(0);
  expect(server.calls).toEqual([]);
  await page.goto("/roadmaps/preview/fullstack-dotnet/99");
  await expect(page.getByText("Không tìm thấy nội dung này. Có thể nó đã bị xóa ở nơi khác.")).toBeVisible();
});

test("TC-234 Tổng quan nhiều khóa và nhắc khi bắt đầu khóa thứ tư", async ({ page }) => {
  const server = await fakeCourses(page, [...three(), course("d", "english", "Tiếng Anh", 100, "done")]);
  await page.goto("/dashboard");
  await expect(page.locator("section.roadmap")).toHaveCount(1);
  await expect(page.locator("section.roadmap").getByRole("heading", { level: 2 })).toHaveText("Fullstack .NET");
  const rows = page.locator(".other-courses li");
  await expect(rows.getByRole("heading")).toHaveText(["Tiếng Nhật", "DevOps"]);
  await expect(rows.first()).toContainText("20%");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await rows.first().getByRole("link", { name: "Học tiếp" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bài của Tiếng Nhật" })).toBeVisible();
  await expect(page).toHaveURL(/\/items\/bai-b$/);

  await page.goto("/roadmaps");
  await catalogRows(page).filter({ hasText: "Tiếng Trung" }).click();
  await expect(catalog(page).getByText("Bạn đang học 3 khóa.")).toBeVisible();
  await catalog(page).getByRole("button", { name: "Bắt đầu khóa này" }).click();
  await expect(page).toHaveURL(/\/roadmaps\/moi$/);
  expect(server.calls).toEqual(["POST roadmaps/from-template"]);
});

test("mọi khóa đang tạm dừng: Tổng quan mời học lại, không mời tạo lộ trình đầu tiên", async ({ page }) => {
  await fakeCourses(page, [course("a", "devops", "DevOps", 30, "paused")]);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Mọi khóa đang tạm dừng" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tạo lộ trình đầu tiên" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("360x780: nút học tiếp nằm gọn trong màn đầu; chưa có khóa hiện hai cửa Lập trình và Ngoại ngữ", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const cta = primaryTicket(page).getByRole("link", { name: /Học tiếp:/ });
  await expect(cta).toBeVisible();
  const box = (await cta.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(720);
  await expectNoSidewaysScroll(page);

  await fakeCourses(page, []);
  await page.goto("/roadmaps");
  await expect(page.getByRole("heading", { name: "Bạn muốn học gì?" })).toBeVisible();
  await page.getByRole("group", { name: "Chọn hướng học" }).getByRole("button", { name: /Lập trình/ }).click();
  await expect(page.getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("liên kết nhập PDF chỉ hiện khi máy chủ bật AI", async ({ page }) => {
  await fakeCourses(page, three(), false);
  await page.goto("/roadmaps");
  await expect(page.getByRole("heading", { name: "Tự tạo lộ trình" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nhập lộ trình từ PDF" })).toHaveCount(0);

  await fakeCourses(page, three(), true);
  await page.goto("/roadmaps");
  await expect(page.getByRole("link", { name: "Nhập lộ trình từ PDF" })).toHaveAttribute("href", "/roadmaps/import-pdf");
});
