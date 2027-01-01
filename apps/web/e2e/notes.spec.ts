import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

interface FakeNote {
  id: string;
  title: string | null;
  contentMd: string;
  itemId: string | null;
  itemTitle: string | null;
  version: number;
  updatedAt: string;
}

const ITEMS: Record<string, string> = { i1: "Quan hệ một-nhiều", i2: "Viết Dockerfile" };

const LESSONS = [
  {
    itemId: "i2", title: ITEMS.i2, weekPosition: 2, completedAt: "2026-12-30T03:00:00Z",
    intro: "Dockerfile là công thức để máy nào cũng dựng ra đúng một môi trường.",
    pitfalls: [{ lead: "Chép cả thư mục vào trước khi cài gói", detail: "Sửa một dòng code là phải cài lại từ đầu." }],
    notes: [],
  },
  {
    itemId: "i1", title: ITEMS.i1, weekPosition: 1, completedAt: "2026-12-28T03:00:00Z",
    intro: "Một khách có nhiều đơn hàng, mỗi đơn chỉ của một khách.",
    pitfalls: [
      { lead: "Đặt khóa ngoại ở bảng khách", detail: "Khóa ngoại nằm ở bên nhiều, tức là bảng đơn hàng." },
      { lead: "Quên tạo index cho khóa ngoại", detail: "" },
    ],
    notes: [{ id: "n1", displayTitle: "Cách nhớ bên nhiều" }],
  },
];

