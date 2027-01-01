import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

interface FakeLog {
  id: string;
  symptom: string;
  rootCauseMd: string | null;
  fixMd: string | null;
  tags: string[];
  itemId: string | null;
  itemTitle: string | null;
  version: number;
  updatedAt: string;
}

const ITEMS: Record<string, string> = { i1: "Quan hệ một-nhiều" };

const mistake = (prompt: string, answer: string, isRemembered = false) => ({
  sourceType: "play_mistake", itemId: "i1", contextTitle: ITEMS.i1, prompt, answer, isRemembered, lastWrongAt: "2026-12-30T03:00:00Z",
});

/** API nhật ký lỗi giả: 409 không kèm bản đang có, POST từ chối mục không còn, như API thật. */
async function fakeErrorLogs(page: Page, logs: Partial<FakeLog>[] = [], mistakes: ReturnType<typeof mistake>[] = []) {
  const server = {
    logs: logs.map((log, index) => ({
      id: `e${index + 1}`, symptom: `Lỗi ${index + 1}`, rootCauseMd: null, fixMd: null, tags: [], itemId: null, itemTitle: null,
      version: 1, updatedAt: "2026-12-27T03:00:00Z", ...log,
    })) as FakeLog[],
    posts: [] as Partial<FakeLog>[],
    puts: [] as Partial<FakeLog>[],
    lists: [] as string[],
    down: null as Reply | null,
    deleted: null as FakeLog | null,
  };
  await fakeSession(page);
  await page.route("**/bff/api/roadmaps", (route) =>
    route.fulfill({ json: { items: ["r1", "r2"].map((id) => ({ id, title: id === "r1" ? "Backend .NET" : "Tiếng Trung", status: "studying", percent: 0, doneCount: 0, totalCount: 2 })) } }),
  );
  await page.route("**/bff/api/roadmaps/*/notebook", (route) =>
    route.fulfill({ json: { lessons: [], mistakes: route.request().url().includes("/r1/") ? mistakes : [] } }),
  );
  await page.route("**/bff/api/items/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (!ITEMS[id]) return route.fulfill({ status: 404, json: problem(404, "not_found").body });
    return route.fulfill({
      json: { id, weekId: "w1", roadmapId: "r1", title: ITEMS[id], descriptionMd: null, resourceUrl: null, status: "todo", version: 1, notes: [],
        errorLogs: server.logs.filter((log) => log.itemId === id).map(({ id: logId, symptom }) => ({ id: logId, symptom })) },
    });
  });
  await page.route("**/bff/api/tags?*", (route) => {
    const prefix = new URL(route.request().url()).searchParams.get("prefix") ?? "";
    const names = [...new Set(server.logs.flatMap((log) => log.tags))].filter((name) => name.startsWith(prefix));
    return route.fulfill({ json: { items: names.map((name) => ({ name, usageCount: 1 })) } });
  });
  await page.route("**/bff/api/trash/batches/b1/undo", (route) => {
    server.logs.unshift(server.deleted!);
    return route.fulfill({ json: {} });
  });
  await page.route(/\/bff\/api\/error-logs(\/|\?|$)/, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = url.pathname.split("/")[4];
    const body = request.postDataJSON() as FakeLog | null;
    if (server.down) return route.fulfill({ status: server.down.status, json: server.down.body });
    if (!id && request.method() === "POST") {
      server.posts.push(body!);
      if (body!.itemId && !ITEMS[body!.itemId]) {
        return route.fulfill({ status: 400, json: problem(400, "validation_failed", { errors: { itemId: ["Bài học không tồn tại."] } }).body });
      }
      server.logs.unshift({ ...body!, id: "moi", itemTitle: ITEMS[body!.itemId ?? ""] ?? null, version: 0, updatedAt: "2026-12-27T04:00:00Z" });
      return route.fulfill({ status: 201, json: { id: "moi", version: 0 } });
    }
    if (!id) {
      server.lists.push(url.search);
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const [tag, itemId] = [url.searchParams.get("tag"), url.searchParams.get("itemId")];
      const items = server.logs.filter((log) => log.symptom.toLowerCase().includes(q) && (!tag || log.tags.includes(tag)) && (!itemId || log.itemId === itemId));
      return route.fulfill({ json: { items, nextCursor: null } });
    }
    const log = server.logs.find((candidate) => candidate.id === id);
    if (!log) return route.fulfill({ status: 404, json: problem(404, "not_found").body });
    if (request.method() === "GET") return route.fulfill({ json: log });
    if (request.method() === "DELETE") {
      server.deleted = log;
      server.logs = server.logs.filter((candidate) => candidate !== log);
      return route.fulfill({ json: { batchId: "b1", undoExpiresAt: "2026-12-27T04:00:10Z" } });
    }
    server.puts.push(body!);
    if (body!.version !== log.version) {
      return route.fulfill({ status: 409, json: problem(409, "version_conflict", { currentVersion: log.version }).body });
    }
    Object.assign(log, body, { version: log.version + 1 });
    return route.fulfill({ json: { id, itemId: log.itemId, version: log.version, updatedAt: log.updatedAt } });
  });
  return server;
}

