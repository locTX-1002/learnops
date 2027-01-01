import type { Page } from "@playwright/test";
import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

interface Item {
  id: string;
  title: string;
  status: string;
  version: number;
  noteCount: number;
  errorLogCount: number;
  playKey?: string;
}
interface Week {
  id: string;
  name: string | null;
  version: number;
  items: Item[];
}

const item = (id: string, title: string, status = "todo", noteCount = 0, errorLogCount = 0): Item => ({
  id,
  title,
  status,
  version: 1,
  noteCount,
  errorLogCount,
});

/** API giả có trạng thái: giữ thứ tự, phiên bản và từ chối phiên bản cũ như API thật. */
async function fakeRoadmap(page: Page, weeks: Week[]) {
  const server = {
    weeks,
    title: "Fullstack .NET",
    structureVersion: 1,
    calls: [] as string[],
    /** Đặt trước phản hồi cho lệnh ghi kế tiếp. */
    next: null as Reply | null,
    beforeUndo: null as Week[] | null,
    /** Mạng chậm, để lộ lỗi khi thao tác liền nhau. */
    writeDelayMs: 0,
  };
  const percentOf = (items: Item[]) =>
    items.length === 0 ? null : Math.floor((100 * items.filter((entry) => entry.status === "done").length) / items.length);
  const detail = () => {
    const all = server.weeks.flatMap((week) => week.items);
    return {
      id: "r1",
      title: server.title,
      structureVersion: server.structureVersion,
      percent: percentOf(all),
      doneCount: all.filter((entry) => entry.status === "done").length,
      totalCount: all.length,
      weeks: server.weeks.map((week, i) => ({
        ...week,
        position: i + 1,
        percent: percentOf(week.items),
        items: week.items.map((entry, j) => ({ ...entry, position: j + 1 })),
      })),
    };
  };
  const summary = () => ({ ...detail(), weeks: undefined, templateId: null, status: "studying", nextStep: null, updatedAt: "2026-12-26T00:00:00Z" });
  const trashed = (facts: object = {}): Reply => ({
    status: 200,
    body: { batchId: "b1", undoExpiresAt: "2026-12-26T00:00:10Z", unlinkedNotes: 0, unlinkedErrorLogs: 0, ...facts },
  });

  function handle(method: string, path: string, query: URLSearchParams, body: Record<string, unknown>): Reply {
    const [resource, id, action] = path.split("/");
    const conflict = (sent: unknown, now: number) => (Number(sent) === now ? null : problem(409, "version_conflict"));
    if (method === "GET" && path === "roadmap-templates") return { status: 200, body: { items: [] } };
    if (method === "GET") return { status: 200, body: path === "roadmaps" ? { items: [summary()] } : detail() };
    if (server.next) {
      const reply = server.next;
      server.next = null;
      return reply;
    }
    if (resource === "trash") {
      server.weeks = server.beforeUndo!;
      return { status: 204 };
    }
    if (method === "DELETE") server.beforeUndo = structuredClone(server.weeks);
    if (path === "roadmaps/r1") {
      if (method === "DELETE") return trashed();
      server.title = body.title as string;
      return { status: 200, body: {} };
    }
    if (path === "roadmaps/r1/weeks") {
      const rejected = conflict(body.structureVersion, server.structureVersion);
      if (rejected) return rejected;
      server.weeks.push({ id: `w${Date.now()}`, name: body.name as string | null, version: 0, items: [] });
      server.structureVersion++;
      return { status: 201, body: {} };
    }
    if (resource === "weeks") {
      const week = server.weeks.find((entry) => entry.id === id)!;
      if (action === "items") {
        week.items.push(item(`i${Date.now()}${week.items.length}`, body.title as string));
        return { status: 201, body: {} };
      }
      if (method === "PATCH") {
        const rejected = conflict(body.version, week.version);
        if (rejected) return rejected;
        week.name = body.name as string | null;
        week.version++;
        return { status: 200, body: {} };
      }
      const rejected = conflict(body.structureVersion ?? query.get("structureVersion"), server.structureVersion);
      if (rejected) return rejected;
      server.structureVersion++;
      server.weeks = server.weeks.filter((entry) => entry !== week);
      if (action === "move") {
        server.weeks.splice((body.position as number) - 1, 0, week);
        return { status: 200, body: {} };
      }
      if (query.get("itemsAction") === "move") {
        server.weeks.find((entry) => entry.id === query.get("targetWeekId"))!.items.push(...week.items);
      }
      return trashed();
    }
    const from = server.weeks.find((week) => week.items.some((entry) => entry.id === id))!;
    const target = from.items.find((entry) => entry.id === id)!;
    if (method === "DELETE") {
      from.items = from.items.filter((entry) => entry !== target);
      return trashed({ unlinkedNotes: target.noteCount, unlinkedErrorLogs: target.errorLogCount });
    }
    const rejected = conflict(body.version, target.version);
    if (rejected) return rejected;
    target.version++;
    if (action === "move") {
      from.items = from.items.filter((entry) => entry !== target);
      server.weeks.find((week) => week.id === body.targetWeekId)!.items.splice((body.position as number) - 1, 0, target);
    } else {
      Object.assign(target, body, { version: target.version });
    }
    return { status: 200, body: {} };
  }

  await fakeSession(page);
  await page.route("**/bff/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/bff/api/", "");
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    if (request.method() !== "GET") server.calls.push(`${request.method()} ${path}${url.search}`);
    if (request.method() !== "GET") await new Promise((done) => setTimeout(done, server.writeDelayMs));
    const reply = handle(request.method(), path, url.searchParams, body);
    await route.fulfill(reply.status === 204 ? { status: 204 } : { status: reply.status, json: reply.body ?? {} });
  });
  return server;
}