/** API ghi chú giả: giữ phiên bản, bản gửi lại giống hệt thì nhận, khác thì 409 kèm bản đang có, như API thật. */
async function fakeNotes(page: Page, notes: Partial<FakeNote>[] = [], lessons: typeof LESSONS = []) {
  const server = {
    userId: "u1",
    notes: notes.map((note, index) => ({
      id: `n${index + 1}`,
      title: null,
      contentMd: "",
      itemId: null,
      itemTitle: null,
      version: 1,
      updatedAt: "2026-12-27T03:00:00Z",
      ...note,
    })) as FakeNote[],
    puts: [] as Record<string, unknown>[],
    lists: [] as string[],
    /** Khác null thì mọi lệnh gọi API ghi chú đều nhận phản hồi này. */
    down: null as Reply | null,
    deleted: null as FakeNote | null,
  };
  await fakeSession(page);
  await page.route("**/bff/session", (route) => route.fulfill({ json: { userId: server.userId } }));
  await page.route("**/bff/api/roadmaps", (route) =>
    route.fulfill({ json: { items: [{ id: "r1", title: "Backend .NET", percent: 0, doneCount: 0, totalCount: 2 }] } }),
  );
  await page.route("**/bff/api/roadmaps/r1/notebook", (route) => route.fulfill({ json: { lessons, mistakes: [] } }));
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: {
        id: "r1", title: "Backend .NET", structureVersion: 1, percent: 0, doneCount: 0, totalCount: 2,
        weeks: [{ id: "w1", position: 1, name: null, version: 1, percent: 0, items: Object.entries(ITEMS).map(([id, title], i) => ({ id, title, position: i + 1, status: "todo", version: 1, noteCount: 0, errorLogCount: 0 })) }],
      },
    }),
  );
  await page.route("**/bff/api/items/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    return route.fulfill({
      json: { id, weekId: "w1", roadmapId: "r1", title: ITEMS[id], descriptionMd: null, resourceUrl: null, status: "todo", version: 1, errorLogs: [],
        notes: server.notes.filter((note) => note.itemId === id).map((note) => ({ id: note.id, displayTitle: note.title ?? "" })) },
    });
  });
  await page.route("**/bff/api/trash/batches/b1/undo", (route) => {
    server.notes.unshift(server.deleted!);
    return route.fulfill({ json: {} });
  });
  await page.route(/\/bff\/api\/notes(\/|\?|$)/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = url.pathname.split("/")[4];
    const body = request.postDataJSON() as (FakeNote & { overwrite: boolean }) | null;
    if (server.down) return route.fulfill({ status: server.down.status, json: server.down.body });
    if (!id && request.method() === "POST") {
      const note = { id: "moi", title: (body!.title as string | null) ?? null, contentMd: body!.contentMd ?? "", itemId: body!.itemId, itemTitle: ITEMS[body!.itemId ?? ""] ?? null, version: 0, updatedAt: "2026-12-27T04:00:00Z" };
      server.notes.unshift(note);
      return route.fulfill({ status: 201, json: { id: note.id, version: 0 } });
    }
    if (!id) {
      server.lists.push(url.search);
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const itemId = url.searchParams.get("itemId");
      const found = server.notes.filter((n) => `${n.title} ${n.contentMd}`.toLowerCase().includes(q) && (!itemId || n.itemId === itemId));
      const from = Number(url.searchParams.get("cursor") ?? 0);
      return route.fulfill({
        json: {
          items: found.slice(from, from + 20).map((n) => ({ id: n.id, displayTitle: n.title ?? n.contentMd.split("\n")[0], hasTitle: n.title !== null, excerpt: n.title ? n.contentMd : "", itemTitle: n.itemTitle, updatedAt: n.updatedAt })),
          nextCursor: found.length > from + 20 ? String(from + 20) : null,
        },
      });
    }
    const note = server.notes.find((candidate) => candidate.id === id);
    const gone = problem(404, "not_found");
    if (!note) return route.fulfill({ status: 404, json: gone.body });
    if (request.method() === "GET") return route.fulfill({ json: note });
    if (request.method() === "DELETE") {
      server.deleted = note;
      server.notes = server.notes.filter((candidate) => candidate !== note);
      return route.fulfill({ json: { batchId: "b1", undoExpiresAt: "2026-12-27T04:00:10Z" } });
    }
    server.puts.push(body as unknown as Record<string, unknown>);
    const same = note.title === body!.title && note.contentMd === body!.contentMd && note.itemId === body!.itemId;
    if (!same && body!.version !== note.version) {
      return route.fulfill({ status: 409, json: problem(409, "version_conflict", { currentVersion: note.version, server: note }).body });
    }
    if (!same) {
      const itemId = body!.itemId && ITEMS[body!.itemId] ? body!.itemId : null;
      Object.assign(note, { title: body!.title, contentMd: body!.contentMd, itemId, itemTitle: ITEMS[itemId ?? ""] ?? null, version: note.version + 1 });
    }
    return route.fulfill({ json: { id, title: note.title, itemId: note.itemId, version: note.version, updatedAt: note.updatedAt } });
  });
  return server;
}

const content = (page: Page) => page.getByRole("textbox", { name: "Nội dung, viết bằng markdown" });
/** Màn hẹp mở ghi chú đã lưu ở Xem trước, muốn gõ thì bấm Soạn như người dùng. */
const toWrite = async (page: Page) => {
  if (page.viewportSize()!.width < 768) await page.getByRole("button", { name: "Soạn", exact: true }).click();
};
const saveStatus = (page: Page, text: string) => expect(page.locator(".note-bar [role=status]")).toHaveText(text, { timeout: 8_000 });
const draftCount = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        const open = indexedDB.open("learnops", 1);
        open.onsuccess = () => {
          const count = open.result.transaction("drafts").objectStore("drafts").count();
          count.onsuccess = () => {
            open.result.close();
            done(count.result);
          };
        };
      }),
  );

