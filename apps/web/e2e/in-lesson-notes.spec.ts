import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  fakeSession,
  problem,
  test,
  type Reply,
} from "./support";

interface FakeNote {
  id: string;
  title: string | null;
  contentMd: string;
  itemId: string | null;
  version: number;
}

interface FakeErrorLog {
  id: string;
  symptom: string;
  rootCauseMd: string | null;
  fixMd: string | null;
  tags: string[];
  itemId: string | null;
  version: number;
}

const LONG_LESSON = [
  "Thư viện ở tuần đầu đã có user story và ERD, giờ cần API thật để giao diện thêm, xem, sửa và xóa đầu sách.",
  "## Vì sao mã trạng thái HTTP quan trọng",
  "Giao diện đọc mã trạng thái để hiểu kết quả trước khi đọc JSON. Trả 200 rỗng cho mọi lỗi sẽ buộc phía web đoán mò từng đường dẫn.",
  "Đoạn văn dài để trang đủ cao kiểm tra vị trí cuộn: " + "ASP.NET Core Minimal API trả đúng mã trạng thái HTTP. ".repeat(14),
  "```csharp\napp.MapPost(\"/api/books\", (CreateBookRequest req) =>\n{\n    return Results.Created(\"/api/books/1\", req);\n});\n```",
  "Hàm Results.Created đặt sẵn mã 201 và gắn header Location để phía web đọc lại ngay bản ghi vừa tạo.",
  ...Array.from(
    { length: 10 },
    (_, i) => `Đoạn giảng phụ số ${i + 1}: kiểm tra kỹ các mã trạng thái 200, 201, 204 và 404 khi gọi API thật.`,
  ),
  "## Thử nhanh",
  "1. Mã nào dùng khi tạo mới bản ghi thành công?\n2. Mã nào dùng khi không tìm thấy bản ghi?",
  "**Đáp án:**",
  "1. 201 Created.\n2. 404 Not Found.",
].join("\n\n");