const twoWeeks = (): Week[] => [
  { id: "w1", name: "Nền tảng", version: 1, items: [item("i1", "Migration", "done"), item("i2", "Quan hệ", "in_progress", 2, 1)] },
  { id: "w2", name: null, version: 1, items: [] },
];
const weekItems = (page: Page, week: string) => page.locator(`#week-${week}`).locator(".checklist li > a");
/** Lộ trình có bài mở ra để học; muốn sửa thì bấm một nút. Lộ trình trống mở sẵn ở chế độ sửa. */
async function openForEditing(page: Page) {
  await page.goto("/roadmaps/r1");
  const edit = page.getByRole("button", { name: "Sửa lộ trình" });
  await edit.or(page.getByRole("button", { name: "Sửa xong" })).waitFor();
  if (await edit.isVisible()) await edit.click();
}

const openActions = (page: Page, name: string) => page.getByRole("button", { name: `Thao tác với ${name}`, exact: true }).click();

for (const colorScheme of ["light", "dark"] as const) {
  test(`trang lộ trình ${colorScheme}: đủ tuần, mục, phần trăm; menu và hộp thoại sạch axe, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeRoadmap(page, twoWeeks());
    await openForEditing(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fullstack .NET");
    await expect(page.getByText("50% 1/2 bài xong")).toBeVisible();
    await expect(page.getByText("đang làm, 2 ghi chú, 1 lỗi")).toBeVisible();
    await expect(page.getByText("Chưa có bài học, chưa tính vào phần trăm.")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await openActions(page, "Quan hệ");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Thao tác với Quan hệ" })).toBeFocused();
    await openActions(page, "Tuần 1: Nền tảng");
    await page.getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test("lúc học chỉ mở sẵn tuần đang học; bấm tên tuần, danh sách tuần hoặc ga thì mở; tích bài cuối thì tuần không tự gập", async ({ page }) => {
  await fakeRoadmap(page, [
    ...twoWeeks().slice(0, 1),
    { id: "w2", name: "Docker", version: 1, items: [item("i3", "Viết Dockerfile")] },
    { id: "w3", name: "CI", version: 1, items: [item("i4", "Chạy test tự động")] },
  ]);
  await page.goto("/roadmaps/r1");
  const toggle = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(toggle("Tuần 1: Nền tảng")).toHaveAttribute("aria-expanded", "true");
  await expect(toggle("Tuần 2: Docker")).toHaveAttribute("aria-expanded", "false");
  await expect(weekItems(page, "w2")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await toggle("Tuần 3: CI").click();
  await expect(weekItems(page, "w3")).toHaveText(["Chạy test tự động"]);
  await toggle("Tuần 3: CI").click();
  await expect(weekItems(page, "w3")).toHaveCount(0);
  await page.locator(".track-stop").nth(2).click();
  await expect(weekItems(page, "w3")).toHaveText(["Chạy test tự động"]);
  await page.getByRole("checkbox", { name: "Quan hệ" }).click();
  await expect(toggle("Tuần 2: Docker")).toHaveAttribute("aria-expanded", "true");
  await expect(weekItems(page, "w1")).toHaveText(["Migration", "Quan hệ"]);
  await page.goto("/roadmaps/r1#week-w3");
  await page.reload();
  await expect(weekItems(page, "w3")).toHaveCount(1);
});

test("TC-210 trang lộ trình: mở mục tại chỗ, nút ba chấm vẫn dùng được, không cuộn ngang", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await page.route("**/bff/api/items/*", (route) =>
    route.fulfill({ json: { descriptionMd: "Vẽ hai bảng rồi nối bằng khóa ngoại.", resourceUrl: null, notes: [], errorLogs: [] } }),
  );
  await openForEditing(page);
  await page.getByRole("button", { name: "Xem cách làm: Quan hệ", exact: true }).click();
  await expect(page.getByText("Vẽ hai bảng rồi nối bằng khóa ngoại.")).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await openActions(page, "Quan hệ");
  await expect(page.getByRole("button", { name: "Đổi tên" })).toBeVisible();
});

test("tên lộ trình nằm trọn một dòng, cùng hàng với nút ba chấm", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await page.goto("/roadmaps/r1");
  const title = page.getByRole("heading", { level: 1, name: "Fullstack .NET" });
  await expect(title).toBeVisible();
  const lines = await title.evaluate((heading) => {
    const range = document.createRange();
    range.selectNodeContents(heading);
    return new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size;
  });
  expect(lines).toBe(1);
  const [name, menu] = [(await title.boundingBox())!, (await page.locator(".roadmap-title .actions").boundingBox())!];
  expect(menu.y).toBeLessThan(name.y + name.height);
});

test("TC-125 thêm tuần, gõ hai mục liên tiếp bằng Enter: lưu ngay, tải lại vẫn còn, không có nút Lưu", async ({ page }) => {
  const server = await fakeRoadmap(page, []);
  server.writeDelayMs = 400;
  await openForEditing(page);
  await page.getByLabel("Tên tuần mới").fill("Docker");
  await page.getByRole("button", { name: "Thêm tuần" }).click();
  const add = page.getByLabel("Thêm bài học vào Tuần 1: Docker");
  await add.fill("Dockerfile");
  await add.press("Enter");
  await add.fill("Compose");
  await add.press("Enter");
  await add.fill("đang gõ dở");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(add).toHaveValue("đang gõ dở");
  await expect(page.getByRole("button", { name: /^Lưu/ })).toHaveCount(0);
  // Tải lại trang cũng là rời ô, Firefox sẽ lưu luôn chữ gõ dở.
  await add.fill("");
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Compose" })).toBeVisible();
  expect(server.weeks[0]!.items.map((entry) => entry.title)).toEqual(["Dockerfile", "Compose"]);
});

test("rời ô cũng lưu; tên quá dài báo lỗi và không gửi", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  const add = page.getByLabel("Thêm bài học vào Tuần 2");
  await add.fill("Rời ô");
  await add.blur();
  await expect(weekItems(page, "w2")).toHaveText(["Rời ô"]);
  await add.fill("x".repeat(201));
  await add.press("Enter");
  await expect(page.getByText("Nhập tên từ 1 đến 200 ký tự.")).toBeVisible();
  expect(server.calls).toEqual(["POST weeks/w2/items"]);
});

test("TC-17 chỉ dùng bàn phím: đổi thứ tự rồi chuyển mục sang tuần 2, bàn phím vẫn đứng ở mục đó", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  const actions = page.getByRole("button", { name: "Thao tác với Quan hệ" });
  await actions.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Chuyển lên" }).press("Enter");
  await expect(weekItems(page, "w1")).toHaveText(["Quan hệ", "Migration"]);
  await expect(actions).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Chuyển sang tuần" }).selectOption({ label: "Tuần 2" });
  await expect(weekItems(page, "w2")).toHaveText(["Quan hệ"]);
  await expect(weekItems(page, "w1")).toHaveText(["Migration"]);
  await expect(actions).toBeFocused();
});

test("tích xong, đánh dấu đang làm, đổi tên mục, tuần và lộ trình", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await page.getByRole("checkbox", { name: "Quan hệ" }).click();
  await expect(page.getByText("100% 2/2 bài xong")).toBeVisible();
  await page.getByRole("checkbox", { name: "Migration" }).click();
  await expect(page.getByText("50% 1/2 bài xong")).toBeVisible();
  await openActions(page, "Migration");
  await page.getByRole("button", { name: "Đánh dấu đang làm" }).click();
  await expect(page.getByText("đang làm", { exact: true })).toBeVisible();
  for (const [name, field, value] of [
    ["Migration", "Tên bài học", "Migration đầu tiên"],
    ["Tuần 1: Nền tảng", "Tên tuần, để trống cũng được", ""],
    ["Fullstack .NET", "Tên lộ trình", "Fullstack 2027"],
  ] as const) {
    await openActions(page, name);
    await page.getByRole("button", { name: "Đổi tên" }).click();
    await page.getByLabel(field).fill(value);
    await page.getByLabel(field).press("Enter");
    await expect(page.getByLabel(field)).toHaveCount(0);
  }
  expect([server.title, server.weeks[0]!.name, server.weeks[0]!.items[0]!.title]).toEqual([
    "Fullstack 2027",
    null,
    "Migration đầu tiên",
  ]);
});

test("BR-42 lộ trình vừa đổi ở nơi khác: báo, giữ chữ đang gõ, bấm Tải lại thì hết lỗi", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await page.getByLabel("Tên tuần mới").fill("Tuần của tôi");
  server.structureVersion = 9;
  server.weeks.push({ id: "w3", name: "Từ tab khác", version: 0, items: [] });
  await page.getByRole("button", { name: "Thêm tuần" }).click();
  await expect(page.getByText("Lộ trình vừa thay đổi ở nơi khác")).toBeVisible();
  await expect(page.getByLabel("Tên tuần mới")).toHaveValue("Tuần của tôi");
  await page.getByRole("button", { name: "Tải lại" }).click();
  await expect(page.getByRole("heading", { name: "Tuần 3: Từ tab khác" })).toBeVisible();
  await expect(page.getByText("Lộ trình vừa thay đổi ở nơi khác")).toHaveCount(0);
  await expect(page.getByLabel("Tên tuần mới")).toHaveValue("Tuần của tôi");
});

test("lưu mục hỏng thì chữ vừa gõ quay lại ô", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  server.next = problem(503, "api_unavailable");
  const add = page.getByLabel("Thêm bài học vào Tuần 2");
  await add.fill("Đừng mất chữ");
  await add.press("Enter");
  await expect(page.getByText("Chưa kết nối được máy chủ")).toBeVisible();
  await expect(add).toHaveValue("Đừng mất chữ");
});

test("TC-14 xóa mục: không hỏi, báo số liên kết đã gỡ, Hoàn tác đưa về", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await openActions(page, "Quan hệ");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.getByText("Đã chuyển Quan hệ vào thùng rác. Đã gỡ liên kết 2 ghi chú, 1 lỗi.")).toBeVisible();
  await expect(weekItems(page, "w1")).toHaveText(["Migration"]);
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(weekItems(page, "w1")).toHaveText(["Migration", "Quan hệ"]);
  await expect(page.getByRole("button", { name: "Hoàn tác" })).toHaveCount(0);
});

test("xóa mục rồi rời trang trước khi máy chủ trả lời: vẫn còn nút Hoàn tác", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await page.route("**/bff/api/notes*", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/bff/api/roadmaps/*/notebook", (route) => route.fulfill({ json: { lessons: [], mistakes: [] } }));
  await openForEditing(page);
  server.writeDelayMs = 1_500;
  await openActions(page, "Quan hệ");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole("button", { name: "Hoàn tác" })).toBeVisible();
});

test("TC-117 thông báo Hoàn tác tự tắt sau 10 giây nhưng dừng đếm khi đang đứng trên nó; quá hạn thì chỉ sang thùng rác", async ({ page }) => {
  await page.clock.install();
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await openActions(page, "Migration");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  const undo = page.getByRole("button", { name: "Hoàn tác" });
  await undo.focus();
  await page.clock.runFor(30_000);
  await expect(undo).toBeVisible();
  server.next = problem(410, "undo_expired");
  await undo.press("Enter");
  await expect(page.getByText("Đã quá lâu nên không hoàn tác được.")).toBeVisible();
  await page.getByRole("button", { name: "Đóng" }).click();
  await openActions(page, "Quan hệ");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(undo).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.runFor(10_500);
  await expect(undo).toHaveCount(0);
});

test("TC-117 rê chuột thì dừng đếm, rời ra đếm tiếp phần còn lại; đứng bằng bàn phím thì chuột lướt qua không làm tắt", async ({ page }) => {
  await page.clock.install();
  await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await openActions(page, "Migration");
  // Đồng hồ giả vẫn trôi theo giờ thật: dừng hẳn, để máy chậm không ăn vào 10 giây đang đếm.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  const undo = page.getByRole("button", { name: "Hoàn tác" });
  await expect(undo).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.runFor(6_000);
  // React nhận sự kiện chuột ở nhịp sau, còn đồng hồ giả tua tức thì: phải chờ thật một chút rồi mới tua.
  const settle = () => page.waitForTimeout(300);
  await undo.hover();
  await settle();
  await page.clock.runFor(15_000);
  await expect(undo).toBeVisible();
  await undo.focus();
  await page.mouse.move(0, 0);
  await settle();
  await page.clock.runFor(15_000);
  await expect(undo).toBeVisible();
  await undo.blur();
  await settle();
  await page.clock.runFor(3_000);
  await expect(undo).toBeVisible();
  await page.clock.runFor(1_500);
  await expect(undo).toHaveCount(0);
});

test("TC-18 xóa tuần còn mục: mặc định chuyển sang tuần trước, hoặc vào thùng rác cùng tuần; tuần trống xóa luôn", async ({ page }) => {
  const server = await fakeRoadmap(page, [...twoWeeks(), { id: "w3", name: "Docker", version: 1, items: [item("i3", "Compose")] }]);
  await openForEditing(page);
  await openActions(page, "Tuần 3: Docker");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.getByLabel("Tuần nhận các bài")).toHaveValue("w2");
  await page.getByRole("button", { name: "Xóa tuần" }).click();
  await expect(weekItems(page, "w2")).toHaveText(["Compose"]);
  await openActions(page, "Tuần 2");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await page.getByLabel("Vào thùng rác cùng tuần").check();
  await page.getByRole("button", { name: "Xóa tuần" }).click();
  await expect(page.locator(".week")).toHaveCount(1);
  await page.getByRole("button", { name: "Thêm tuần" }).click();
  await expect(page.locator(".week")).toHaveCount(2);
  await openActions(page, "Tuần 2");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.locator(".week")).toHaveCount(1);
  expect(server.calls.filter((call) => call.startsWith("DELETE")).map((call) => call.split("?")[1])).toEqual([
    "structureVersion=1&itemsAction=move&targetWeekId=w2",
    "structureVersion=2&itemsAction=trash",
    "structureVersion=4",
  ]);
});

test("xóa lộ trình: về danh sách, nút Hoàn tác vẫn còn", async ({ page }) => {
  const server = await fakeRoadmap(page, twoWeeks());
  await openForEditing(page);
  await openActions(page, "Fullstack .NET");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page).toHaveURL(/\/roadmaps$/);
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(page.getByRole("button", { name: "Hoàn tác" })).toHaveCount(0);
  expect(server.calls).toEqual(["DELETE roadmaps/r1", "POST trash/batches/b1/undo"]);
});

test("trang Khóa học: mở được từ menu trang, axe sạch; lộ trình không có thì báo rõ", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await page.goto("/roadmaps");
  await expect(page.getByRole("link", { name: "Khóa học", exact: true })).toHaveAttribute("aria-current", "page");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Fullstack .NET" }).click();
  // Địa chỉ đổi trước khi trang mới tải xong; đi tiếp lúc đó thì Next mở lại trang này và hủy page.goto. Chờ nội dung chỉ trang này có.
  await expect(page.getByRole("heading", { level: 1, name: "Fullstack .NET" })).toBeVisible();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  await page.route("**/bff/api/roadmaps/khong-co", (route) => route.fulfill({ status: 404, json: problem(404, "not_found").body }));
  await page.goto("/roadmaps/khong-co");
  await expect(page.getByText("Không tìm thấy nội dung này. Có thể nó đã bị xóa ở nơi khác.")).toBeVisible();
});

test("TC-158 từ Tổng quan trống tới lộ trình mẫu: xem trước, bấm đúp chỉ tạo một lộ trình", async ({ page }) => {
  await fakeRoadmap(page, twoWeeks());
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư" } }));
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: { roadmaps: [], errorLogsLast7Days: 0 } }));
  await page.route("**/bff/api/roadmaps", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/bff/api/roadmap-templates", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "devops",
            title: "DevOps",
            description: "Từ Docker tới giám sát hệ thống chạy thật.",
            category: "programming",
            level: "intermediate",
            weekCount: 1,
            itemCount: 1,
            weeks: [{ name: "Linux", items: [{ title: "Dòng lệnh", resourceUrl: null }] }],
          },
        ],
      },
    }),
  );
  const created: unknown[] = [];
  await page.route("**/bff/api/roadmaps/from-template", async (route) => {
    created.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { id: "r1" } });
  });
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Chọn một khóa có sẵn" }).click();
  await page.getByRole("button", { name: /Lập trình/ }).click();
  await page.getByText("Tuần 1: Linux").click();
  await expect(page.getByText("Dòng lệnh")).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Bắt đầu khóa này" }).dblclick();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  expect(created).toEqual([{ templateId: "devops" }]);
});

/** Bảy khóa chưa học: đủ để hiện ô tìm kiếm và nút lọc môn trên bảng khóa học. */
async function openCatalog(page: Page) {
  await fakeRoadmap(page, twoWeeks());
  const titles = ["Fullstack .NET", "DevOps", "AI Engineer", "Tiếng Anh", "Tiếng Trung", "Tiếng Nhật", "Đồ họa"];
  await page.route("**/bff/api/roadmap-templates", (route) =>
    route.fulfill({
      json: {
        items: titles.map((title, i) => ({
          id: `k${i + 1}`,
          title,
          description: `Giới thiệu khóa số ${i + 1}.`,
          category: "programming",
          level: "beginner",
          weekCount: 2,
          itemCount: 2,
          weeks: ["Mở đầu", "Kết thúc"].map((name) => ({ name, items: [{ title: `${name} ${i + 1}`, resourceUrl: null }] })),
        })),
      },
    }),
  );
  await page.goto("/roadmaps/templates");
  await expect(page).toHaveURL(/\/roadmaps$/);
  await expect(page.getByRole("heading", { name: "Các khóa học khác" })).toBeVisible();
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`bảng khóa học ${colorScheme}: mở hàng xem lộ trình; tìm không dấu lọc đúng; axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openCatalog(page);
    const catalog = page.getByRole("region", { name: "Các khóa học khác" });
    const rows = catalog.locator("ul > li > button[aria-expanded]");
    await expect(rows).toHaveCount(7);
    await rows.filter({ hasText: "DevOps" }).click();
    await expect(rows.filter({ hasText: "DevOps" })).toHaveAttribute("aria-expanded", "true");
    await expect(catalog.getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("tieng nhat");
    await expect(page.getByText("1 khóa", { exact: true })).toBeVisible();
    await rows.filter({ hasText: "Tiếng Nhật" }).click();
    await expect(rows.filter({ hasText: "Tiếng Nhật" })).toHaveAttribute("aria-expanded", "true");
  });
}