for (const colorScheme of ["light", "dark"] as const) {
  test(`danh sách và trang soạn ${colorScheme}: axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeNotes(page, [
      { title: "Ghi chú Docker", contentMd: "Lệnh hay dùng ".repeat(30), itemId: "i1", itemTitle: ITEMS.i1 },
      { contentMd: "x".repeat(120) },
      {},
    ]);
    await page.goto("/notes");
    await expect(page.getByRole("link", { name: "Ghi chú trống" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" })).toHaveAttribute("aria-current", "page");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Lọc theo bài học" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole("button", { name: "Hủy" }).click();
    await page.getByRole("link", { name: "Ghi chú Docker" }).click();
    await saveStatus(page, "Đã lưu");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("chưa có ghi chú thì nói rõ; bấm Thêm ghi chú thì mở trang soạn trống, con trỏ sẵn trong ô", async ({ page }) => {
  await fakeNotes(page);
  await page.goto("/notes");
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();
  // Chưa học xong bài nào thì nói khi nào trang sẽ có và đưa nút đi tiếp; chưa có ghi chú thì không bày ô tìm.
  await expect(page.getByText("trang ghi chú của bài sẽ tự hiện ở đây")).toBeVisible();
  await expect(page.getByRole("link", { name: "Mở khóa học" })).toHaveAttribute("href", "/roadmaps/r1");
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Thêm ghi chú" }).click();
  await expect(page).toHaveURL(/\/notes\/moi$/);
  await expect(content(page)).toBeFocused();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`học xong bài nào thì có sẵn trang của bài đó, người học không phải gõ ${colorScheme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    await fakeNotes(page, [{ title: "Cách nhớ bên nhiều", itemId: "i1", itemTitle: ITEMS.i1 }], LESSONS);
    await page.goto("/notes");
    // Bài xong gần nhất mở sẵn.
    const sheet = page.getByRole("article");
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Viết Dockerfile");
    await expect(sheet).toContainText("Sửa một dòng code là phải cài lại từ đầu.");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    if (testInfo.project.use.viewport!.width < 900) {
      await page.getByRole("combobox", { name: "Chọn bài" }).selectOption({ label: "Tuần 1: Quan hệ một-nhiều" });
    } else {
      await page.getByRole("navigation", { name: "Bài đã học" }).getByRole("button", { name: "Quan hệ một-nhiều" }).click();
    }
    await expect(sheet).toContainText("Khóa ngoại nằm ở bên nhiều");
    await expect(sheet.getByRole("link", { name: "Cách nhớ bên nhiều" })).toHaveAttribute("href", "/notes/n1");
    await expect(sheet.getByRole("link", { name: "Mở lại bài học" })).toHaveAttribute("href", "/items/i1");
    await expectNoAxeViolations(page);
    await sheet.getByRole("button", { name: "Bài sau" }).click();
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Viết Dockerfile");
  });
}

test("viết thêm vào bài đang mở: ghi chú mới gắn sẵn bài đó", async ({ page }) => {
  const server = await fakeNotes(page, [], LESSONS);
  await page.goto("/notes?itemId=i1");
  await expect(page.getByRole("article").getByRole("heading", { level: 2 })).toHaveText(ITEMS.i1);
  await page.getByRole("button", { name: "Viết thêm vào bài này" }).click();
  await expect(page).toHaveURL(/\/notes\/moi$/);
  expect(server.notes[0].itemId).toBe("i1");
});

test("TC-26a, TC-24 tự lưu sau 2 giây; xem trước lọc script; cỡ nhỏ đổi giữa Soạn và Xem trước", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes/n1");
  const text = "# Cài Docker\n\n<script>window.hong = 1</script><img src=x onerror=\"window.hong = 1\">\n\n| A | B |\n|---|---|\n| 1 | 2 |";
  // "Chưa lưu" chỉ hiện 2 giây, máy bận là nhìn hụt, nên ghi lại mọi trạng thái đã hiện.
  await page.locator(".note-bar [role=status]").evaluate((status) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => seen.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
  });
  await content(page).fill(text);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen), { timeout: 15_000 })
    .toEqual(["Chưa lưu", "Đang lưu", "Đã lưu"]);
  expect(server.puts).toEqual([{ title: "Docker", contentMd: text, itemId: null, version: 1, overwrite: false }]);
  const preview = page.getByRole("button", { name: "Xem trước" });
  if (await preview.isVisible()) {
    await preview.click();
    await expect(content(page)).toBeHidden();
  }
  await expect(page.getByRole("heading", { name: "Cài Docker" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "2" })).toBeVisible();
  expect(await page.evaluate(() => "hong" in window)).toBe(false);
});