async function setupLesson(
  page: Page,
  options: {
    descriptionMd?: string;
    playKey?: string;
    blockingHomeworkId?: string;
    notes?: FakeNote[];
    errorLogs?: FakeErrorLog[];
    notePostReply?: () => Reply | null;
    errorPostReply?: () => Reply | null;
    postDelayMs?: number;
  } = {},
) {
  let seq = 1;
  const server = {
    userId: "u1",
    notes: [...(options.notes ?? [])],
    errorLogs: [...(options.errorLogs ?? [])],
    notePosts: [] as Record<string, unknown>[],
    errorPosts: [] as Record<string, unknown>[],
    notePostReply: options.notePostReply ?? (() => null),
    errorPostReply: options.errorPostReply ?? (() => null),
  };

  await fakeSession(page);
  await page.route("**/bff/session", (route) => route.fulfill({ json: { userId: server.userId } }));
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: { id: "r1", title: "Fullstack .NET", structureVersion: 1, percent: 0, doneCount: 0, totalCount: 1, weeks: [] },
    }),
  );
  await page.route("**/bff/api/items/i1", (route) =>
    route.fulfill({
      json: {
        id: "i1",
        weekId: "w1",
        roadmapId: "r1",
        title: "Tạo CRUD bằng ASP.NET Core",
        descriptionMd: options.descriptionMd ?? LONG_LESSON,
        playKey: options.playKey ?? null,
        blockingHomeworkId: options.blockingHomeworkId ?? null,
        resourceUrl: null,
        status: "todo",
        version: 1,
        notes: server.notes.map((n) => ({ id: n.id, displayTitle: n.title || n.contentMd.split("\n")[0] || "" })),
        errorLogs: server.errorLogs.map((e) => ({ id: e.id, symptom: e.symptom })),
      },
    }),
  );
  await page.route(/\/bff\/api\/notes(\/|\?|$)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const id = url.pathname.split("/")[4];
    if (!id && req.method() === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      server.notePosts.push(body);
      if (options.postDelayMs) await new Promise((r) => setTimeout(r, options.postDelayMs));
      const forced = server.notePostReply();
      if (forced) return route.fulfill({ status: forced.status, json: forced.body });
      const created: FakeNote = {
        id: `n-new-${seq++}`,
        title: (body.title as string | null) ?? null,
        contentMd: (body.contentMd as string) ?? "",
        itemId: (body.itemId as string | null) ?? null,
        version: 0,
      };
      server.notes.unshift(created);
      return route.fulfill({ status: 201, json: { id: created.id, version: 0 } });
    }
    if (!id && req.method() === "GET") {
      return route.fulfill({
        json: {
          items: server.notes.map((n) => ({
            id: n.id,
            displayTitle: n.title || n.contentMd.split("\n").find((l) => l.trim()) || "",
            hasTitle: n.title !== null,
            excerpt: n.contentMd,
            itemTitle: "Tạo CRUD bằng ASP.NET Core",
            updatedAt: "2026-12-30T03:00:00Z",
          })),
          nextCursor: null,
        },
      });
    }
    const found = server.notes.find((n) => n.id === id);
    if (!found) return route.fulfill({ status: 404, json: problem(404, "not_found").body });
    return route.fulfill({ json: { ...found, itemTitle: "Tạo CRUD bằng ASP.NET Core", updatedAt: "2026-12-30T03:00:00Z" } });
  });
  await page.route(/\/bff\/api\/error-logs(\/|\?|$)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const id = url.pathname.split("/")[4];
    if (!id && req.method() === "POST") {
      const body = req.postDataJSON() as Record<string, unknown>;
      server.errorPosts.push(body);
      if (options.postDelayMs) await new Promise((r) => setTimeout(r, options.postDelayMs));
      const forced = server.errorPostReply();
      if (forced) return route.fulfill({ status: forced.status, json: forced.body });
      const created: FakeErrorLog = {
        id: `e-new-${seq++}`,
        symptom: (body.symptom as string) ?? "",
        rootCauseMd: (body.rootCauseMd as string | null) ?? null,
        fixMd: (body.fixMd as string | null) ?? null,
        tags: (body.tags as string[]) ?? [],
        itemId: (body.itemId as string | null) ?? null,
        version: 0,
      };
      server.errorLogs.unshift(created);
      return route.fulfill({ status: 201, json: { id: created.id, version: 0 } });
    }
    const found = server.errorLogs.find((e) => e.id === id);
    if (!found) return route.fulfill({ status: 404, json: problem(404, "not_found").body });
    return route.fulfill({ json: { ...found, itemTitle: "Tạo CRUD bằng ASP.NET Core", updatedAt: "2026-12-30T03:00:00Z" } });
  });

  await page.goto("/items/i1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tạo CRUD bằng ASP.NET Core");
  return server;
}

const openSlipDesktopOrMobile = async (page: Page, blockIndex = 0) => {
  await expect(page.locator("[data-in-lesson-notes]")).toBeVisible();
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await page.getByRole("region", { name: "Ghi nhanh trong bài" }).getByRole("button", { name: "Ghi chú" }).click();
    return;
  }
  const block = page.locator("[data-lesson-block]").nth(blockIndex);
  await block.hover();
  await block.locator("[data-clip-block]").click();
};

