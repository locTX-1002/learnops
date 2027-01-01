import type { Locator, Page } from "@playwright/test";
import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

const item = (id: string, title: string, status: string, facts: object = {}) => ({
  id,
  title,
  status,
  version: 1,
  noteCount: 0,
  errorLogCount: 0,
  ...facts,
});
const week = (position: number, name: string | null, state: string, doneCount: number, totalCount: number) => ({
  id: `w${position}`,
  position,
  name,
  state,
  percent: totalCount === 0 ? null : Math.floor((100 * doneCount) / totalCount),
  doneCount,
  totalCount,
});
const overview = {
  errorLogsLast7Days: 5,
  roadmaps: [
    {
      id: "r1",
      title: "Fullstack .NET",
      status: "studying",
      nextStep: { type: "item", id: "i2", title: "Truy vấn N+1", weekPosition: 2 },
      percent: 50,
      doneCount: 3,
      totalCount: 6,
      currentWeek: {
        id: "w2",
        position: 2,
        name: "EF Core",
        items: [
          item("i1", "Quan hệ một-nhiều", "done", { noteCount: 2, errorLogCount: 1 }),
          item("i2", "Truy vấn N+1", "in_progress"),
        ],
      },
      weeks: [week(1, "Nền tảng", "done", 2, 2), week(2, "EF Core", "current", 1, 2), week(3, null, "todo", 0, 2), week(4, null, "empty", 0, 0)],
    },
  ],
};

async function openDashboard(page: Page, overviews: Reply[]) {
  let loads = 0;
  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư" } }));
  await page.route("**/bff/api/dashboard", (route) => {
    const reply = overviews[Math.min(loads++, overviews.length - 1)]!;
    return route.fulfill({ status: reply.status, json: reply.body ?? {} });
  });
  await page.goto("/dashboard");
}