const symptom = (page: Page) => page.getByRole("textbox", { name: "Hiện tượng" });
const rootCause = (page: Page) => page.getByRole("textbox", { name: "Nguyên nhân gốc, viết bằng markdown" });
const tagBox = (page: Page) => page.getByRole("combobox", { name: "Thêm tag" });
const saveStatus = (page: Page, text: string) => expect(page.locator(".note-bar [role=status]")).toHaveText(text, { timeout: 8_000 });
const NEED_SYMPTOM = "Bạn ghi thêm hiện tượng để lưu nhé. Tạm thời app giữ bản này trên máy bạn.";

for (const colorScheme of ["light", "dark"] as const) {
  test(`nhật ký lỗi ${colorScheme}: danh sách và trang ghi axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeErrorLogs(page, [
      { symptom: "FK lỗi khi migrate", rootCauseMd: "Thiếu `HasForeignKey`", tags: ["ef-core", "migration"], itemId: "i1", itemTitle: ITEMS.i1 },
      { symptom: "x".repeat(200), tags: ["t".repeat(30)] },
    ]);
    await page.goto("/error-logs");
    await expect(page.getByRole("link", { name: "FK lỗi khi migrate" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Sổ tay" }).getByRole("link", { name: "Ghi chú" })).toHaveAttribute("href", "/notes");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("link", { name: "FK lỗi khi migrate" }).click();
    await expect(symptom(page)).toHaveValue("FK lỗi khi migrate");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("chưa có lỗi nào thì hướng dẫn cách ghi; tìm không ra thì nói khác", async ({ page }) => {
  await fakeErrorLogs(page);
  await page.goto("/error-logs");
  await expect(page.getByText("Chưa có lỗi nào.")).toBeVisible();
  await expect(page.getByText("Khóa này chưa có câu nào sai.")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.goto("/error-logs?q=khong-co");
  await expect(page.getByText("Không tìm thấy lỗi nào.")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("khong-co");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`câu chơi sai và câu đã quên tự vào đây kèm đáp án đúng ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeErrorLogs(page, [], [
      ...Array.from({ length: 12 }, (_, i) => mistake(`Câu sai ${i + 1}`, `Đáp án ${i + 1}`)),
      mistake("Câu `COUNT(*)` đếm gì?", "Đếm mọi dòng", true),
    ]);
    await page.goto("/error-logs");
    await expect(page.getByRole("heading", { name: "Chưa nhớ chắc (12)" })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: /^Câu sai 1\D/ })).toContainText("Đáp án đúng Đáp án 1");
    await expect(page.getByRole("link", { name: "Ôn thẻ của khóa này" })).toHaveAttribute("href", "/review?roadmapId=r1");
    await expect(page.getByText("Câu sai 11")).toHaveCount(0);
    await page.getByRole("button", { name: "Xem cả 12 câu" }).click();
    await expect(page.getByText("Câu sai 12")).toBeVisible();
    await page.getByText("Đã nhớ lại được (1)").click();
    await expect(page.getByText("Câu COUNT(*) đếm gì?")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.getByRole("group", { name: "Chọn khóa" }).getByRole("button", { name: "Tiếng Trung" }).click();
    await expect(page.getByText("Khóa này chưa có câu nào sai.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Sổ tay" }).getByRole("link", { name: "Ghi chú" })).toHaveAttribute("href", "/notes?course=r2");
  });
}