test("a) cuộn giữa bài, gõ dở ở Kiểm tra nhanh, ghi lỗi bấm Lưu hai lần: không nhảy cuộn, giữ câu trả lời, đúng 1 POST", async ({
  page,
}) => {
  const server = await setupLesson(page, { postDelayMs: 180 });
  const answerInput = page.getByRole("textbox", { name: /Câu trả lời của bạn cho câu 1/ });
  await answerInput.scrollIntoViewIfNeeded();
  await answerInput.fill("201 nhưng chưa rõ header");
  await page.evaluate(() => window.scrollTo({ top: Math.floor(document.body.scrollHeight * 0.45), behavior: "instant" }));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore).toBeGreaterThan(200);

  await page.getByRole("button", { name: "Ghi lỗi" }).evaluate((el) => (el as HTMLButtonElement).click());
  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await expect(slip).toBeVisible();
  await slip.getByLabel("Lỗi gì xảy ra?").fill("POST trả 200 thay vì 201");
  await slip.getByLabel(/Bạn sửa thế nào/).fill("Dùng Results.Created");

  const saveBtn = slip.getByRole("button", { name: "Lưu" });
  await saveBtn.dblclick();

  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();
  await expect(slip).toHaveCount(0);
  const scrollAfter = await page.evaluate(() => window.scrollY);
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(2);
  await expect(answerInput).toHaveValue("201 nhưng chưa rõ header");
  expect(server.errorPosts).toHaveLength(1);
  expect(server.errorPosts[0]).toMatchObject({
    symptom: "POST trả 200 thay vì 201",
    fixMd: "Dùng Results.Created",
    itemId: "i1",
  });
  await expect(page.getByRole("button", { name: "Sổ bài này (1)" })).toBeVisible();
});

test("b) bôi đen chữ thì thành trích dẫn > ..., tải lại thì mẩu giấy nằm đúng đoạn và ghi chú không trích nằm ở Sổ bài này", async ({
  page,
}) => {
  const server = await setupLesson(page, {
    notes: [{ id: "n-unquoted", title: "Ghi chú không trích", contentMd: "Nhắc chung cho cả bài.", itemId: "i1", version: 0 }],
  });
  const targetBlock = page.locator("[data-lesson-block]").filter({ hasText: "Results.Created đặt sẵn mã 201" }).first();
  const blockId = await targetBlock.getAttribute("data-lesson-block");
  expect(blockId).toBeTruthy();

  await targetBlock.locator("p").first().scrollIntoViewIfNeeded();
  await targetBlock.locator("p").first().evaluate((p) => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode()!;
    const idx = (node.textContent ?? "").indexOf("Results.Created");
    const range = document.createRange();
    range.setStart(node, Math.max(0, idx));
    range.setEnd(node, Math.max(0, idx) + "Results.Created đặt sẵn mã 201".length);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });

  // Không có `mouseup`, như lúc nhấn giữ trên điện thoại; nhích trang một chút thì nút vẫn còn.
  const quoteBtn = page.getByRole("button", { name: "Ghi lại câu này" });
  await expect(quoteBtn).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 24));
  await page.waitForTimeout(300);
  await expect(quoteBtn).toBeVisible();
  await quoteBtn.click();

  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await expect(slip).toContainText("Results.Created đặt sẵn mã 201");
  await slip.getByLabel("Nội dung ghi chú").fill("Nhớ gắn thêm Location header.");
  await slip.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();

  expect(server.notePosts).toHaveLength(1);
  expect(String(server.notePosts[0]!.contentMd)).toMatch(/^> Results\.Created đặt sẵn mã 201\n\nNhớ gắn thêm Location header\.$/);
  expect(server.notePosts[0]!.itemId).toBe("i1");

  await page.reload();
  const reloadedBlock = page.locator(`[data-lesson-block="${blockId}"]`);
  await expect(reloadedBlock.getByRole("link", { name: /Nhớ gắn thêm Location header/ })).toBeVisible();
  await expect(page.locator("[data-margin-gutter]").getByText("Ghi chú không trích")).toHaveCount(0);
  await page.getByRole("button", { name: "Sổ bài này (2)" }).click();
  await expect(page.getByRole("dialog", { name: "Sổ bài này (2)" }).getByText("Ghi chú không trích")).toBeVisible();
});