test("màn hẹp: ghi chú đã lưu mở ra để đọc, ghi chú trống thì mở ra để gõ", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await fakeNotes(page, [{ title: "Docker", contentMd: "Chạy **nền**" }, { title: "Trống" }]);
  await page.goto("/notes/n1");
  await expect(page.locator(".note-preview strong")).toHaveText("nền");
  await expect(content(page)).toBeHidden();
  await page.goto("/notes/n2");
  await expect(content(page)).toBeVisible();
});

test("Tập trung ẩn bản xem trước; thu hẹp cửa sổ rồi bấm Xem trước thì vẫn thấy bản xem trước", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fakeNotes(page, [{ title: "Khóa ngoại", contentMd: "Một **ghi chú** ngắn" }]);
  await page.goto("/notes/n1");
  const preview = page.locator(".note-preview");
  await expect(preview).toBeVisible();
  await page.getByRole("button", { name: "Tập trung" }).click();
  await expect(preview).toBeHidden();

  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("button", { name: "Xem trước", exact: true }).click();
  await expect(preview).toBeVisible();
});

test("ghi chú rất dài: vẫn lưu ngay, bản xem trước chỉ vẽ khi bấm", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes/n1");
  await content(page).fill("# Mở đầu\n\n" + "a".repeat(200 * 1024));
  await expect.poll(() => server.puts.length, { timeout: 5_000 }).toBe(1);
  await content(page).fill("# Mở đầu\n\n" + "Học Docker. ".repeat(3_000));
  const toPreview = page.getByRole("button", { name: "Xem trước", exact: true });
  if (await toPreview.isVisible()) await toPreview.click();
  await expect(page.getByRole("heading", { name: "Mở đầu" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cập nhật bản xem trước" }).click();
  await expect(page.getByRole("heading", { name: "Mở đầu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cập nhật bản xem trước" })).toHaveCount(0);
});

test("TC-26b còn chữ chưa lưu mà tải lại thì trình duyệt hỏi; đã lưu thì không hỏi", async ({ page }) => {
  await fakeNotes(page, [{ title: "Docker" }]);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  // Máy chậm: mỗi lần ghi nháp giữ kho thêm một lúc. Chữ cuối từng mất vì phải xếp hàng chờ lần ghi trước xong hẳn.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      const request = put.apply(this, args);
      let left = 400;
      const hold = () => {
        if (left-- <= 0) return;
        try {
          this.count().onsuccess = hold;
        } catch {
          // Lệnh ghi đã chốt thì không giữ thêm được nữa.
        }
      };
      hold();
      return request;
    };
  });
  await page.goto("/notes/n1");
  await content(page).click();
  const typed = "abcdefgh";
  await content(page).pressSequentially(typed);
  await page.reload();
  expect(dialogs).toEqual(["beforeunload"]);
  await expect(content(page)).toHaveValue(typed);
  await saveStatus(page, "Đã lưu");
  await content(page).click();
  await page.reload();
  await expect(content(page)).toHaveValue(typed);
  expect(dialogs).toHaveLength(1);
});