async function mockItem(page: Page, reply: Reply) {
  const sent: unknown[] = [];
  await page.route("**/bff/api/items/*", async (route) => {
    sent.push([route.request().method(), route.request().postDataJSON()]);
    await route.fulfill({ status: reply.status, json: reply.body ?? {} });
  });
  return sent;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`TC-13 Tổng quan ${colorScheme}: đủ phần trăm, tuần, số lỗi; axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openDashboard(page, [{ status: 200, body: overview }]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chào Minh Thư");
    await expect(page.getByText("7 ngày qua bạn đã ghi lại 5 lỗi.")).toBeVisible();
    await expect(page.getByText("50% 3/6 bài xong")).toBeVisible();
    await expect(page.getByRole("link", { name: "Học tiếp: Truy vấn N+1" })).toHaveAttribute("href", "/items/i2");
    await expect(page.getByRole("list", { name: "Các tuần" }).getByRole("listitem")).toHaveText([
      "Tuần 1: Nền tảngđã xong",
      "Tuần 2: EF Core50%",
      "Tuần 30%",
      "Tuần 4chưa có bài",
    ]);
    await expect(page.getByText("2 ghi chú, 1 lỗi")).toBeVisible();
    await expect(page.locator(".track-train")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("đường ray: tàu đỗ ở tuần đang học và nằm trong khung; vuốt ngang được; chạm một ga thì mở tuần đó", async ({ page }) => {
  const weeks = Array.from({ length: 10 }, (_, i) => week(i + 1, `Chủ đề ${i + 1}`, i < 6 ? "done" : i === 6 ? "current" : "todo", i < 6 ? 2 : 0, 2));
  const roadmap = { ...overview.roadmaps[0]!, currentWeek: { ...overview.roadmaps[0]!.currentWeek, id: "w7", position: 7 }, weeks };
  await page.setViewportSize({ width: 360, height: 740 });
  await openDashboard(page, [{ status: 200, body: { ...overview, roadmaps: [roadmap] } }]);
  const track = page.locator(".track-line");
  await track.scrollIntoViewIfNeeded();
  const stop = (position: number) => track.locator(".track-stop").nth(position - 1);
  const middle = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    return box.x + box.width / 2;
  };
  await expect.poll(async () => Math.abs((await middle(track.locator(".track-train"))) - (await middle(stop(7))))).toBeLessThan(2);
  expect(Math.abs((await middle(stop(7))) - 180)).toBeLessThan(3);
  await expect(stop(1)).not.toBeInViewport();
  await track.evaluate((element) => (element.scrollLeft = 0));
  await expect(stop(1)).toBeInViewport();
  await expect(stop(3)).toHaveAttribute("href", "/roadmaps/r1#week-w3");
  await expectNoSidewaysScroll(page);
});

test("TC-12 tích mục cuối: phần trăm đổi ngay, tuần xong vẫn bỏ tích được rồi mới sang tuần sau", async ({ page }) => {
  await openDashboard(page, [
    { status: 200, body: overview },
    { status: 200, body: { ...overview, roadmaps: [{ ...overview.roadmaps[0], currentWeek: { id: "w3", position: 3, name: "Xác thực", items: [] } }] } },
  ]);
  const sent = await mockItem(page, {
    status: 200,
    body: { id: "i2", status: "done", version: 2, weekPercent: 100, roadmapPercent: 66 },
  });
  await page.getByRole("checkbox", { name: "Truy vấn N+1" }).click();
  await expect(page.getByText("66% 4/6 bài xong")).toBeVisible();
  await expect(page.getByText("Bạn đã học xong tuần này.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Truy vấn N+1" })).toBeChecked();
  expect(sent).toEqual([["PATCH", { status: "done", version: 1 }]]);
  await page.getByRole("button", { name: "Sang tuần sau" }).click();
  await expect(page.getByRole("heading", { name: "Tuần 3: Xác thực" })).toBeVisible();
});

test("BR-50 xong hết mục mà chưa nộp bài: nói rõ còn bài tập, không mời sang tuần sau", async ({ page }) => {
  const withHomework = structuredClone(overview) as typeof overview & { roadmaps: { currentWeek: { homework?: object } }[] };
  withHomework.roadmaps[0]!.currentWeek.homework = { id: "h1", isSubmitted: false };
  await openDashboard(page, [{ status: 200, body: withHomework }]);
  await mockItem(page, { status: 200, body: { id: "i2", status: "done", version: 2, weekPercent: 100, roadmapPercent: 66 } });
  await page.getByRole("checkbox", { name: "Truy vấn N+1" }).click();
  await expect(page.getByText("Bạn đã học hết bài tuần này, chỉ còn bài tập chưa nộp.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Các tuần" }).getByRole("listitem").nth(1)).toHaveText("Tuần 2: EF Corechưa nộp bài");
  await expect(page.getByRole("link", { name: "Bài tập về nhà" })).toHaveAttribute("href", "/homeworks/h1");
  await expect(page.getByRole("button", { name: "Sang tuần sau" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("TC-123 tích rồi bấm lại: bỏ dấu tích, phần trăm về như cũ, gửi đúng phiên bản mới", async ({ page }) => {
  const twoLeft = structuredClone(overview);
  twoLeft.roadmaps[0]!.currentWeek.items[0]!.status = "todo";
  Object.assign(twoLeft.roadmaps[0]!, { percent: 33, doneCount: 2 });
  await openDashboard(page, [{ status: 200, body: twoLeft }]);
  const sent: unknown[] = [];
  await page.route("**/bff/api/items/i1", async (route) => {
    const body = route.request().postDataJSON() as { status: string; version: number };
    sent.push(body);
    const done = body.status === "done";
    await route.fulfill({
      json: { id: "i1", status: body.status, version: body.version + 1, weekPercent: done ? 50 : 0, roadmapPercent: done ? 50 : 33 },
    });
  });
  const box = page.getByRole("checkbox", { name: "Quan hệ một-nhiều" });
  await box.click();
  await expect(page.getByText("50% 3/6 bài xong")).toBeVisible();
  await expect(box).toBeChecked();
  await box.click();
  await expect(page.getByText("33% 2/6 bài xong")).toBeVisible();
  await expect(box).not.toBeChecked();
  expect(sent).toEqual([{ status: "done", version: 1 }, { status: "todo", version: 2 }]);
});

test("mục vừa bị sửa ở tab khác: báo rõ, tải bản mới và không giữ dấu tích sai", async ({ page }) => {
  await openDashboard(page, [{ status: 200, body: overview }]);
  await mockItem(page, problem(409, "version_conflict", { currentVersion: 4 }));
  await page.getByRole("checkbox", { name: "Truy vấn N+1" }).click();
  await expect(page.getByText("Bài này vừa được sửa ở nơi khác.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Truy vấn N+1" })).not.toBeChecked();
});

test("TC-116 chưa có lộ trình: lời dẫn, kiểm tên, tạo xong thì hiện lộ trình", async ({ page }) => {
  await openDashboard(page, [{ status: 200, body: { roadmaps: [], errorLogsLast7Days: 0 } }, { status: 200, body: overview }]);
  const sent: unknown[] = [];
  await page.route("**/bff/api/roadmaps", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: [] } });
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { id: "r1" } });
  });
  await page.getByText("Tự tạo lộ trình", { exact: true }).click();
  const create = page.getByRole("button", { name: "Tạo lộ trình" });
  await create.click();
  await expect(page.getByText("Nhập tên từ 1 đến 200 ký tự.")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByLabel("Tên lộ trình").fill("  Fullstack .NET ");
  await expectNoAxeViolations(page);
  await create.click();
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  expect(sent).toEqual([{ title: "Fullstack .NET" }]);
});

test("API chưa trả lời thì báo và tải lại được; hết phiên thì về đăng nhập", async ({ page }) => {
  await openDashboard(page, [problem(503, "api_unavailable"), { status: 200, body: overview }, problem(401, "unauthenticated")]);
  await expect(page.getByRole("alert").filter({ hasText: "Chưa kết nối được máy chủ" })).toBeVisible();
  await page.getByRole("button", { name: "Tải lại" }).click();
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fdashboard$/);
});

test("máy chủ ngủ dậy chậm thì nói rõ đang chờ gì, có dữ liệu thì lời báo tự mất", async ({ page }) => {
  // Khung chờ nhấp nháy mãi, mà soát axe thì chờ mọi hiệu ứng dừng.
  await page.emulateMedia({ reducedMotion: "reduce" });
  let wake = () => {};
  const awake = new Promise<void>((resolve) => (wake = resolve));
  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    await awake;
    await route.fulfill({ json: route.request().url().endsWith("/dashboard") ? overview : { displayName: "Minh Thư", items: [] } });
  });
  await page.goto("/dashboard");
  const note = page.getByText("Máy chủ vừa nghỉ vì vắng người");
  await expect(note).toBeVisible({ timeout: 10_000 });
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
  wake();
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("chưa có cookie phiên thì vào thẳng trang đăng nhập", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fdashboard$/);
});

test("bấm menu thì chuyển trang ngay cả khi máy chủ web chưa kịp trả lời", async ({ page }) => {
  await openDashboard(page, [{ status: 200, body: overview }]);
  await page.route("**/bff/api/notes*", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  // Từ đây mọi lần xin khung trang đều treo, như lúc máy chủ đang bận.
  await page.route(/[?&]_rsc=/, () => {});
  await page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole("link", { name: "Sổ tay" })).toHaveAttribute("aria-current", "page");
});

const details = {
  id: "i2",
  weekId: "w2",
  roadmapId: "r1",
  title: "Truy vấn N+1",
  descriptionMd: "Mỗi dòng gọi thêm một truy vấn thì trang chậm dần.\n\n**Xong khi:** trang danh sách chỉ chạy một truy vấn.\n\n[Loading Related Data](https://learn.microsoft.com/ef/core/querying/related-data/)",
  resourceUrl: "https://www.example.com/n-plus-1",
  status: "in_progress",
  version: 1,
  notes: [{ id: "n1", displayTitle: "Include và Select" }],
  errorLogs: [{ id: "e1", symptom: "Trang danh sách mất 4 giây" }],
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`TC-210 Tổng quan ${colorScheme}: mở mục tại chỗ thấy cách làm, tài liệu, ghi chú, lỗi; đóng lại được`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openDashboard(page, [{ status: 200, body: overview }]);
    const sent = await mockItem(page, { status: 200, body: details });
    const show = page.getByRole("button", { name: "Xem cách làm: Truy vấn N+1" });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    expect(sent).toEqual([]);
    await show.click();
    await expect(page.getByText("trang danh sách chỉ chạy một truy vấn.")).toBeVisible();
    await expect(page.getByRole("link", { name: "example.com" })).toHaveAttribute("href", "https://www.example.com/n-plus-1");
    await expect(page.getByRole("link", { name: "Loading Related Data" })).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: "Include và Select" })).toHaveAttribute("href", "/notes/n1");
    await expect(page.getByRole("link", { name: "Trang danh sách mất 4 giây" })).toHaveAttribute("href", "/error-logs/e1");
    await expect(page.getByRole("link", { name: "Ghi lỗi" })).toHaveAttribute("href", "/error-logs/new?itemId=i2");
    await expect(page.getByRole("link", { name: "Mở trang bài học" })).toHaveAttribute("href", "/items/i2");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Thu gọn: Truy vấn N+1" }).click();
    await expect(page.getByRole("link", { name: "example.com" })).toBeHidden();
    await expect(page.getByRole("checkbox", { name: "Truy vấn N+1" })).not.toBeChecked();
    expect(sent).toEqual([["GET", null]]);
  });
}

test("TC-210 mục chưa có hướng dẫn, link sai và lúc tải lỗi đều nói rõ, không để trống", async ({ page }) => {
  await openDashboard(page, [{ status: 200, body: overview }]);
  await mockItem(page, { status: 200, body: { ...details, descriptionMd: null, resourceUrl: "javascript:alert(1)", notes: [], errorLogs: [] } });
  await page.getByRole("button", { name: "Xem cách làm: Truy vấn N+1" }).click();
  await expect(page.getByText("Bài này chưa có hướng dẫn hay tài liệu.")).toBeVisible();
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
  await mockItem(page, problem(503, "api_unavailable"));
  await page.getByRole("button", { name: "Xem cách làm: Quan hệ một-nhiều" }).click();
  await expect(page.getByText("Chưa kết nối được máy chủ.")).toBeVisible();
});

test.describe("hành trình đoàn tàu", () => {
  // Máy CI vẽ 3D bằng CPU: cùng một bài đo được từ 34 tới 60 giây tùy máy, sát trần 60 giây mặc định.
  test.slow();
  test.skip(({ browserName }) => browserName !== "chromium" && Boolean(process.env.CI), "Máy CI không có card đồ họa: vẽ bằng CPU quá chậm");

  test("Tổng quan vẽ hành trình; giấy bên cạnh đủ nội dung cũ; axe sạch, không cuộn ngang", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await openDashboard(page, [{ status: 200, body: overview }]);
    await expect(page.locator(".journey-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    await expect(page.locator(".journey-labels > span")).toHaveText(["Tuần 1Nền tảng", "Tuần 2EF Core", "Tuần 3", "Tuần 4", "Ga cuối"]);
    await expect(page.locator(".journey-labels [data-state=current]")).toHaveText("Tuần 2EF Core");
    await expect(page.getByText("Tàu đang ở tuần 2")).toBeVisible();
    await expect(page.getByRole("list", { name: "Các tuần" }).getByRole("listitem")).toHaveCount(4);
    // Nút Học tiếp mở đúng mục đầu tiên chưa xong.
    await expect(page.getByRole("link", { name: "Học tiếp: Truy vấn N+1" })).toHaveAttribute("href", "/items/i2");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });

  test("lộ trình 10 tuần tên dài: nhãn không đè nhau, không đè lời mời, không bị cắt", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await allowSoftwareWebGl(page);
    const long = structuredClone(overview);
    long.roadmaps[0]!.weeks = Array.from({ length: 10 }, (_, i) => ({
      ...overview.roadmaps[0]!.weeks[1]!,
      id: `w${i + 1}`,
      position: i + 1,
      name: "Đăng nhập và phân quyền",
    }));
    await openDashboard(page, [{ status: 200, body: long }]);
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await expect(page.locator(".journey-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
      await expect
        .poll(() =>
          page.evaluate(() => {
            const stage = document.querySelector(".journey-stage")!.getBoundingClientRect();
            const shown = [...document.querySelectorAll<HTMLElement>(".journey-labels > span, .journey-hint")]
              .filter((label) => label.checkVisibility({ visibilityProperty: true }))
              .map((label) => ({ name: label.innerText, box: label.getBoundingClientRect() }));
            const cut = shown.filter(({ box }) => box.top < stage.top || box.bottom > stage.bottom || box.left < 0);
            const covered = shown.filter(({ box }, i) =>
              shown.some(
                ({ box: other }, j) =>
                  i !== j && box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom,
              ),
            );
            return { few: shown.length < 8, bad: [...cut, ...covered].map(({ name }) => name) };
          }),
        )
        .toEqual({ few: false, bad: [] });
    }
  });

  /** Tâm của một nhãn ga, tính theo màn hình. Cảnh vẽ xong thì nhãn mới đứng yên. */
  async function labelAt(page: Page, text: string) {
    const label = page.locator(".journey-labels > span").filter({ hasText: text });
    await expect(label).toBeVisible({ timeout: 30_000 });
    // Trên điện thoại bản đồ nằm dưới thẻ Hôm nay: cuộn tới ga, tránh bấm trúng thanh điều hướng.
    await label.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const box = (await label.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y };
  }

  test("bấm một ga: tàu chạy tới, thẻ ga có link mở tuần; Esc thì tàu về ga đang học", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await allowSoftwareWebGl(page);
    await openDashboard(page, [{ status: 200, body: overview }]);
    const canvas = page.locator(".journey-canvas");
    await expect(canvas).toHaveAttribute("data-station", "1", { timeout: 30_000 });
    await expect(page.getByText("Bài nào học xong thì kéo thùng hàng của bài đó lên tàu")).toBeVisible();
    const third = await labelAt(page, "Tuần 3");
    await page.mouse.click(third.x, third.y);
    const card = page.locator(".station-card");
    await expect(card).toContainText("0/2 bài xong");
    await expect(card.getByRole("link", { name: "Mở tuần 3" })).toHaveAttribute("href", "/roadmaps/r1#week-w3");
    await expect(canvas).toHaveAttribute("data-station", "2");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.keyboard.press("Escape");
    await expect(card).toBeEmpty();
    await expect(canvas).toHaveAttribute("data-station", "1");
  });

  test("kéo tàu lùi về ga trước rồi thả: tàu dừng ở ga đó, bấm nút thì về ga đang học", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await allowSoftwareWebGl(page);
    await openDashboard(page, [{ status: 200, body: overview }]);
    const canvas = page.locator(".journey-canvas");
    await expect(canvas).toHaveAttribute("data-station", "1", { timeout: 30_000 });
    const [first, second] = [await labelAt(page, "Tuần 1"), await labelAt(page, "Tuần 2")];
    // Ray nằm ngay trên nhãn.
    await page.mouse.move(second.x, second.top - 14);
    await expect(canvas).toHaveCSS("cursor", "grab");
    await page.mouse.down();
    await page.mouse.move(first.x, first.top - 14, { steps: 12 });
    await expect(canvas).toHaveAttribute("data-station", "0");
    await page.mouse.up();
    const card = page.locator(".station-card");
    await expect(card.getByRole("link", { name: "Mở tuần 1" })).toBeVisible();
    await card.getByRole("button", { name: "Về ga đang học" }).click();
    await expect(canvas).toHaveAttribute("data-station", "1");
  });

  /** Rê chuột quanh sân ga tới khi tên bài hiện lên. */
  async function crateAt(page: Page, title: string) {
    const station = await labelAt(page, "Tuần 2");
    const tag = page.locator(".crate-tag");
    for (let y = station.top - 80; y < station.top; y += 7) {
      for (let x = station.x - 150; x < station.x + 80; x += 9) {
        await page.mouse.move(x, y);
        if ((await tag.isVisible()) && (await tag.textContent()) === title) return { x, y };
      }
    }
    throw new Error(`Không thấy thùng hàng "${title}"`);
  }

  for (const isSaved of [true, false]) {
    test(`kéo thùng hàng lên tàu, ${isSaved ? "lưu được thì mục được tích" : "lưu hỏng thì báo và thùng về sân ga"}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await allowSoftwareWebGl(page);
      await openDashboard(page, [{ status: 200, body: overview }]);
      const sent = await mockItem(
        page,
        isSaved ? { status: 200, body: { id: "i2", status: "done", version: 2, weekPercent: 100, roadmapPercent: 66 } } : problem(503, "api_unavailable"),
      );
      await expect(page.locator(".journey-canvas")).toHaveAttribute("data-station", "1", { timeout: 30_000 });
      const station = await labelAt(page, "Tuần 2");
      const crate = await crateAt(page, "Truy vấn N+1");
      await page.mouse.down();
      await page.mouse.move(station.x - 10, station.top - 14, { steps: 10 });
      await page.mouse.up();
      await expect.poll(() => sent).toEqual([["PATCH", { status: "done", version: 1 }]]);
      const box = page.getByRole("checkbox", { name: "Truy vấn N+1" });
      await expect(box).toBeChecked({ checked: isSaved });
      if (isSaved) return;
      await expect(page.getByText("Chưa kết nối được máy chủ.")).toBeVisible();
      const back = await crateAt(page, "Truy vấn N+1");
      expect(Math.abs(back.x - crate.x)).toBeLessThan(12);
    });
  }

  test("mất WebGL thì thử lại một lần rồi chuyển sang hình nhẹ, vẫn tích được mục", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await openDashboard(page, [{ status: 200, body: overview }]);
    const canvas = page.locator(".journey-canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    // Mất lần đầu thì dựng lại cảnh trên khung mới, mất lần nữa mới về đường ray phẳng.
    await canvas.evaluate((element) => {
      element.setAttribute("data-old", "");
      element.dispatchEvent(new Event("webglcontextlost"));
    });
    await expect(page.locator(".journey-canvas:not([data-old])")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    await canvas.evaluate((element) => element.dispatchEvent(new Event("webglcontextlost")));
    await expect(canvas).toHaveCount(0);
    await expect(page.locator(".track-line")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Truy vấn N+1" })).toBeVisible();
  });
});