test("c) lỗi 503 khi lưu: phiếu vẫn mở, chữ còn nguyên, nút Lưu không bị đẩy mất, thử lại thì lưu được", async ({ page }) => {
  let fail = true;
  const server = await setupLesson(page, {
    errorPostReply: () => (fail ? problem(503, "api_unavailable") : null),
  });
  await openSlipDesktopOrMobile(page, 0);
  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await slip.getByRole("button", { name: "Lỗi", exact: true }).click();
  await slip.getByLabel("Lỗi gì xảy ra?").fill("Thiếu ràng buộc guid");
  await slip.getByLabel(/Bạn sửa thế nào/).fill("Dùng /{id:guid}");
  await slip.getByRole("button", { name: "Lưu" }).click();

  await expect(slip).toBeVisible();
  await expect(slip.getByRole("alert")).toBeVisible();
  await expect(slip.getByLabel("Lỗi gì xảy ra?")).toHaveValue("Thiếu ràng buộc guid");
  await expect(slip.getByLabel(/Bạn sửa thế nào/)).toHaveValue("Dùng /{id:guid}");
  const saveBox = (await slip.getByRole("button", { name: "Lưu" }).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(vp.height);

  fail = false;
  await slip.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();
  expect(server.errorPosts).toHaveLength(2);
});

test("d) đóng phiếu, đổi tab, tải lại trang thì nháp còn nguyên; đăng xuất thì xóa nháp", async ({ page }) => {
  await setupLesson(page);
  await page.route("**/bff/auth/logout", (route) => route.fulfill({ status: 204 }));
  await openSlipDesktopOrMobile(page, 0);
  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await slip.getByLabel("Nội dung ghi chú").fill("Nháp ghi chú còn sau khi reload");
  await slip.getByRole("button", { name: "Lỗi", exact: true }).click();
  await slip.getByLabel("Lỗi gì xảy ra?").fill("Nháp lỗi còn sau reload");
  await slip.getByRole("button", { name: "Đóng phiếu" }).click();
  await expect(slip).toHaveCount(0);

  await page.reload();
  await openSlipDesktopOrMobile(page, 0);
  await expect(slip.getByLabel("Lỗi gì xảy ra?")).toHaveValue("Nháp lỗi còn sau reload");
  await slip.getByRole("button", { name: "Ghi chú", exact: true }).click();
  await expect(slip.getByLabel("Nội dung ghi chú")).toHaveValue("Nháp ghi chú còn sau khi reload");
  await slip.getByRole("button", { name: "Đóng phiếu" }).click();

  await page.getByRole("button", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  const confirmDialog = page.getByRole("dialog", { name: /chưa lưu/ });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  const count = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const req = indexedDB.open("learnops", 1);
        req.onsuccess = () => {
          const c = req.result.transaction("drafts").objectStore("drafts").count();
          c.onsuccess = () => {
            req.result.close();
            done(c.result);
          };
        };
      }),
  );
  expect(count).toBe(0);
});

