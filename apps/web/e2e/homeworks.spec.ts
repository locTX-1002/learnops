import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

const item = (id: string, title: string, status = "todo") => ({
  id, position: 1, title, status, version: 1, noteCount: 0, errorLogCount: 0,
});

/** API giả một bài tập ở tuần 1, tuần 2 chờ nó: giữ phiên bản, từ chối nộp khi thiếu, như API thật. */
async function fakeHomework(page: Page, fields: object = {}) {
  const server = {
    homework: {
      id: "h1", weekId: "w1", weekPosition: 1, weekName: "Truy vấn", roadmapId: "r1",
      briefMd: "Viết **3 câu truy vấn** cho cửa hàng sách.",
      hintStartMd: "Bắt đầu từ bảng `orders`." as string | null,
      hintPitfallMd: "Quên điều kiện nối bảng." as string | null,
      sampleMd: "```sql\nSELECT 1;\n```" as string | null,
      submissionUrl: null as string | null,
      submittedAt: null as string | null,
      version: 1,
      criteria: [
        { id: "c1", title: "Có dùng JOIN", isMet: false, itemId: "i1", itemTitle: "Nối bảng" },
        { id: "c2", title: "Chạy không lỗi", isMet: false, itemId: null, itemTitle: null },
      ] as { id: string; title: string; isMet: boolean; itemId: string | null; itemTitle: string | null }[],
      ...fields,
    } as Record<string, unknown> & { criteria: { id: string; isMet: boolean }[]; version: number; submittedAt: string | null },
    exists: true,
    calls: [] as [string, unknown?][],
    next: null as Reply | null,
  };
  const roadmap = () => ({
    id: "r1", title: "SQL cơ bản", structureVersion: 1, percent: 50, doneCount: 1, totalCount: 2,
    weeks: [
      {
        id: "w1", position: 1, name: "Truy vấn", version: 1, percent: 100, items: [item("i1", "Nối bảng", "done")],
        homework: server.exists ? { id: "h1", isSubmitted: server.homework.submittedAt !== null } : null,
      },
      { id: "w2", position: 2, name: "Chỉ mục", version: 1, percent: 0, items: [item("i2", "Đọc kế hoạch chạy")], homework: null },
    ],
  });
  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    const method = route.request().method();
    if (method === "GET") {
      if (path === "roadmaps") return route.fulfill({ json: { items: [roadmap()] } });
      if (path === "roadmaps/r1") return route.fulfill({ json: roadmap() });
      if (path === "homeworks/h1") return route.fulfill({ json: server.homework });
      return route.fulfill({
        json: {
          ...item("i2", "Đọc kế hoạch chạy"), weekId: "w2", roadmapId: "r1", descriptionMd: null, resourceUrl: null,
          blockingHomeworkId: server.exists && !server.homework.submittedAt ? "h1" : null, notes: [], errorLogs: [],
        },
      });
    }
    const body = route.request().postDataJSON() as Record<string, unknown> | null;
    server.calls.push(body ? [`${method} ${path}`, body] : [`${method} ${path}`]);
    if (server.next) {
      const reply = server.next;
      server.next = null;
      return route.fulfill({ status: reply.status, json: reply.body });
    }
    if (path.startsWith("trash/")) {
      server.exists = true;
      return route.fulfill({ status: 204 });
    }
    if (method === "DELETE") {
      server.exists = false;
      return route.fulfill({ json: { batchId: "b1", undoExpiresAt: "2026-12-28T00:00:10Z" } });
    }
    if (path.includes("/criteria/")) {
      server.homework.criteria.find((criterion) => path.endsWith(criterion.id))!.isMet = body!.isMet as boolean;
      return route.fulfill({ json: server.homework });
    }
    if (path === "weeks/w1/homework") {
      server.exists = true;
      return route.fulfill({ status: 201, json: server.homework });
    }
    const { version, ...changes } = body!;
    if (version !== server.homework.version) return route.fulfill({ status: 409, json: problem(409, "version_conflict").body });
    Object.assign(server.homework, changes, { version: server.homework.version + 1 });
    if (path.endsWith("/submit")) server.homework.submittedAt = "2026-12-28T08:00:00Z";
    return route.fulfill({ json: server.homework });
  });
  return server;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`trang bài tập ${colorScheme}: đề, tiêu chí, ô link; axe sạch, không cuộn ngang, kể cả khi soạn`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeHomework(page, { weekName: "x".repeat(100) });
    await page.goto("/homeworks/h1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bài tập về nhà");
    await expect(page.getByText("3 câu truy vấn")).toBeVisible();
    await page.getByRole("button", { name: "Nộp bài" }).click();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: /^Thao tác với/ }).click();
    await page.getByRole("button", { name: "Sửa bài tập" }).click();
    await expect(page.getByLabel("Tiêu chí 2", { exact: true })).toHaveValue("Chạy không lỗi");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("gợi ý đóng sẵn và mở theo nấc: chưa mở nấc trước thì chưa thấy nấc sau", async ({ page }) => {
  await fakeHomework(page);
  await page.goto("/homeworks/h1");
  await expect(page.getByText("Bắt đầu từ bảng")).toBeHidden();
  await expect(page.getByText("Chỗ dễ sai")).toHaveCount(0);
  await page.getByText("Bắt đầu từ đâu").click();
  await expect(page.getByText("Bắt đầu từ bảng")).toBeVisible();
  await expect(page.getByText("Bài mẫu")).toHaveCount(0);
  await page.getByText("Chỗ dễ sai").click();
  await expect(page.getByText("Bài mẫu")).toBeVisible();
});