test("bảng khóa học: tìm không thấy thì tạo lộ trình mới với đúng tên vừa gõ", async ({ page }) => {
  await openCatalog(page);
  await page.getByRole("searchbox", { name: "Tìm khóa học" }).fill("Nấu ăn");
  await expect(page.getByText("Chưa có khóa nào khớp.")).toBeVisible();
  await expect(page.getByLabel("Tên lộ trình").first()).toHaveValue("Nấu ăn");
  await expectNoAxeViolations(page);
});

test("bảng khóa học: bắt đầu khóa hỏng thì báo và bấm lại được", async ({ page }) => {
  await openCatalog(page);
  let calls = 0;
  await page.route("**/bff/api/roadmaps/from-template", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 503, json: problem(503, "api_unavailable").body })
      : route.fulfill({ status: 201, json: { id: "r1" } });
  });
  const catalog = page.getByRole("region", { name: "Các khóa học khác" });
  await catalog.locator("ul > li > button[aria-expanded]").first().click();
  await catalog.getByRole("button", { name: "Bắt đầu khóa này" }).click();
  await expect(page.getByText("Chưa kết nối được máy chủ.")).toBeVisible();
  await catalog.getByRole("button", { name: "Bắt đầu khóa này" }).click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  expect(calls).toBe(2);
});