test("e) bàn phím từ mở phiếu, Escape trả focus về đúng kẹp giấy, tới lưu", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "Kẹp giấy lề phải chỉ dùng trên màn máy tính");
  const server = await setupLesson(page);
  const firstClip = page.locator("[data-clip-block]").first();
  await firstClip.focus();
  await expect(firstClip).toBeFocused();
  await page.keyboard.press("Enter");

  const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
  await expect(slip).toBeVisible();
  await expect(slip.getByLabel("Nội dung ghi chú")).toBeFocused();
  await page.keyboard.type("Viết bằng bàn phím");
  await page.keyboard.press("Escape");
  await expect(slip).toHaveCount(0);
  await expect(firstClip).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(slip.getByLabel("Nội dung ghi chú")).toHaveValue("Viết bằng bàn phím");
  await page.keyboard.press("Tab");
  await expect(slip.getByRole("button", { name: "Lưu" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu" })).toBeVisible();
  expect(server.notePosts).toHaveLength(1);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`f) ${colorScheme}: axe sạch, không cuộn ngang, căn mép phải 70rem, xếp chồng gọn 2 ghi chú cùng đoạn`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    const quoteText = "Hàm Results.Created đặt sẵn mã 201";
    await setupLesson(page, {
      notes: [
        { id: "n1", title: "Ghi chú 1", contentMd: `> ${quoteText}\n\nÝ nhớ thứ nhất.`, itemId: "i1", version: 0 },
        { id: "n2", title: "Ghi chú 2", contentMd: `> ${quoteText}\n\nÝ nhớ thứ hai.`, itemId: "i1", version: 0 },
      ],
    });
    const vp = page.viewportSize()!;
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    const stackBtn = page.getByRole("button", { name: /2 ghi chú/ });
    await expect(stackBtn).toBeVisible();
    await stackBtn.click();
    const firstStub = page.getByRole("link", { name: /Ý nhớ thứ nhất|Ghi chú 1/ });
    const secondStub = page.getByRole("link", { name: /Ý nhớ thứ hai|Ghi chú 2/ });
    const box1 = (await firstStub.boundingBox())!;
    const box2 = (await secondStub.boundingBox())!;
    expect(box2.y).toBeGreaterThanOrEqual(box1.y + box1.height - 1);

    await openSlipDesktopOrMobile(page, 0);
    const slip = page.getByRole("dialog", { name: "Phiếu ghi trong bài" });
    await expect(slip).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    if (vp.width >= 1024) {
      const pageBox = (await page.locator("[data-in-lesson-notes]").boundingBox())!;
      const notebookBox = (await page.getByRole("button", { name: "Sổ bài này (2)" }).boundingBox())!;
      const slipBox = (await slip.boundingBox())!;
      const textBox = (await page.locator("[data-lesson-block]").first().locator("[data-block-content]").boundingBox())!;
      expect(Math.abs(notebookBox.x + notebookBox.width - (pageBox.x + pageBox.width))).toBeLessThanOrEqual(2);
      expect(Math.abs(slipBox.x + slipBox.width - (pageBox.x + pageBox.width))).toBeLessThanOrEqual(2);
      expect(slipBox.x).toBeGreaterThanOrEqual(textBox.x + textBox.width);
    } else {
      const slipBox = (await slip.boundingBox())!;
      expect(slipBox.height).toBeLessThanOrEqual(vp.height * 0.5 + 1);
    }

    await slip.getByRole("button", { name: "Lỗi", exact: true }).click();
    await expectNoAxeViolations(page);
    await slip.getByRole("button", { name: "Đóng phiếu" }).click();

    await page.getByRole("button", { name: "Sổ bài này (2)" }).click();
    await expect(page.getByRole("dialog", { name: "Sổ bài này (2)" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("g) danh sách có khối code thụt vào vẫn là một danh sách; mục lục đưa tới đúng đề mục", async ({ page }) => {
  await setupLesson(page, {
    descriptionMd: [
      "## Chuẩn bị",
      "1. Cài công cụ:",
      "   ```bash\n   docker compose up -d\n\n   docker ps\n   ```",
      "   Chờ tới khi thấy chữ healthy.",
      "2. Mở trình duyệt.",
      "## Chạy thử",
      "Đoạn cuối.",
    ].join("\n\n"),
  });
  const lists = page.locator("[data-lesson-body] ol");
  await expect(lists).toHaveCount(1);
  await expect(lists.locator("> li")).toHaveCount(2);
  await expect(lists.locator("> li").first()).toContainText("docker compose up -d");
  await expect(lists.locator("> li").first()).toContainText("Chờ tới khi thấy chữ healthy.");

  // Màn rộng mục lục mở sẵn ở cột trái, màn hẹp thì gấp lại.
  const toc = page.locator("[data-lesson-toc]");
  await expect(toc).toBeVisible();
  if (page.viewportSize()!.width < 1200) await toc.getByText("Nội dung bài", { exact: true }).click();
  await page.getByRole("link", { name: "Chạy thử" }).click();
  await expect(page).toHaveURL(/#sec-chay-thu$/);
  await expect(page.getByRole("heading", { name: "Chạy thử" })).toBeInViewport();
  await expectNoAxeViolations(page);
});

test("h) mở phiếu trước khi nháp cũ tải xong: nháp cũ vẫn hiện lại, không bị xóa", async ({ page }) => {
  await setupLesson(page);
  await openSlipDesktopOrMobile(page, 0);
  const note = page.getByRole("dialog", { name: "Phiếu ghi trong bài" }).getByLabel("Nội dung ghi chú");
  await note.fill("chữ viết dở hôm qua");
  // Lần mở sau máy chủ trả lời chậm, nên nháp tới sau khi phiếu đã mở.
  await page.route("**/bff/session", async (route) => {
    await new Promise((done) => setTimeout(done, 2500));
    await route.fulfill({ json: { userId: "u1" } });
  });
  await page.reload();
  await openSlipDesktopOrMobile(page, 0);
  await expect(note).toHaveValue("");
  await expect(note).toHaveValue("chữ viết dở hôm qua");
  await page.reload();
  await openSlipDesktopOrMobile(page, 0);
  await expect(note).toHaveValue("chữ viết dở hôm qua");
});

test("i) màn chơi đang trên màn hình thì nút Ghi chú nổi không che; cuộn tới bài giảng thì nút hiện", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 1024, "Màn rộng không có nút nổi");
  await setupLesson(page, { playKey: "tone-track" });
  const write = page.getByRole("region", { name: "Ghi nhanh trong bài" });
  await page.getByRole("slider", { name: "Cần khởi hành" }).scrollIntoViewIfNeeded();
  await expect(write).toHaveCount(0);
  await page.locator("[data-lesson-block]").last().scrollIntoViewIfNeeded();
  await expect(write).toBeVisible();
});

test("k) tuần chưa mở: nút Ghi chú nổi không che link mở bài tập", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) >= 1024, "Màn rộng không có nút nổi");
  await setupLesson(page, { blockingHomeworkId: "h1" });
  const write = page.getByRole("region", { name: "Ghi nhanh trong bài" });
  await page.locator(".locked-notice").scrollIntoViewIfNeeded();
  await expect(write).toHaveCount(0);
  await page.locator("[data-lesson-block]").last().scrollIntoViewIfNeeded();
  await expect(write).toBeVisible();
});

test("l) Ctrl+Enter trong ô ghi chú thì lưu, đúng 1 POST", async ({ page }) => {
  const server = await setupLesson(page);
  await openSlipDesktopOrMobile(page, 0);
  const note = page.getByLabel("Nội dung ghi chú");
  await note.fill("201 là tạo mới");
  await note.press("Control+Enter");
  await expect(note).toBeHidden();
  expect(server.notePosts).toHaveLength(1);
  expect(server.notePosts[0]).toMatchObject({ contentMd: "201 là tạo mới" });
});

test("m) đọc dở giữa bài, mở lại thì có nút về đúng đoạn; đọc hết thì không mời nữa", async ({ page }) => {
  await setupLesson(page, { descriptionMd: Array.from({ length: 40 }, (_, i) => `Đoạn giảng số ${i + 1}: kiểm tra mã trạng thái khi gọi API thật.`).join("\n\n") });
  const readOn = page.getByRole("button", { name: "Đọc tiếp chỗ đang dở" });
  const saved = () => page.evaluate(() => localStorage.getItem("learnops.reading.i1"));
  await expect(readOn).toHaveCount(0);
  await page.locator("[data-lesson-block]").nth(8).evaluate((block) => block.scrollIntoView({ block: "start" }));
  await expect.poll(saved).not.toBeNull();
  const place = await saved();

  await page.reload();
  await readOn.click();
  await expect(page.locator(`[data-lesson-block="${place}"]`)).toBeFocused();
  await expect(page.locator(`[data-lesson-block="${place}"]`)).toBeInViewport();
  await expect(readOn).toHaveCount(0);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(saved).toBeNull();
});
