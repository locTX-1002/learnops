import type { Page } from "@playwright/test";
import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test } from "./support";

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
const course = (
  id: string,
  templateId: string,
  title: string,
  doneCount: number,
  totalCount: number,
  status = "studying",
  weekPosition = 1,
): Course => ({
  id,
  templateId,
  title,
  percent: totalCount === 0 ? 0 : Math.floor((100 * doneCount) / totalCount),
  doneCount,
  totalCount,
  status,
  nextStep: status === "done" ? null : { type: "item", id: `bai-${id}`, title: `Bài của ${title}`, weekPosition },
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
      server.courses.unshift(course("moi", templateId, "Khóa mới", 0, 2));
      return route.fulfill({ status: 201, json: { id: "moi" } });
    }
    const found = server.courses.find((entry) => entry.id === id || `bai-${entry.id}` === id);
    if (resource === "items" && found) return route.fulfill({ json: lesson(id!, found.id, `Bài của ${found.title}`) });
    if (resource === "roadmaps" && found) {
      if (action === "notebook") return route.fulfill({ json: { lessons: [], mistakes: [] } });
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
  course("a", "fullstack-dotnet", "Fullstack .NET", 4, 29, "studying", 2),
  course("b", "japanese", "Tiếng Nhật", 2, 10),
  course("c", "devops", "DevOps", 1, 10),
];
const catalog = (page: Page) => page.getByRole("region", { name: "Các khóa học khác" });
const allCatalog = (page: Page) => page.getByRole("region", { name: "Tất cả khóa học" });
const catalogRows = (page: Page) => catalog(page).locator("ul > li > button[aria-expanded]");
const allCatalogRows = (page: Page) => allCatalog(page).locator("ul > li > button[aria-expanded]");
const primaryTicket = (page: Page) => page.getByRole("article", { name: "Khóa đang học chính" });
const otherRow = (page: Page, title: string) =>
  page.getByRole("region", { name: "Các khóa đang học khác" }).locator("li").filter({ has: page.getByRole("heading", { name: title }) });

for (const colorScheme of ["light", "dark"] as const) {
  test(`TC-225 ${colorScheme}: một chạm từ Ghi chú tới Khóa học, đủ trạng thái, không lặp khóa đang học`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeCourses(page, [
      course("a", "fullstack-dotnet", "Fullstack .NET", 4, 29, "studying", 2),
      course("b", "japanese", "Tiếng Nhật", 2, 10, "paused"),
      course("c", "devops", "DevOps", 10, 10, "done"),
    ]);
    await page.goto("/notes");
    const nav = page.getByRole("navigation", { name: "Trang chính" });
    await expect(nav.getByRole("link")).toHaveText(["Hôm nay", "Khóa học", "Luyện tập", "Sổ tay"]);
    await nav.getByRole("link", { name: "Khóa học" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Khóa học");
    const ticket = primaryTicket(page);
    await expect(ticket).toContainText("Fullstack .NET");
    await expect(ticket).toContainText("Tuần 2/10 · 4/29 bài xong");
    // Phần trăm tiến độ chỉ xuất hiện đúng một lần trên tờ vé.
    const ticketText = await ticket.innerText();
    expect((ticketText.match(/13%/g) ?? []).length).toBe(1);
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
  // Chưa học khóa nào thì tiêu đề bảng là "Tất cả khóa học".
  await expect(allCatalogRows(page)).toHaveCount(6);
  await page.getByRole("button", { name: "Ngoại ngữ", exact: true }).click();
  await expect(allCatalogRows(page)).toHaveCount(3);
  await expect(allCatalogRows(page).nth(0)).toContainText("Tiếng Anh");
  await expect(allCatalogRows(page).nth(1)).toContainText("Tiếng Trung");
  await expect(allCatalogRows(page).nth(2)).toContainText("Tiếng Nhật");
  await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("tieng nhat");
  await expect(allCatalogRows(page)).toHaveCount(1);
  await expect(allCatalogRows(page).first()).toContainText("Tiếng Nhật");
  await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("khongco");
  await expect(page.getByText("Không có khóa nào khớp với bộ lọc này.")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Bỏ lọc" }).click();
  await expect(allCatalogRows(page)).toHaveCount(6);

  // Ít hơn 6 khóa chưa học thì ẩn ô tìm và nút lọc môn.
  await fakeCourses(page, [course("a", "fullstack-dotnet", "Fullstack .NET", 4, 29, "studying", 2)]);
  await page.goto("/roadmaps");
  await expect(catalogRows(page)).toHaveCount(5);
  await expect(page.getByRole("searchbox", { name: "Tìm khóa học" })).toHaveCount(0);
  await expect(catalog(page).getByRole("group", { name: "Lọc theo môn học" })).toHaveCount(0);
  // Chỉ có một khóa đang học thì ẩn vùng "Các khóa đang học khác".
  await expect(page.getByRole("region", { name: "Các khóa đang học khác" })).toHaveCount(0);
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
  await fakeCourses(page, [...three(), course("d", "english", "Tiếng Anh", 1, 20, "paused")]);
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
  await allCatalogRows(page).filter({ hasText: "Fullstack .NET" }).click();
  await allCatalog(page).getByRole("link", { name: "Xem thử bài đầu" }).click();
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
  const server = await fakeCourses(page, [...three(), course("d", "english", "Tiếng Anh", 10, 10, "done")]);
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
  await fakeCourses(page, [course("a", "devops", "DevOps", 3, 10, "paused")]);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Mọi khóa đang tạm dừng" })).toBeVisible();
  await expect(page.getByText("Tự tạo lộ trình", { exact: true })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("lỗi 503 khi bắt đầu khóa: báo lỗi ngay dưới nút trong màn hình và bấm lại được", async ({ page }) => {
  await fakeCourses(page, three());
  let calls = 0;
  await page.route("**/bff/api/roadmaps/from-template", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 503, json: problem(503, "api_unavailable").body })
      : route.fulfill({ status: 201, json: { id: "moi" } });
  });
  await page.goto("/roadmaps");
  await catalogRows(page).filter({ hasText: "AI Engineer" }).click();
  const startBtn = catalog(page).getByRole("button", { name: "Bắt đầu khóa này" });
  await startBtn.scrollIntoViewIfNeeded();
  // Trang có thể còn đang cuộn mượt: chờ nút đứng yên rồi mới đo.
  let last = -1;
  await expect
    .poll(async () => {
      const { y } = (await startBtn.boundingBox())!;
      const isStill = y === last;
      last = y;
      return isStill;
    }, { intervals: [150] })
    .toBe(true);
  const before = (await startBtn.boundingBox())!;
  await startBtn.click();
  const alert = catalog(page).getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Chưa kết nối được máy chủ.");
  const after = (await startBtn.boundingBox())!;
  const alertBox = (await alert.boundingBox())!;
  const vh = page.viewportSize()!.height;
  // Nút không bị đẩy đi chỗ khác, câu báo nằm ngay dưới nút và trong màn hình.
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
  expect(alertBox.y).toBeGreaterThanOrEqual(after.y + after.height - 2);
  expect(alertBox.y - (after.y + after.height)).toBeLessThan(60);
  expect(alertBox.y).toBeGreaterThanOrEqual(0);
  expect(alertBox.y + alertBox.height).toBeLessThanOrEqual(vh);
  await startBtn.click();
  await expect(page).toHaveURL(/\/roadmaps\/moi$/);
  expect(calls).toBe(2);
});

test("API chậm 3 giây khi bắt đầu khóa: nút đổi chữ không đổi rộng, vé và bảng vẫn hiện", async ({ page }) => {
  await fakeCourses(page, three());
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/bff/api/roadmaps/from-template", async (route) => {
    await gate;
    await route.fulfill({ status: 201, json: { id: "moi" } });
  });
  await page.goto("/roadmaps");
  await catalogRows(page).filter({ hasText: "AI Engineer" }).click();
  const startBtn = catalog(page).getByRole("button", { name: /Bắt đầu khóa này|Đang chuẩn bị khóa/ });
  // Chờ hoạt ảnh mở vé (unfoldTicket 480ms rotateX) xong để đo đúng chiều rộng thật.
  await startBtn.evaluate((el) =>
    Promise.allSettled((el.closest("[id^=panel-]")?.getAnimations() ?? []).map((a) => a.finished)),
  );
  const widthBefore = (await startBtn.boundingBox())!.width;
  await startBtn.click();
  await expect(startBtn).toHaveAttribute("aria-busy", "true");
  await expect(startBtn).toContainText("Đang chuẩn bị khóa...");
  const widthDuring = (await startBtn.boundingBox())!.width;
  expect(Math.abs(widthDuring - widthBefore)).toBeLessThanOrEqual(1);
  // Không có màn tối trống: tờ vé và bảng khóa học vẫn nhìn thấy.
  await expect(primaryTicket(page)).toBeVisible();
  await expect(catalog(page)).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(startBtn).toHaveAttribute("aria-busy", "true");
  release();
  await expect(page).toHaveURL(/\/roadmaps\/moi$/);
});

test("chọn tàu khác thì vé đổi sang khóa đó", async ({ page }) => {
  await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const ticket = primaryTicket(page);
  await expect(ticket).toContainText("Fullstack .NET");
  await expect(ticket.getByRole("link", { name: /Học tiếp:/ })).toBeVisible();

  // Chọn tàu khóa chưa học -> vé hiện "Bắt đầu khóa này" và "Xem thử bài đầu".
  await page.getByRole("group", { name: "Các đoàn tàu" }).getByRole("button", { name: /AI Engineer/ }).click();
  await expect(ticket).toContainText("AI Engineer");
  await expect(ticket.getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
  await expect(ticket.getByRole("link", { name: "Xem thử bài đầu" })).toHaveAttribute("href", "/roadmaps/preview/ai-engineer/1");

  // Chọn lại tàu đang học -> vé đổi về "Học tiếp".
  await page.getByRole("group", { name: "Các đoàn tàu" }).getByRole("button", { name: /Tiếng Nhật/ }).click();
  await expect(ticket).toContainText("Tiếng Nhật");
  await expect(ticket.getByRole("link", { name: "Học tiếp: Bài của Tiếng Nhật" })).toBeVisible();
});

test("360x780: đáy nút Học tiếp nằm trên thanh menu đáy ít nhất 16px; chưa có khóa hiện hai cửa rõ khóa khởi đầu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await fakeCourses(page, three());
  await page.goto("/roadmaps");
  const cta = primaryTicket(page).getByRole("link", { name: /Học tiếp:/ });
  const nav = page.getByRole("navigation", { name: "Trang chính" });
  await expect(cta).toBeVisible();
  await expect(nav).toBeVisible();
  const box = (await cta.boundingBox())!;
  const navBox = (await nav.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(navBox.y - 16);
  await expectNoSidewaysScroll(page);

  await fakeCourses(page, []);
  await page.goto("/roadmaps");
  await expect(page.getByRole("heading", { name: "Bạn muốn học gì?" })).toBeVisible();
  const progDoor = page.getByRole("group", { name: "Chọn hướng học" }).getByRole("button", { name: /Lập trình/ });
  await expect(progDoor).toContainText("Bắt đầu với Fullstack .NET");
  await progDoor.click();
  await expect(page.getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("360x780 có WebGL: đáy nút Học tiếp vẫn nằm trên thanh menu đáy ít nhất 16px", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "Máy CI không có card đồ họa nên Firefox không mở được WebGL");
  await page.setViewportSize({ width: 360, height: 780 });
  await allowSoftwareWebGl(page);
  await fakeCourses(page, three());
  await page.goto("/roadmaps");
  await expect(page.locator("canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  const cta = primaryTicket(page).getByRole("link", { name: /Học tiếp:/ });
  const nav = page.getByRole("navigation", { name: "Trang chính" });
  const box = (await cta.boundingBox())!;
  const navBox = (await nav.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(navBox.y - 16);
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

test("bấm Bắt đầu ở hàng cuối danh sách: trang khóa mở ra từ đầu trang", async ({ page }) => {
  await fakeCourses(page, three());
  await page.route("**/bff/api/roadmaps/from-template", (route) => route.fulfill({ status: 201, json: { id: "moi" } }));
  await page.route("**/bff/api/roadmaps/moi", (route) =>
    route.fulfill({
      json: {
        id: "moi", title: "Khóa vừa nhận", structureVersion: 1, percent: 0, doneCount: 0, totalCount: 60,
        weeks: Array.from({ length: 12 }, (_, week) => ({
          id: `t${week}`, position: week + 1, name: `Chặng ${week + 1}`, version: 1, percent: 0, homework: null,
          items: Array.from({ length: 5 }, (_, n) => ({
            id: `m${week}-${n}`, position: n + 1, title: `Bài ${n + 1}`, status: "todo", version: 1, noteCount: 0, errorLogCount: 0,
          })),
        })),
      },
    }),
  );
  await page.goto("/roadmaps");
  await catalogRows(page).filter({ hasText: "AI Engineer" }).click();
  const start = catalog(page).getByRole("button", { name: "Bắt đầu khóa này" });
  await start.scrollIntoViewIfNeeded();
  await start.click();
  await expect(page.getByRole("heading", { level: 1, name: "Khóa vừa nhận" })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