/** Bảy khóa mẫu: năm khóa đỗ trong sân ga 3D, chọn tàu nào thì tờ vé đổi theo. */
async function openYard(page: Page) {
  await fakeRoadmap(page, twoWeeks());
  const titles = ["Fullstack .NET", "DevOps", "AI Engineer", "Tiếng Anh", "Tiếng Trung", "Tiếng Nhật", "Đồ họa"];
  await page.route("**/bff/api/roadmap-templates", (route) =>
    route.fulfill({
      json: {
        items: titles.map((title, i) => ({
          id: `k${i + 1}`,
          title,
          description: `Giới thiệu khóa số ${i + 1}.`,
          category: "programming",
          level: "beginner",
          weekCount: 2,
          itemCount: 2,
          weeks: ["Mở đầu", "Kết thúc"].map((name) => ({ name, items: [{ title: `${name} ${i + 1}`, resourceUrl: null }] })),
        })),
      },
    }),
  );
  await page.goto("/roadmaps/templates");
  await expect(page).toHaveURL(/\/roadmaps$/);
  await expect(page.getByRole("heading", { level: 1, name: "Khóa học" })).toBeVisible();
}

test.describe("cảnh 3D", () => {
  // Máy CI vẽ 3D bằng CPU: cùng một bài đo được từ 34 tới 60 giây tùy máy, sát trần 60 giây mặc định.
  test.slow();
  test.skip(({ browserName }) => browserName !== "chromium" && Boolean(process.env.CI), "Máy CI không có card đồ họa: vẽ bằng CPU quá chậm");

  test("sân ga vẽ đoàn tàu, bấm tên tàu thì vé đổi; mất WebGL vẫn bắt đầu khóa được", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await openYard(page);
    const canvas = page.locator("canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("group", { name: "Các đoàn tàu" }).getByRole("button", { name: /DevOps/ }).click();
    await expect(page.getByRole("article", { name: "Khóa đang học chính" }).getByRole("heading", { level: 2 })).toHaveText("DevOps");
    await canvas.evaluate((element) => element.dispatchEvent(new Event("webglcontextlost")));
    await expect(canvas).toHaveCount(0);
    await expect(page.locator(".yard-static-backdrop")).toBeVisible();
    await expect(page.getByRole("article", { name: "Khóa đang học chính" }).getByRole("button", { name: "Bắt đầu khóa này" })).toBeVisible();
  });

  test("chọn tàu thì đèn chiếu cả lộ trình; chỉ vào một tuần trên sàn hiện bài của tuần đó", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await allowSoftwareWebGl(page);
    await openYard(page);
    const canvas = page.locator("canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    const trains = page.getByRole("group", { name: "Các đoàn tàu" }).getByRole("button");
    await trains.filter({ hasText: "DevOps" }).click();
    await expect(canvas).toHaveAttribute("data-lit", "2");

    const lessons = page.locator(".ticket-week").getByRole("link");
    const { width, height } = (await canvas.boundingBox())!;
    const ticketBox = await page.locator(".journey-sheet").boundingBox();
    const lane = width > 899 && ticketBox ? ticketBox.x / 2 : width / 2;
    // Máy CI vẽ bằng CPU nên mỗi lần bấm mất khoảng một giây.
    await expect(async () => {
      for (let y = height * 0.85; y > height * 0.25 && (await lessons.count()) === 0; y -= 14) {
        await canvas.click({ position: { x: lane, y }, force: true });
      }
      await expect(lessons).toHaveCount(1, { timeout: 500 });
    }).toPass({ timeout: 60_000 });
    await expect(lessons).toHaveText("Kết thúc 2");
    await expect(page.getByRole("button", { name: "Tuần 2: Kết thúc" })).toHaveAttribute("aria-pressed", "true");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    if (width <= 899) return;
    await page.getByRole("button", { name: "Tàu sau" }).click();
    await expect(page.getByRole("article", { name: "Khóa đang học chính" }).getByRole("heading", { level: 2 })).toHaveText("AI Engineer");
    await expect(lessons).toHaveCount(0);
    await page.getByRole("button", { name: "Xem cả ga" }).click();
    await expect(canvas).toHaveAttribute("data-lit", "0");
    await expect(trains.filter({ hasText: "AI Engineer" })).toBeFocused();
  });

  test("trang lộ trình có dải hành trình ở trên, danh sách tuần vẫn đủ; axe sạch", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await fakeRoadmap(page, twoWeeks());
    await openForEditing(page);
    await expect(page.locator(".journey-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    await expect(page.getByRole("checkbox")).toHaveCount(twoWeeks().flatMap((week) => week.items).length);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    // Thêm tuần thì đường tàu dài ra: cảnh vẽ lại chứ không mất.
    const stations = await page.locator(".journey-labels > span").count();
    await page.getByLabel("Tên tuần mới").fill("Tuần thêm");
    await page.getByRole("button", { name: "Thêm tuần" }).click();
    // Máy CI vẽ 3D bằng CPU: tên tuần mới chỉ hiện sau khi khung hình đang vẽ xong.
    await expect(page.locator(".journey-labels > span")).toHaveCount(stations + 1, { timeout: 30_000 });
    await expect(page.locator(".journey-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  });

  test("rời trang 3D thì trả ngay phần đồ họa, không để dồn qua các trang", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await page.addInitScript(() => {
      const contexts: WebGL2RenderingContext[] = [];
      Object.assign(window, { liveContexts: () => contexts.filter((gl) => !gl.isContextLost()).length });
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
        const context = original.call(this, kind as "2d", options as CanvasRenderingContext2DSettings) as RenderingContext | null;
        if (context instanceof WebGL2RenderingContext && document.contains(this) && !contexts.includes(context)) contexts.push(context);
        return context;
      } as typeof original;
    });
    await fakeRoadmap(page, twoWeeks());
    await openForEditing(page);
    await expect(page.locator(".journey-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    const live = () => page.evaluate(() => (window as unknown as { liveContexts: () => number }).liveContexts());
    expect(await live()).toBe(1);
    await page.route("**/bff/api/notes*", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
    await page.getByRole("navigation").getByRole("link", { name: "Sổ tay" }).click();
    await expect(page).toHaveURL(/\/notes$/);
    await expect.poll(live).toBe(0);
  });
});

test("chưa đăng nhập thì sau khi đăng nhập quay lại đúng lộ trình", async ({ page }) => {
  await page.goto("/roadmaps/r1?a=1");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Froadmaps%2Fr1%3Fa%3D1$/);
});

test("mở lộ trình để học thì không lẫn nút sửa; bấm Sửa lộ trình mới hiện", async ({ page }) => {
  await fakeRoadmap(page, [{ id: "w1", name: null, version: 1, items: [item("a", "Bảng"), item("b", "Quan hệ")] }]);
  await page.goto("/roadmaps/r1");
  await expect(page.getByRole("checkbox", { name: "Bảng" })).toBeEnabled();
  await expect(page.getByLabel("Tên tuần mới")).toHaveCount(0);
  await expect(page.getByLabel("Thêm bài học vào Tuần 1")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Thao tác với Bảng" })).toHaveCount(0);

  // Safari không đưa tiêu điểm vào nút khi bấm chuột, nên kiểm bằng bàn phím.
  await page.getByRole("button", { name: "Sửa lộ trình" }).press("Enter");
  await expect(page.getByLabel("Tên tuần mới")).toBeVisible();
  await expect(page.getByRole("button", { name: "Thao tác với Bảng" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sửa xong" })).toBeFocused();
  await page.getByRole("button", { name: "Sửa xong" }).click();
  await expect(page.getByLabel("Tên tuần mới")).toHaveCount(0);
});

test("lộ trình trống mở sẵn để soạn, thêm bài đầu tiên xong vẫn soạn tiếp được", async ({ page }) => {
  await fakeRoadmap(page, [{ id: "w1", name: null, version: 1, items: [] }]);
  await page.goto("/roadmaps/r1");
  const add = page.getByLabel("Thêm bài học vào Tuần 1");
  await add.fill("Bảng");
  await add.press("Enter");
  await expect(page.getByRole("checkbox", { name: "Bảng" })).toBeVisible();
  await expect(add).toBeVisible();
});

test("bài có màn chơi thì có nhãn trên lộ trình; mã màn web chưa dựng thì không", async ({ page }) => {
  await fakeRoadmap(page, [
    { id: "w1", name: "Pinyin", version: 1, items: [{ ...item("i1", "Bốn thanh"), playKey: "tone-track" }, { ...item("i2", "Vận mẫu"), playKey: "chua-co" }, item("i3", "Ghép vần")] },
  ]);
  await page.goto("/roadmaps/r1");
  const rows = page.locator(".checklist > li");
  await expect(rows).toHaveCount(3);
  await expect(page.getByText("Có màn chơi")).toHaveCount(1);
  await expect(rows.first()).toContainText("Có màn chơi");
  await expectNoSidewaysScroll(page);
});

test("trang lộ trình có một nút vào thẳng bài đang học dở; lúc sửa thì ẩn", async ({ page }) => {
  const weeks = twoWeeks();
  await fakeRoadmap(page, weeks);
  await page.goto("/roadmaps/r1");
  const next = weeks.flatMap((week) => week.items).find((item) => item.status !== "done")!;
  const go = page.getByRole("link", { name: new RegExp(`^(Học tiếp|Học bài đầu tiên): `) });
  await expect(go).toHaveAttribute("href", `/items/${next.id}`);
  await expect(go).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Sửa lộ trình" }).click();
  await expect(go).toHaveCount(0);
});

test("màn hẹp: lời gợi ý của bản đồ 3D không đè lên tuần đầu", async ({ page, browserName }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 900, "Màn rộng đặt gợi ý trong cảnh");
  test.skip(browserName === "firefox" && !!process.env.CI, "Firefox trên CI không có WebGL");
  await allowSoftwareWebGl(page);
  await fakeRoadmap(page, twoWeeks());
  await page.goto("/roadmaps/r1");
  const hint = page.locator(".journey-hint");
  await expect(hint).toBeVisible({ timeout: 30_000 });
  const [above, below] = [await hint.boundingBox(), await page.locator("#week-w1").boundingBox()];
  expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);
});