test("nộp bài: thiếu link rồi thiếu tiêu chí đều được chỉ ra và không gửi; đủ thì nộp", async ({ page }) => {
  const server = await fakeHomework(page);
  await page.goto("/homeworks/h1");
  const link = page.getByLabel("Link bài làm");
  const submit = page.getByRole("button", { name: "Nộp bài" });
  await submit.click();
  await expect(page.getByText("Bạn chưa dán link bài làm.")).toBeVisible();
  await expect(link).toBeFocused();
  await link.fill("http://khong-an-toan.vn");
  await link.blur();
  await expect(page.getByText("Nhập link bắt đầu bằng https")).toBeVisible();
  expect(server.calls).toEqual([]);

  await link.fill("github.com/ban/bai-1");
  await link.blur();
  await expect(page.getByText("Đã lưu link.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Chạy không lỗi" }).click();
  await expect(page.getByRole("checkbox", { name: "Chạy không lỗi" })).toBeChecked();
  await submit.click();
  await expect(page.getByText("Còn 1 tiêu chí chưa đạt:")).toBeVisible();
  await expect(page.getByRole("link", { name: "Học lại: Nối bảng" })).toHaveAttribute("href", "/items/i1");
  await page.getByRole("checkbox", { name: "Có dùng JOIN" }).click();
  await expect(page.getByText("tiêu chí chưa đạt:")).toHaveCount(0);
  await submit.click();
  await expect(page.getByText(/^Đã nộp .*28 thg 12, 2026/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Đi tiếp lộ trình" })).toHaveAttribute("href", "/roadmaps/r1");
  expect(server.calls).toEqual([
    ["PATCH homeworks/h1", { submissionUrl: "https://github.com/ban/bai-1", version: 1 }],
    ["PATCH homeworks/h1/criteria/c2", { isMet: true }],
    ["PATCH homeworks/h1/criteria/c1", { isMet: true }],
    ["POST homeworks/h1/submit", { submissionUrl: "https://github.com/ban/bai-1", version: 2 }],
  ]);
});

test("dán link rồi bấm Nộp ngay: lưu link và nộp chạy lần lượt, không tự gây xung đột", async ({ page }) => {
  const criteria = [{ id: "c1", title: "Có dùng JOIN", isMet: true, itemId: null, itemTitle: null }];
  const server = await fakeHomework(page, { criteria });
  await page.goto("/homeworks/h1");
  await page.getByLabel("Link bài làm").fill("https://a.vn/1");
  await page.getByRole("button", { name: "Nộp bài" }).click();
  await expect(page.getByText("Đã nộp")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  expect(server.homework.version).toBe(3);
});

test("bài tập vừa sửa ở nơi khác: báo rõ, link đang gõ còn nguyên", async ({ page }) => {
  const server = await fakeHomework(page);
  await page.goto("/homeworks/h1");
  server.next = problem(409, "version_conflict");
  const link = page.getByLabel("Link bài làm");
  await link.fill("https://a.vn/moi");
  await link.blur();
  await expect(page.getByText(/vừa thay đổi ở nơi khác/)).toBeVisible();
  await expect(link).toHaveValue("https://a.vn/moi");
});

/** Trang lộ trình chỉ mở sẵn tuần đang học, nên mở tay tuần cần xem nếu nó đang gập. */
async function openWeek(page: Page, number: number) {
  const toggle = page.locator(".week-toggle").nth(number - 1);
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

test("tuần sau đóng ở trang lộ trình và trang bài học; nộp bài xong thì mở", async ({ page }) => {
  const server = await fakeHomework(page);
  await page.goto("/roadmaps/r1");
  const box = page.getByRole("checkbox", { name: "Đọc kế hoạch chạy" });
  await openWeek(page, 2);
  await expect(page.getByText("Nộp bài tập tuần 1 là tuần này mở.")).toBeVisible();
  await expect(box).toBeDisabled();
  await expect(page.getByRole("region", { name: "Tuần 1: Truy vấn" })).toContainText("chưa nộp bài");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);

  await page.goto("/items/i2");
  await expect(page.getByText("Tuần này chưa mở")).toBeVisible();
  const statusGroup = page.getByRole("group", { name: "Trạng thái" });
  await expect(statusGroup.getByRole("button", { name: "Xong" })).toBeDisabled();
  await expect(statusGroup.getByRole("button", { name: "Đang làm" })).toBeEnabled();
  await expect(page.locator("button.button", { hasText: /^Xong/ })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.getByRole("link", { name: "Mở bài tập đó" }).click();
  // Địa chỉ đổi trước khi trang mới tải xong; đi tiếp lúc đó thì Next mở lại trang này và hủy page.goto. Chờ nội dung chỉ trang này có.
  await expect(page.getByRole("heading", { level: 1, name: "Bài tập về nhà" })).toBeVisible();
  await expect(page).toHaveURL(/\/homeworks\/h1$/);

  server.homework.submittedAt = "2026-12-28T08:00:00Z";
  await page.goto("/roadmaps/r1");
  await openWeek(page, 2);
  await expect(box).toBeEnabled();
  await openWeek(page, 1);
  await expect(page.getByText("đã nộp", { exact: true })).toBeVisible();
});

test("thêm bài tập từ menu của tuần: thiếu thì chỉ ô sai, đủ thì lưu và tuần sau đóng", async ({ page }) => {
  const server = await fakeHomework(page);
  server.exists = false;
  await page.goto("/roadmaps/r1");
  await expect(page.getByRole("checkbox", { name: "Đọc kế hoạch chạy" })).toBeEnabled();
  await page.getByRole("button", { name: "Sửa lộ trình" }).click();
  await page.getByRole("button", { name: "Thao tác với Tuần 1: Truy vấn" }).click();
  await page.getByRole("button", { name: "Thêm bài tập" }).click();
  await page.getByRole("button", { name: "Lưu bài tập" }).click();
  await expect(page.getByText("Nhập đề bài.")).toBeVisible();
  await expect(page.getByLabel("Đề bài")).toBeFocused();
  await page.getByLabel("Đề bài").fill("Viết 3 câu");
  await page.getByLabel("Tiêu chí 1", { exact: true }).fill(" Chạy được ");
  await page.getByLabel("Bài nên học lại khi chưa đạt tiêu chí 1").selectOption("Nối bảng");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Lưu bài tập" }).click();
  await expect(page.getByRole("checkbox", { name: "Đọc kế hoạch chạy" })).toBeDisabled();
  expect(server.calls).toEqual([
    [
      "POST weeks/w1/homework",
      { briefMd: "Viết 3 câu", hintStartMd: "", hintPitfallMd: "", sampleMd: "", criteria: [{ title: "Chạy được", itemId: "i1" }] },
    ],
  ]);
});

test("sửa bài tập: gửi lại id tiêu chí để giữ dấu tích; xóa thì tuần sau mở, hoàn tác thì đóng lại", async ({ page }) => {
  const server = await fakeHomework(page);
  await page.goto("/homeworks/h1");
  await page.getByRole("button", { name: /^Thao tác với/ }).click();
  await page.getByRole("button", { name: "Sửa bài tập" }).click();
  await page.getByRole("button", { name: "Bỏ tiêu chí 2" }).click();
  await page.getByRole("button", { name: "Thêm tiêu chí" }).click();
  await page.getByLabel("Tiêu chí 2", { exact: true }).fill("Có chú thích");
  await page.getByRole("button", { name: "Lưu bài tập" }).click();
  await expect(page.getByRole("form", { name: "Sửa bài tập" })).toHaveCount(0);
  expect(server.calls[0]![1]).toMatchObject({
    criteria: [{ id: "c1", title: "Có dùng JOIN", itemId: "i1" }, { title: "Có chú thích", itemId: null }],
  });

  await page.getByRole("button", { name: /^Thao tác với/ }).click();
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  const box = page.getByRole("checkbox", { name: "Đọc kế hoạch chạy" });
  await expect(box).toBeEnabled();
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  // Hoàn tác tải lại lộ trình, tuần đang học về tuần 1 nên tuần 2 có thể gập lại giữa chừng.
  await expect(async () => {
    await openWeek(page, 2);
    await expect(box).toBeDisabled({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});

test("nộp xong mà tên bài kế tiếp rất dài: nút Học tiếp xuống dòng, trang không cuộn ngang", async ({ page }) => {
  await fakeHomework(page, { submittedAt: "2026-12-28T00:00:00Z", submissionUrl: "https://github.com/a/b" });
  const title = "Viết truy vấn có nhiều điều kiện lồng nhau và đọc kế hoạch chạy của từng truy vấn";
  await page.route("**/bff/api/roadmaps", (route) =>
    route.fulfill({
      json: { items: [{ id: "r1", title: "SQL cơ bản", status: "studying", nextStep: { type: "item", id: "i2", title, weekPosition: 2 } }] },
    }),
  );
  await page.goto("/homeworks/h1");
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await expectNoSidewaysScroll(page);
});