test("BR-43 nháp quá 7 ngày không được mở lại và không tự lưu lên máy chủ", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "cũ" }]);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  server.down = problem(503, "api_unavailable");
  await content(page).fill("nháp bỏ quên");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const open = indexedDB.open("learnops", 1);
        open.onsuccess = () => {
          const transaction = open.result.transaction("drafts", "readwrite");
          const store = transaction.objectStore("drafts");
          const all = store.getAll();
          all.onsuccess = () =>
            (all.result as { savedAt: number }[]).forEach((draft) =>
              store.put({ ...draft, savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 }),
            );
          transaction.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
  );
  server.down = null;
  server.puts.length = 0;
  await page.reload();
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  await page.waitForTimeout(500);
  expect(server.notes[0]!.contentMd).toBe("cũ");
});

test("TC-84 máy chủ không trả lời: báo sẽ thử lại, tải lại trang chữ vẫn còn, có lại thì tự lưu và xóa nháp", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "cũ" }]);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  server.down = problem(503, "api_unavailable");
  await content(page).fill("đừng mất");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  await page.reload();
  await expect(content(page)).toHaveValue("đừng mất");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  expect(await draftCount(page)).toBe(1);
  server.down = null;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await saveStatus(page, "Đã lưu");
  expect(server.notes[0]!.contentMd).toBe("đừng mất");
  await expect.poll(() => draftCount(page)).toBe(0);
});

test("rời trang khi chưa kịp lưu: chữ được lưu nốt; nháp sót tự gửi khi có mạng dù đang ở trang khác", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes/n1");
  await content(page).fill("gõ vội");
  await page.getByRole("link", { name: "Về danh sách ghi chú" }).click();
  await expect.poll(() => server.notes[0]!.contentMd).toBe("gõ vội");
  await page.getByRole("link", { name: "Docker" }).click();
  await toWrite(page);
  await expect(content(page)).toHaveValue("gõ vội");
  server.down = problem(503, "api_unavailable");
  await content(page).fill("gõ lúc mất mạng");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");
  await page.getByRole("link", { name: "Về danh sách ghi chú" }).click();
  await expect(page.getByText("Chưa kết nối được máy chủ")).toBeVisible();
  server.down = null;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => server.notes[0]!.contentMd).toBe("gõ lúc mất mạng");
});

test("TC-27, TC-83 nơi khác lưu trước: hiện hai bản, giữ bản của tôi thì ghi đè có chủ ý", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "gốc" }]);
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("gốc");
  Object.assign(server.notes[0]!, { contentMd: "bản từ tab khác", version: 8 });
  await content(page).fill("bản của tôi");
  await expect(page.getByRole("heading", { name: "Bản trên máy chủ" })).toBeVisible({ timeout: 8_000 });
  await expect(page.getByRole("textbox", { name: "Nội dung bản trên máy chủ" })).toHaveValue("bản từ tab khác");
  await expect(content(page)).toHaveValue("bản của tôi");
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Giữ bản của tôi" }).click();
  await saveStatus(page, "Đã lưu");
  expect(server.puts.at(-1)).toMatchObject({ contentMd: "bản của tôi", version: 8, overwrite: true });
  await expect(page.getByRole("heading", { name: "Bản trên máy chủ" })).toHaveCount(0);
});

test("TC-83 dùng bản trên máy chủ thì bỏ bản đang soạn và nháp", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "gốc" }]);
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("gốc");
  Object.assign(server.notes[0]!, { contentMd: "bản từ tab khác", version: 8 });
  await content(page).fill("bản của tôi");
  await page.getByRole("button", { name: "Dùng bản trên máy chủ" }).click({ timeout: 8_000 });
  await expect(content(page)).toHaveValue("bản từ tab khác");
  await saveStatus(page, "Đã lưu");
  await expect.poll(() => draftCount(page)).toBe(0);
  expect(server.puts).toHaveLength(1);
});

test("ghi chú bị xóa ở nơi khác: chữ còn để chép, bỏ bản này thì về danh sách và xóa nháp", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes/n1");
  await expect(content(page)).toBeVisible();
  server.notes = [];
  await content(page).fill("chữ cần chép");
  await expect(page.getByText("Ghi chú này đã bị xóa ở nơi khác.")).toBeVisible({ timeout: 8_000 });
  await expect(content(page)).toHaveValue("chữ cần chép");
  await page.getByRole("button", { name: "Bỏ bản này" }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect.poll(() => draftCount(page)).toBe(0);
});