test("TC-22 tìm và lọc theo tag, mục học ghi vào địa chỉ trang; Quay lại giữ nguyên", async ({ page }) => {
  const server = await fakeErrorLogs(page, [
    { symptom: "Migrate hỏng", tags: ["ef-core"], itemId: "i1", itemTitle: ITEMS.i1 },
    { symptom: "Migrate treo", tags: ["docker"] },
  ]);
  await page.goto("/error-logs?itemId=i1");
  await expect(page.getByText("Chỉ lỗi của bài Quan hệ một-nhiều.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Migrate treo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Bỏ lọc" }).click();
  await page.getByRole("group", { name: "Lọc theo tag" }).getByRole("button", { name: "docker" }).click();
  await expect(page).toHaveURL(/tag=docker/);
  await expect(page.getByRole("link", { name: "Migrate hỏng" })).toHaveCount(0);
  await page.getByRole("searchbox").fill("treo");
  await expect.poll(() => server.lists.at(-1)).toContain("q=treo");
  await page.getByRole("link", { name: "Migrate treo" }).click();
  await expect(symptom(page)).toHaveValue("Migrate treo");
  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("treo");
  await expect(page.getByText("Chỉ lỗi có tag docker.")).toBeVisible();
});

test("TC-122 chưa có hiện tượng thì chỉ giữ nháp; đóng mở lại vẫn còn; đủ hiện tượng thì tự lưu một bản", async ({ page }) => {
  const server = await fakeErrorLogs(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/error-logs/new");
  await rootCause(page).fill("Thiếu khóa ngoại");
  await saveStatus(page, NEED_SYMPTOM);
  await page.waitForTimeout(2_500);
  expect(server.posts).toEqual([]);
  await page.reload();
  await expect(rootCause(page)).toHaveValue("Thiếu khóa ngoại");
  await page.goto("/error-logs");
  await page.getByRole("link", { name: "Chưa ghi hiện tượng" }).click();
  await expect(rootCause(page)).toHaveValue("Thiếu khóa ngoại");
  await symptom(page).fill("FK lỗi khi migrate");
  await saveStatus(page, "Đã lưu");
  await expect(page).toHaveURL(/\/error-logs\/moi$/);
  await expect(symptom(page)).toBeFocused();
  expect(server.posts).toHaveLength(1);
  await rootCause(page).fill("Thiếu khóa ngoại ở bảng con");
  await expect.poll(() => server.puts.length, { timeout: 8_000 }).toBe(1);
  await saveStatus(page, "Đã lưu");
  expect(server.posts).toHaveLength(1);
  await page.reload();
  await expect(rootCause(page)).toHaveValue("Thiếu khóa ngoại ở bảng con");
  await page.getByRole("link", { name: "Về nhật ký lỗi" }).click();
  await expect(page.getByRole("link", { name: "FK lỗi khi migrate" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Đang viết dở" })).toHaveCount(0);
  await page.getByRole("link", { name: "Ghi lỗi", exact: true }).click();
  await expect(symptom(page)).toHaveValue("");
});

test("TC-122c mất mạng lúc ghi lỗi mới: chữ còn, có mạng lại thì tự lưu", async ({ page }) => {
  const server = await fakeErrorLogs(page);
  await page.goto("/error-logs/new");
  await expect(symptom(page)).toBeVisible();
  server.down = problem(503, "api_unavailable");
  await symptom(page).fill("Mất mạng giữa chừng");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  server.down = null;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await saveStatus(page, "Đã lưu");
  expect(server.logs.map((log) => log.symptom)).toEqual(["Mất mạng giữa chừng"]);
});

test("BR-43 tab cũ còn nháp mà trình duyệt đã đổi sang tài khoản khác: không gửi nháp vào sổ người kia", async ({ page }) => {
  const server = await fakeErrorLogs(page);
  let userId = "u1";
  let asked = 0;
  await page.route("**/bff/session", (route) => {
    asked++;
    return route.fulfill({ json: { userId } });
  });
  await page.goto("/error-logs/new");
  server.down = problem(503, "api_unavailable");
  await symptom(page).fill("Lỗi riêng của A");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  // Rời trang còn lưu thêm một lần: chờ lần đó hỏng hẳn rồi mới đổi tài khoản.
  const lastTry = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/error-logs"));
  await page.getByRole("link", { name: "Về nhật ký lỗi" }).click();
  await lastTry;
  await expect(page.getByText("Chưa kết nối được máy chủ")).toBeVisible();

  userId = "u2";
  server.down = null;
  asked = 0;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(server.logs).toEqual([]);

  userId = "u1";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => server.logs.map((log) => log.symptom)).toEqual(["Lỗi riêng của A"]);
});

test("TC-121 ghi lỗi từ mục học thì gắn sẵn mục đó, bỏ gắn được; mục hiện lại bản ghi", async ({ page }) => {
  const server = await fakeErrorLogs(page);
  await page.goto("/items/i1");
  await page.getByRole("button", { name: "Ghi lỗi" }).click();
  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await slip.getByLabel("Lỗi gì xảy ra?").fill("Sai chiều quan hệ");
  await slip.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();
  expect(server.posts[0]).toMatchObject({ symptom: "Sai chiều quan hệ", itemId: "i1", rootCauseMd: null, tags: [] });
  await page.getByRole("button", { name: "Sổ bài này (1)" }).click();
  await page.getByRole("dialog", { name: "Sổ bài này (1)" }).getByRole("link", { name: /Sai chiều quan hệ/ }).click();
  await expect(page).toHaveURL(/\/error-logs\/moi$/);
  await expect(page.getByRole("link", { name: "Quan hệ một-nhiều" })).toBeVisible();
  await page.getByRole("link", { name: "Quan hệ một-nhiều" }).click();
  await page.getByText("1 lỗi", { exact: true }).click();
  await page.getByRole("link", { name: "Sai chiều quan hệ" }).click();
  await page.getByRole("button", { name: "Bỏ gắn" }).click();
  await expect.poll(() => server.logs[0]!.itemId, { timeout: 8_000 }).toBeNull();
});

test("tag: thêm bằng Enter, dấu phẩy, rời ô; chữ thường, gộp trùng, đủ 10 thì thôi; bỏ được", async ({ page }) => {
  const server = await fakeErrorLogs(page, [{ symptom: "Lỗi", tags: ["docker"] }]);
  await page.goto("/error-logs/e1");
  const tags = page.getByRole("list", { name: "Tag" }).getByRole("listitem");
  await tagBox(page).fill("EF-Core");
  await tagBox(page).press("Enter");
  await tagBox(page).pressSequentially("ef-core,");
  await tagBox(page).fill("migration");
  await symptom(page).click();
  await expect(tags).toHaveCount(3);
  await expect.poll(() => server.logs[0]!.tags, { timeout: 8_000 }).toEqual(["docker", "ef-core", "migration"]);
  await tagBox(page).fill("a, b, c, d, e, f, g, h, i,");
  await expect(tags).toHaveCount(10);
  await expect(page.getByText("Đủ 10 tag.")).toBeVisible();
  await page.getByRole("button", { name: "Bỏ tag docker" }).click();
  await expect(tags).toHaveCount(9);
  await expect(tagBox(page)).toBeVisible();
});

test("TC-91 khối code hiện đúng, script không chạy, máy chủ nhận nguyên văn", async ({ page }) => {
  const server = await fakeErrorLogs(page, [{ symptom: "XSS" }]);
  await page.goto("/error-logs/e1");
  const text = "```csharp\nb.HasOne(x => x.Bai);\n```\n<script>window.hong = 1</script><img src=x onerror=\"window.hong = 1\">";
  await rootCause(page).fill(text);
  const toPreview = page.getByRole("button", { name: "Xem trước", exact: true });
  if (await toPreview.isVisible()) await toPreview.click();
  await expect(page.locator(".note-preview pre code")).toHaveText(/b\.HasOne\(x => x\.Bai\);/);
  await expect(page.locator(".note-preview img, .note-preview script")).toHaveCount(0);
  await expect.poll(() => server.logs[0]!.rootCauseMd, { timeout: 8_000 }).toBe(text);
  expect(await page.evaluate(() => "hong" in window)).toBe(false);
});

test("TC-23, TC-184 nơi khác sửa trước: chỉ có Tải lại, không ghi đè, chữ đang gõ còn để chép", async ({ page }) => {
  const server = await fakeErrorLogs(page, [{ symptom: "Gốc", rootCauseMd: "gốc" }]);
  await page.goto("/error-logs/e1");
  await expect(rootCause(page)).toHaveValue("gốc");
  Object.assign(server.logs[0]!, { rootCauseMd: "tab khác", version: 7 });
  await rootCause(page).fill("chữ của tôi");
  const reload = page.getByRole("button", { name: "Tải lại" });
  await expect(reload).toBeVisible({ timeout: 8_000 });
  await expect(rootCause(page)).toHaveValue("chữ của tôi");
  await expect(page.getByRole("button", { name: "Giữ bản của tôi" })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await reload.click();
  await expect(rootCause(page)).toHaveValue("tab khác");
  const typed = page.getByRole("textbox", { name: "Phần bạn gõ trước khi tải lại" });
  await expect(typed).toHaveValue(/chữ của tôi/);
  await saveStatus(page, "Đã lưu");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  expect(server.logs[0]!.rootCauseMd).toBe("tab khác");
  await rootCause(page).fill("ghép cả hai");
  await expect.poll(() => server.logs[0]!.rootCauseMd, { timeout: 8_000 }).toBe("ghép cả hai");
  expect(server.puts.at(-1)!.version).toBe(7);
  await page.getByRole("button", { name: "Tôi chép xong rồi, ẩn đi" }).click();
  await expect(typed).toHaveCount(0);
});

test("TC-185 xóa không hỏi lại rồi Hoàn tác", async ({ page }) => {
  await fakeErrorLogs(page, [{ symptom: "FK lỗi khi migrate" }]);
  await page.goto("/error-logs/e1");
  await page.getByRole("button", { name: "Thao tác với FK lỗi khi migrate" }).click();
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page).toHaveURL(/\/error-logs$/);
  await expect(page.getByText("Đã chuyển FK lỗi khi migrate vào thùng rác.")).toBeVisible();
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(page.getByRole("link", { name: "FK lỗi khi migrate" })).toBeVisible();
});

test("bị xóa ở nơi khác: chữ còn để chép; không tìm thấy thì nói rõ", async ({ page }) => {
  const server = await fakeErrorLogs(page, [{ symptom: "Gốc" }]);
  await page.goto("/error-logs/e1");
  await expect(symptom(page)).toHaveValue("Gốc");
  server.logs = [];
  await rootCause(page).fill("cần chép");
  await expect(page.getByText("Lỗi này đã bị xóa ở nơi khác.")).toBeVisible({ timeout: 8_000 });
  await expect(rootCause(page)).toHaveValue("cần chép");
  await page.getByRole("button", { name: "Bỏ bản này" }).click();
  // Địa chỉ đổi trước khi trang mới tải xong; đi tiếp lúc đó thì Next mở lại trang này và hủy page.goto. Chờ nội dung chỉ trang này có.
  await expect(page.getByRole("heading", { level: 1, name: "Nhật ký lỗi" })).toBeVisible();
  await expect(page).toHaveURL(/\/error-logs$/);
  await page.goto("/error-logs/khong-co");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
});