test("TC-61 xóa không hỏi lại, lưu nốt chữ vừa gõ; Hoàn tác thì ghi chú về danh sách", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes/n1");
  await content(page).fill("vừa gõ xong");
  await page.getByRole("button", { name: "Thao tác với Docker" }).click();
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByText("Đã chuyển Docker vào thùng rác.")).toBeVisible();
  expect(server.deleted?.contentMd).toBe("vừa gõ xong");
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(page.getByRole("link", { name: "Docker" })).toBeVisible();
});

test("TC-121 thêm ghi chú từ mục học thì gắn sẵn mục đó; đổi sang mục khác và bỏ gắn được", async ({ page }) => {
  const server = await fakeNotes(page);
  await page.goto("/items/i1");
  await page.getByRole("button", { name: "Thêm ghi chú" }).click();
  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await slip.getByLabel("Nội dung ghi chú").fill("Ghi chú trong bài");
  await slip.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();
  await page.getByRole("button", { name: "Sổ bài này (1)" }).click();
  await page.getByRole("dialog", { name: "Sổ bài này (1)" }).getByRole("link", { name: /Ghi chú trong bài/ }).click();
  await expect(page).toHaveURL(/\/notes\/moi$/);
  await expect(page.getByRole("link", { name: "Quan hệ một-nhiều" })).toHaveAttribute("href", "/items/i1");
  await page.getByRole("button", { name: "Đổi bài học" }).click();
  await page.getByRole("combobox", { name: "Bài học" }).selectOption({ label: "Viết Dockerfile" });
  await page.getByRole("button", { name: "Gắn", exact: true }).click();
  await expect(page.getByRole("link", { name: "Viết Dockerfile" })).toBeVisible();
  await expect.poll(() => server.notes[0]!.itemId, { timeout: 8_000 }).toBe("i2");
  await page.getByRole("button", { name: "Bỏ gắn" }).click();
  await expect.poll(() => server.notes[0]!.itemId, { timeout: 8_000 }).toBeNull();
});

test("TC-175 mục đang gắn bị xóa ở nơi khác: chữ vẫn lưu, liên kết được bỏ", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", itemId: "da-xoa", itemTitle: "Mục đã xóa" }]);
  await page.goto("/notes/n1");
  await content(page).fill("vẫn lưu");
  await saveStatus(page, "Đã lưu");
  await expect(page.getByRole("button", { name: "Gắn với bài học" })).toBeVisible();
  expect(server.notes[0]!.contentMd).toBe("vẫn lưu");
  expect(server.puts).toHaveLength(1);
});

test("TC-126 tìm, lọc, xem thêm rồi mở một ghi chú: Quay lại, link về danh sách và tải lại đều giữ nguyên chỗ", async ({ page }) => {
  const server = await fakeNotes(
    page,
    Array.from({ length: 60 }, (_, i) => ({ title: `Docker ${i + 1}`, contentMd: "nội dung", itemId: i < 50 ? "i1" : null, itemTitle: ITEMS.i1 })),
    LESSONS,
  );
  // Sổ tay về chậm hơn danh sách: nó hiện ra sau thì cũng không được đẩy chỗ đang xem đi.
  await page.route("**/bff/api/roadmaps/r1/notebook", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fallback();
  });
  await page.goto("/notes");
  await page.getByLabel("Tìm trong ghi chú").fill("docker");
  await expect(page).toHaveURL(/\?q=docker$/);
  await page.getByRole("button", { name: "Lọc theo bài học" }).click();
  await page.getByRole("combobox", { name: "Bài học" }).selectOption({ label: "Quan hệ một-nhiều" });
  await page.getByRole("button", { name: "Lọc", exact: true }).click();
  await expect(page).toHaveURL(/\?q=docker&itemId=i1$/);
  await expect(page.getByText("Chỉ ghi chú của bài Quan hệ một-nhiều.")).toBeVisible();
  await page.getByRole("button", { name: "Xem thêm" }).click();
  await expect(page.getByRole("link", { name: "Docker 40", exact: true })).toBeVisible();

  const target = page.getByRole("link", { name: "Docker 35", exact: true });
  const samePlace = async () => {
    await expect(page).toHaveURL(/\/notes\?q=docker&itemId=i1$/);
    await expect(page.getByLabel("Tìm trong ghi chú")).toHaveValue("docker");
    await expect(target).toBeInViewport();
    await expect(page.locator(".records li")).toHaveCount(40);
  };
  await target.scrollIntoViewIfNeeded();
  await target.click();
  await toWrite(page);
  await expect(content(page)).toBeVisible();
  await page.goBack();
  await samePlace();
  await page.reload();
  await samePlace();
  await target.click();
  await page.getByRole("link", { name: "Về danh sách ghi chú" }).click();
  await samePlace();
  await page.getByRole("navigation", { name: "Trang chính" }).getByRole("link", { name: "Sổ tay" }).click();
  await expect(page.getByLabel("Tìm trong ghi chú")).toHaveValue("");
  expect(server.lists.filter((search) => search.includes("cursor=20")).length).toBeGreaterThanOrEqual(4);
});

test("TC-126 mở ghi chú khi sổ tay theo khóa chưa tải xong: về danh sách vẫn còn từ khóa", async ({ page }) => {
  await fakeNotes(page, Array.from({ length: 30 }, (_, i) => ({ title: `Docker ${i + 1}`, contentMd: "nội dung" })), LESSONS);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/bff/api/roadmaps/r1/notebook", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/notes?q=docker");
  await page.getByRole("link", { name: "Docker 3", exact: true }).click();
  await page.getByRole("link", { name: "Về danh sách ghi chú" }).click();
  await expect(page).toHaveURL(/\/notes\?q=docker$/);
  await expect(page.getByLabel("Tìm trong ghi chú")).toHaveValue("docker");
  release();
});

test("sổ tay theo khóa hiện ra giữa lúc đang bấm nút bên dưới: nút đứng yên, bấm vẫn trúng", async ({ page }) => {
  await fakeNotes(page, [{ title: "Docker" }], LESSONS);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/bff/api/roadmaps/r1/notebook", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/notes");
  const filter = page.getByRole("button", { name: "Lọc theo bài học" });
  await expect(page.getByRole("link", { name: "Docker" })).toBeVisible();
  await filter.hover();
  const before = (await filter.boundingBox())!;
  await page.mouse.down();
  release();
  await expect(page.getByRole("heading", { level: 2, name: "Viết Dockerfile" })).toBeAttached();
  await expect.poll(async () => Math.abs((await filter.boundingBox())!.y - before.y)).toBeLessThan(2);
  await page.mouse.up();
  await expect(page.getByRole("combobox", { name: "Bài học" })).toBeVisible();
});

test("gõ từ khóa trước khi trang chạy xong thì vẫn tìm", async ({ page }) => {
  await fakeNotes(page, [{ title: "Docker" }, { title: "Khóa ngoại" }]);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/**/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/notes", { waitUntil: "commit" });
  await page.getByLabel("Tìm trong ghi chú").fill("docker");
  release();
  await expect(page).toHaveURL(/\?q=docker$/);
  await expect(page.getByRole("link", { name: "Docker" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Khóa ngoại" })).toHaveCount(0);
});

test("bỏ lọc rồi sửa từ khóa ngay lập tức: bộ lọc cũ không quay lại", async ({ page }) => {
  await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes?q=khong-co&itemId=i2");
  await expect(page.getByText("Không tìm thấy ghi chú nào.")).toBeVisible();
  // Hai việc trong cùng một nhịp, React chưa kịp vẽ lại ở giữa.
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("#record-search")!;
    const clear = [...document.querySelectorAll("button")].find((button) => button.textContent === "Bỏ lọc")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "docker");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    clear.click();
  });
  await expect(page).toHaveURL(/\/notes\?q=docker$/);
  await expect(page.getByRole("link", { name: "Docker" })).toBeVisible();
});

test("không khớp từ khóa thì nói rõ, bỏ lọc thì hiện lại", async ({ page }) => {
  await fakeNotes(page, [{ title: "Docker" }]);
  await page.goto("/notes?q=khong-co&itemId=i2");
  await expect(page.getByText("Không tìm thấy ghi chú nào.")).toBeVisible();
  await page.getByRole("button", { name: "Bỏ lọc" }).click();
  await page.getByLabel("Tìm trong ghi chú").fill("");
  await expect(page.getByRole("link", { name: "Docker" })).toBeVisible();
  await expect(page).toHaveURL(/\/notes$/);
});

test("TC-115 hết phiên khi đang soạn: về đăng nhập, không hỏi chặn, đăng nhập lại chữ còn nguyên", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker" }]);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await page.goto("/notes/n1");
  await expect(content(page)).toBeVisible();
  server.down = problem(401, "unauthenticated");
  await content(page).fill("còn dở");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fnotes%2Fn1$/, { timeout: 8_000 });
  expect(dialogs).toEqual([]);
  server.down = null;
  await page.goto("/notes/n1");
  await expect(content(page)).toHaveValue("còn dở");
  await saveStatus(page, "Đã lưu");
});

test("TC-131 đăng xuất khi còn nháp thì hỏi; đồng ý thì xóa nháp; người khác không thấy nháp của mình", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "cũ" }]);
  let logouts = 0;
  await page.route("**/bff/auth/logout", (route) => {
    logouts++;
    return route.fulfill({ status: 204 });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  server.down = problem(503, "api_unavailable");
  await content(page).fill("nháp của A");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");

  // Phiên của A hết, B đăng nhập trên cùng trình duyệt.
  Object.assign(server, { userId: "u2", down: null });
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  await page.waitForTimeout(500);
  expect(server.puts).toEqual([]);

  Object.assign(server, { userId: "u1", down: problem(503, "api_unavailable") });
  await page.goto("/notes/n1");
  await expect(content(page)).toHaveValue("nháp của A");
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const dialog = page.getByRole("dialog", { name: "Bạn còn 1 thay đổi chưa lưu. Vẫn đăng xuất chứ?" });
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  await dialog.getByRole("button", { name: "Ở lại" }).click();
  expect(logouts).toBe(0);
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await dialog.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(logouts).toBe(1);
  expect(await draftCount(page)).toBe(0);
});

test("TC-131 đăng xuất từ trang giới thiệu cũng hỏi về nháp còn dở và xóa nháp", async ({ page }) => {
  const server = await fakeNotes(page, [{ title: "Docker", contentMd: "cũ" }]);
  let logouts = 0;
  await page.route("**/bff/auth/logout", (route) => {
    logouts++;
    return route.fulfill({ status: 204 });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/notes/n1");
  await toWrite(page);
  await expect(content(page)).toHaveValue("cũ");
  server.down = problem(503, "api_unavailable");
  await content(page).fill("nháp còn dở");
  await saveStatus(page, "Chưa lưu được, sẽ thử lại");

  await page.goto("/");
  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const dialog = page.getByRole("dialog", { name: "Bạn còn 1 thay đổi chưa lưu. Vẫn đăng xuất chứ?" });
  await expect(dialog).toBeVisible();
  expect(logouts).toBe(0);
  await dialog.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(logouts).toBe(1);
  expect(await draftCount(page)).toBe(0);
});
