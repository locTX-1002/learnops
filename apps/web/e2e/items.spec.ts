import type { Page } from "@playwright/test";
import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, type Reply } from "./support";

/** API giả một mục học: giữ phiên bản và từ chối phiên bản cũ như API thật. */
async function openItem(page: Page, fields: object = {}, beforeGoto?: () => Promise<void>) {
  const server = {
    item: {
      id: "i1",
      weekId: "w1",
      roadmapId: "r1",
      title: "Quan hệ một-nhiều",
      descriptionMd: null as string | null,
      resourceUrl: null as string | null,
      status: "todo",
      version: 1,
      notes: [] as object[],
      errorLogs: [] as object[],
      ...fields,
    },
    patches: [] as Record<string, unknown>[],
    /** Đặt trước phản hồi cho lệnh sửa kế tiếp. */
    next: null as Reply | null,
  };
  await fakeSession(page);
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: { id: "r1", title: "Backend .NET", structureVersion: 1, percent: null, doneCount: 0, totalCount: 0, weeks: [] },
    }),
  );
  await page.route("**/bff/api/items/i1", async (route) => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ json: server.item });
    if (method === "DELETE") return route.fulfill({ json: { batchId: "b1", unlinkedNotes: 0, unlinkedErrorLogs: 0 } });
    const { version, ...changes } = route.request().postDataJSON() as Record<string, unknown>;
    server.patches.push(changes);
    // Mạng chậm, để lộ lỗi khi rời ô và bấm nút xảy ra liền nhau.
    await new Promise((done) => setTimeout(done, 200));
    const reply = server.next ?? (version === server.item.version ? null : problem(409, "version_conflict"));
    server.next = null;
    if (reply) return route.fulfill({ status: reply.status, json: reply.body });
    Object.assign(server.item, changes, { version: server.item.version + 1 });
    return route.fulfill({ json: {} });
  });
  if (beforeGoto) await beforeGoto();
  await page.goto("/items/i1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quan hệ một-nhiều");
  return server;
}

/** Lệnh sửa nằm trong menu ba chấm, để lúc đọc không vướng mắt. */
async function edit(page: Page, command: string) {
  await page.getByRole("button", { name: /^Thao tác với/ }).click();
  await page.getByRole("button", { name: command }).click();
}

test("điện thoại: mở bài ra thấy ngay dòng đầu bài giảng; bài giảng đứng trước tài liệu và ghi chú", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openItem(page, { descriptionMd: "User story nói ai cần gì và để làm gì.", resourceUrl: "https://a.com", notes: [{ id: "n1", displayTitle: "Ghi chú Docker" }] });
  const top = async (text: string) => (await page.getByText(text, { exact: true }).first().boundingBox())!.y;
  const lecture = await top("User story nói ai cần gì và để làm gì.");
  expect(lecture).toBeLessThan(450);
  expect(await top("Tài liệu")).toBeGreaterThan(lecture);
  expect(await top("Của bạn")).toBeGreaterThan(await top("Tài liệu"));
  await expectNoSidewaysScroll(page);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`trang mục học ${colorScheme}: đủ mô tả, link, ghi chú, lỗi; axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openItem(page, {
      descriptionMd: `# Đọc trước\n\n\`\`\`\n${"docker run ".repeat(30)}\n\`\`\`\n\n| Cột | Nghĩa |\n|---|---|\n| FK | khóa ngoại |`,
      resourceUrl: `https://learn.microsoft.com/${"ef-core/".repeat(20)}`,
      notes: [{ id: "n1", displayTitle: "Ghi chú Docker" }],
      errorLogs: [{ id: "e1", symptom: "FK lỗi khi migrate" }],
    });
    // Ghi chú và lỗi thu gọn kèm số lượng, bấm một lần là thấy.
    await expect(page.getByText("Ghi chú Docker")).toBeHidden();
    await page.getByText("1 ghi chú, 1 lỗi").click();
    for (const text of ["Đọc trước", "khóa ngoại", "Ghi chú Docker", "FK lỗi khi migrate"]) {
      await expect(page.getByText(text)).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "Về lộ trình" })).toHaveAttribute("href", "/roadmaps/r1");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await edit(page, "Sửa mô tả");
    await expectNoAxeViolations(page);
  });
}

test("bài có nhiều ghi chú và lỗi: hiện 20 cái mới nhất kèm link xem hết của bài", async ({ page }) => {
  await openItem(page, {
    notes: Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, displayTitle: `Ghi chú ${i}` })),
    errorLogs: Array.from({ length: 19 }, (_, i) => ({ id: `e${i}`, symptom: `Lỗi ${i}` })),
  });
  await page.getByText("20+ ghi chú, 19 lỗi").click();
  await expect(page.getByRole("link", { name: "Xem mọi ghi chú của bài này" })).toHaveAttribute("href", /^\/notes\?itemId=/);
  await expect(page.getByRole("link", { name: "Xem mọi lỗi của bài này" })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("BR-43 mô tả tự lưu khi rời ô mà ô vẫn mở; bấm Xong chỉ gửi một lần rồi hiện bản đã trình bày", async ({ page }) => {
  const server = await openItem(page);
  await page.getByRole("button", { name: "Thêm mô tả" }).click();
  const box = page.getByRole("textbox", { name: "Mô tả" });
  await box.fill("**Khóa ngoại**");
  await box.blur();
  await expect.poll(() => server.item.descriptionMd).toBe("**Khóa ngoại**");
  await expect(box).toBeVisible();
  await box.fill("## Khóa ngoại");
  await page.locator("[data-lesson-body]").getByRole("button", { name: "Xong", exact: true }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Khóa ngoại" })).toBeVisible();
  expect(server.patches).toEqual([{ descriptionMd: "**Khóa ngoại**" }, { descriptionMd: "## Khóa ngoại" }]);
});

test("lưu mô tả hỏng thì ô còn mở, chữ còn nguyên, bấm Xong lần nữa thì gửi lại", async ({ page }) => {
  const server = await openItem(page);
  server.next = problem(503, "api_unavailable");
  await page.getByRole("button", { name: "Thêm mô tả" }).click();
  const box = page.getByRole("textbox", { name: "Mô tả" });
  await box.fill("Đừng mất");
  await page.locator("[data-lesson-body]").getByRole("button", { name: "Xong", exact: true }).click();
  await expect(page.getByText("Chưa kết nối được máy chủ")).toBeVisible();
  await expect(box).toHaveValue("Đừng mất");
  await page.locator("[data-lesson-body]").getByRole("button", { name: "Xong", exact: true }).click();
  await expect(box).toHaveCount(0);
  expect(server.item.descriptionMd).toBe("Đừng mất");
});

test("BR-42 mô tả vừa bị sửa ở nơi khác: giữ chữ đang gõ và cho xem bản kia trước khi lưu đè", async ({ page }) => {
  const server = await openItem(page, { descriptionMd: "Bản cũ" });
  await edit(page, "Sửa mô tả");
  const box = page.getByRole("textbox", { name: "Mô tả" });
  await box.fill("Bản của tôi");
  Object.assign(server.item, { descriptionMd: "Bản từ tab khác", version: 7 });
  await box.blur();
  await expect(page.getByText("Lộ trình vừa thay đổi ở nơi khác")).toBeVisible();
  await page.getByRole("button", { name: "Tải lại" }).click();
  await expect(page.getByRole("heading", { name: "Bản đã lưu ở nơi khác" })).toBeVisible();
  await expect(page.getByText("Bản từ tab khác")).toBeVisible();
  await expect(box).toHaveValue("Bản của tôi");
});

test("mô tả quá 10.000 ký tự thì báo và không gửi", async ({ page }) => {
  const server = await openItem(page);
  await page.getByRole("button", { name: "Thêm mô tả" }).click();
  await page.getByRole("textbox", { name: "Mô tả" }).fill("x".repeat(10_001));
  await page.locator("[data-lesson-body]").getByRole("button", { name: "Xong", exact: true }).click();
  await expect(page.getByText("Mô tả dài 10001 ký tự, tối đa 10.000.")).toBeVisible();
  expect(server.patches).toEqual([]);
});

test("BR-30 link tài liệu: tự thêm https, từ chối javascript, để trống thì xóa", async ({ page }) => {
  const server = await openItem(page);
  await page.getByRole("button", { name: "Thêm link tài liệu" }).click();
  const field = page.getByLabel("Link tài liệu, để trống để xóa");
  await field.fill("javascript:alert(1)");
  await field.press("Enter");
  await expect(page.getByText("Nhập link bắt đầu bằng http hoặc https")).toBeVisible();
  await field.fill("docs.docker.com");
  await field.press("Enter");
  await expect(page.getByRole("link", { name: "https://docs.docker.com" })).toHaveAttribute("rel", "noopener noreferrer");
  await edit(page, "Sửa link");
  await field.fill("");
  await field.press("Enter");
  await expect(page.getByRole("button", { name: "Thêm link tài liệu" })).toBeVisible();
  expect(server.patches).toEqual([{ resourceUrl: "https://docs.docker.com" }, { resourceUrl: null }]);
});

test("đổi trạng thái, đổi tên; xóa thì về lộ trình và còn nút Hoàn tác", async ({ page }) => {
  const server = await openItem(page);
  const status = page.getByRole("group", { name: "Trạng thái" });
  await status.getByRole("button", { name: "Đang làm" }).click();
  await expect(status.getByRole("button", { name: "Đang làm" })).toHaveAttribute("aria-pressed", "true");
  const menu = (name: string) => page.getByRole("button", { name: `Thao tác với ${name}` }).click();
  await menu("Quan hệ một-nhiều");
  await page.getByRole("button", { name: "Đổi tên" }).click();
  await page.getByLabel("Tên bài học").fill("Khóa ngoại");
  await page.getByLabel("Tên bài học").press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Khóa ngoại");
  expect(server.patches).toEqual([{ status: "in_progress" }, { title: "Khóa ngoại" }]);
  await menu("Khóa ngoại");
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
  await expect(page.getByRole("button", { name: "Hoàn tác" })).toBeVisible();
});

test("link lưu sẵn bị hỏng hoặc nguy hiểm: thành chữ thường, trang vẫn mở và sửa được", async ({ page }) => {
  await openItem(page, { resourceUrl: "javascript:alert(1)" });
  await expect(page.getByText("javascript:alert(1)")).toBeVisible();
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
  await edit(page, "Sửa link");
  await expect(page.getByLabel("Link tài liệu, để trống để xóa")).toBeVisible();
});

/** Lộ trình hai tuần; bài đang mở là bài cuối tuần 1. */
async function fakePlace(page: Page, lastWeek: object[]) {
  const lesson = (id: string, title: string) => ({ id, title, status: "todo", version: 1, position: 1, noteCount: 0, errorLogCount: 0 });
  await page.route("**/bff/api/roadmaps/r1", (route) =>
    route.fulfill({
      json: {
        id: "r1",
        title: "Backend .NET",
        structureVersion: 1,
        percent: 0,
        doneCount: 0,
        totalCount: 3,
        weeks: [
          { id: "w1", name: "SQL", version: 1, position: 1, percent: 0, items: [lesson("i0", "Khóa chính"), lesson("i1", "Quan hệ một-nhiều")] },
          { id: "w2", name: "EF", version: 1, position: 2, percent: null, items: lastWeek },
        ],
      },
    }),
  );
  await page.route("**/bff/api/items/i9", (route) =>
    route.fulfill({
      json: {
        id: "i9", weekId: "w2", roadmapId: "r1", title: "Truy vấn N+1", descriptionMd: null, resourceUrl: null,
        status: "todo", version: 1, notes: [], errorLogs: [],
      },
    }),
  );
  return lesson;
}

test("bài học: biết đang ở bài mấy, thấy điều kiện xong; Xong thì lưu rồi sang bài kế", async ({ page }) => {
  const server = await openItem(page, { descriptionMd: "Vì sao học.\n\n**Xong khi:** vẽ được hai bảng.\n\n**Đọc thêm:**\n\n- [Tài liệu](https://a.com)" });
  const lesson = await fakePlace(page, []);
  await fakePlace(page, [lesson("i9", "Truy vấn N+1")]);
  await page.reload();
  await expect(page.getByText("Tuần 1, bài 2/2")).toBeVisible();
  await expect(page.getByText("Vẽ được hai bảng.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Tài liệu" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Xong, sang bài kế" }).click();
  await expect(page).toHaveURL(/\/items\/i9$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Truy vấn N+1");
  expect(server.patches).toEqual([{ status: "done" }]);
  // Lỡ tay thì hoàn tác ngay ở trang kế, bài trở về trạng thái cũ.
  await expect(page.getByText(/Đã xong .*\./)).toBeVisible();
  await page.getByRole("button", { name: "Hoàn tác" }).click();
  await expect.poll(() => server.patches.length).toBe(2);
  expect(server.patches[1]).toEqual({ status: "todo" });
});

test("bài cuối: lưu hỏng thì ở lại và báo; lưu được thì về lộ trình", async ({ page }) => {
  const server = await openItem(page);
  await fakePlace(page, []);
  await page.reload();
  const finish = page.getByRole("button", { name: "Xong bài cuối, về lộ trình" });
  server.next = problem(503, "api_unavailable");
  await finish.click();
  await expect(page.getByText("Chưa kết nối được máy chủ.")).toBeVisible();
  await expect(page).toHaveURL(/\/items\/i1$/);
  await finish.click();
  await expect(page).toHaveURL(/\/roadmaps\/r1$/);
});

test.describe("video bài học", () => {
  const YOUTUBE_PATTERN = /https?:\/\/[^/]*(youtube|youtu\.be|ytimg|googlevideo)[^/]*\//i;
  const LESSON_WITH_VIDEO = [
    "User story nói ai cần gì và để làm gì. Tiêu chí chấp nhận biến câu đó thành điều kiện kiểm được.",
    "# Cách viết tiêu chí",
    "Mỗi tiêu chí gồm Given, When và Then rõ ràng để dễ kiểm chứng.",
    "**Xong khi:** viết được 2 tiêu chí Given/When/Then.",
    "**Video:** [How to Write Acceptance Criteria](https://www.youtube.com/watch?v=YLyjnhiDFno) (7 phút, tiếng Anh)",
  ].join("\n\n");

  async function interceptYouTube(page: Page) {
    const requested: string[] = [];
    page.on("request", (req) => {
      if (YOUTUBE_PATTERN.test(req.url())) requested.push(req.url());
    });
    await page.route(YOUTUBE_PATTERN, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="en"><head><title>YouTube</title></head><body>Player</body></html>',
      }),
    );
    return requested;
  }

  test("chỉ kết nối YouTube khi bấm; đặt sau mở đầu; mở bằng bàn phím và chuyển tiêu điểm vào iframe", async ({ page }) => {
    let ytRequests: string[] = [];
    await openItem(page, { descriptionMd: LESSON_WITH_VIDEO }, async () => {
      ytRequests = await interceptYouTube(page);
    });

    const playButton = page.getByRole("button", { name: /Phát video/ });
    const youtubeLink = page.getByRole("link", { name: "Xem trên YouTube" });
    await expect(playButton).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(ytRequests).toEqual([]);

    const openingBox = (await page.getByText("User story nói ai cần gì và để làm gì.", { exact: false }).boundingBox())!;
    const posterBox = (await playButton.boundingBox())!;
    const headingBox = (await page.getByRole("heading", { name: "Cách viết tiêu chí" }).boundingBox())!;
    const linkBox = (await youtubeLink.boundingBox())!;

    expect(openingBox.y).toBeLessThan(posterBox.y);
    expect(posterBox.y).toBeLessThan(headingBox.y);
    expect(posterBox.height).toBeGreaterThanOrEqual(44);
    expect(linkBox.height).toBeGreaterThanOrEqual(44);
    expect(posterBox.width / posterBox.height).toBeCloseTo(16 / 9, 1);

    await expect(page.getByText("How to Write Acceptance Criteria")).toBeVisible();
    await expect(page.getByText("7 phút")).toBeVisible();
    await expect(page.getByText("tiếng Anh")).toBeVisible();
    await expect(page.getByText("Bấm phát sẽ kết nối tới YouTube.")).toBeVisible();
    await expect(youtubeLink).toHaveAttribute("href", "https://www.youtube.com/watch?v=YLyjnhiDFno");

    await playButton.focus();
    await page.keyboard.press("Enter");

    const iframe = page.locator("iframe");
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/YLyjnhiDFno?autoplay=1&rel=0");
    await expect(iframe).toHaveAttribute("title", "How to Write Acceptance Criteria");
    await expect(iframe).toHaveAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
    await expect(iframe).toHaveAttribute("allowfullscreen", "");
    await expect(iframe).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    await expect(iframe).toBeFocused();
    await expect(youtubeLink).toBeVisible();
    await expect.poll(() => ytRequests).toEqual(["https://www.youtube-nocookie.com/embed/YLyjnhiDFno?autoplay=1&rel=0"]);
  });

  test("link giả mạo youtube.com.evil.test giữ nguyên là link thường", async ({ page }) => {
    await openItem(page, {
      descriptionMd: "Mở đầu.\n\n**Video:** [Clip giả](https://youtube.com.evil.test/watch?v=YLyjnhiDFno) (7 phút)",
    });
    await expect(page.getByRole("link", { name: "Clip giả" })).toHaveAttribute(
      "href",
      "https://youtube.com.evil.test/watch?v=YLyjnhiDFno",
    );
    await expect(page.getByRole("button", { name: /Phát video/ })).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`khung video ${colorScheme}: axe sạch và không cuộn ngang trước và sau khi bấm phát`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openItem(page, { descriptionMd: LESSON_WITH_VIDEO }, async () => {
        await interceptYouTube(page);
      });
      await expect(page.getByRole("button", { name: /Phát video/ })).toBeVisible();
      await expectNoAxeViolations(page);
      await expectNoSidewaysScroll(page);

      await page.getByRole("button", { name: /Phát video/ }).click();
      await expect(page.locator("iframe")).toBeVisible();
      await expectNoAxeViolations(page);
      await expectNoSidewaysScroll(page);
    });
  }
});

test.describe("toa tàu", () => {
  test.skip(({ browserName }) => browserName !== "chromium" && Boolean(process.env.CI), "Máy CI không có card đồ họa: vẽ bằng CPU quá chậm");

  test("bài học vẽ toa tàu; mất WebGL thì bài và chữ đang gõ vẫn còn", async ({ page }) => {
    await allowSoftwareWebGl(page);
    await openItem(page);
    const canvas = page.locator("canvas");
    await expect(canvas).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Thêm mô tả" }).click();
    const box = page.locator("textarea").first();
    await box.fill("đang gõ dở");
    await canvas.evaluate((element) => element.dispatchEvent(new Event("webglcontextlost")));
    await expect(canvas).toHaveCount(0);
    await expect(box).toHaveValue("đang gõ dở");
  });
});

test.describe("cập nhật nội dung khóa mẫu", () => {
  const TEMPLATE_ID = "backend-dotnet";
  const LESSON_TITLE = "Quan hệ một-nhiều";
  const OLD_BODY = "Nội dung cũ";
  const NEW_BODY = "Nội dung bài giảng mới nhất đã được cập nhật.";

  async function mockTemplateRoutes(
    page: Page,
    options: {
      templateId: string | null;
      latestDescriptionMd: string;
      syncReply?: () => Reply;
    },
  ) {
    let syncCalls = 0;
    await page.route("**/bff/api/roadmaps", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: "r1",
              templateId: options.templateId,
              status: "studying",
              nextStep: null,
              title: "Backend .NET",
              percent: 0,
              doneCount: 0,
              totalCount: 1,
            },
          ],
        },
      }),
    );
    await page.route("**/bff/api/roadmap-templates", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: TEMPLATE_ID,
              title: "Backend .NET",
              description: "Mô tả khóa học",
              category: "backend",
              level: "beginner",
              weekCount: 1,
              itemCount: 1,
              weeks: [{ name: "Tuần 1", items: [{ title: LESSON_TITLE, resourceUrl: null }] }],
            },
          ],
        },
      }),
    );
    await page.route(`**/bff/api/roadmap-templates/${TEMPLATE_ID}/items/1`, (route) =>
      route.fulfill({
        json: {
          templateId: TEMPLATE_ID,
          templateTitle: "Backend .NET",
          number: 1,
          itemCount: 1,
          weekPosition: 1,
          weekName: "Tuần 1",
          title: LESSON_TITLE,
          descriptionMd: options.latestDescriptionMd,
          resourceUrl: null,
        },
      }),
    );
    await page.route("**/bff/api/roadmaps/r1/sync-content", (route) => {
      syncCalls += 1;
      const reply = options.syncReply?.() ?? { status: 200, body: { updatedItems: 1 } };
      return route.fulfill({ status: reply.status, json: reply.body });
    });
    return () => syncCalls;
  }

  test("ẩn banner với bài đã mới nhất hoặc lộ trình tự tạo", async ({ page }) => {
    const lessonChecked = page.waitForResponse(`**/bff/api/roadmap-templates/${TEMPLATE_ID}/items/1`);
    await openItem(page, { descriptionMd: NEW_BODY }, async () => {
      await mockTemplateRoutes(page, { templateId: TEMPLATE_ID, latestDescriptionMd: NEW_BODY });
    });
    await lessonChecked;
    await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toHaveCount(0);

    await page.unrouteAll({ behavior: "ignoreErrors" });
    const roadmapsChecked = page.waitForResponse("**/bff/api/roadmaps");
    await openItem(page, { descriptionMd: OLD_BODY }, async () => {
      await mockTemplateRoutes(page, { templateId: null, latestDescriptionMd: NEW_BODY });
    });
    await roadmapsChecked;
    await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toHaveCount(0);
  });

  test("bấm 1 lần cập nhật thành công, làm mới bài giảng và báo lỗi nếu API hỏng", async ({ page }) => {
    let failOnce = true;
    const serverRef: { current?: Awaited<ReturnType<typeof openItem>> } = {};
    const getSyncCalls = await mockTemplateRoutes(page, {
      templateId: TEMPLATE_ID,
      latestDescriptionMd: NEW_BODY,
      syncReply: () => {
        if (failOnce) {
          failOnce = false;
          return problem(503, "api_unavailable");
        }
        if (serverRef.current) serverRef.current.item.descriptionMd = NEW_BODY;
        return { status: 200, body: { updatedItems: 1 } };
      },
    });
    serverRef.current = await openItem(page, { descriptionMd: OLD_BODY });

    const banner = page.getByRole("complementary", { name: "Cập nhật nội dung mới" });
    const syncBtn = banner.getByRole("button", { name: "Cập nhật nội dung mới" });
    await expect(syncBtn).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await syncBtn.click();
    await expect(banner.getByRole("status")).toContainText("Chưa thể cập nhật nội dung");
    await expect(syncBtn).toBeVisible();

    await syncBtn.click();
    await expect(banner.getByRole("status")).toContainText("Đã cập nhật 1 bài học");
    await expect(page.getByText(NEW_BODY)).toBeVisible();
    await expect(syncBtn).toHaveCount(0);
    expect(getSyncCalls()).toBe(2);

    await page.reload();
    await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toHaveCount(0);
  });

  test("updatedItems = 0 báo đã mới nhất và ẩn trong phiên hiện tại", async ({ page }) => {
    await mockTemplateRoutes(page, {
      templateId: TEMPLATE_ID,
      latestDescriptionMd: NEW_BODY,
      syncReply: () => ({ status: 200, body: { updatedItems: 0 } }),
    });
    await openItem(page, { descriptionMd: OLD_BODY });

    const banner = page.getByRole("complementary", { name: "Cập nhật nội dung mới" });
    await banner.getByRole("button", { name: "Cập nhật nội dung mới" }).click();
    await expect(banner.getByRole("status")).toContainText("đã là bản mới nhất");
    await page.reload();
    await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toHaveCount(0);
  });

  test("đóng banner thì ẩn trong phiên hiện tại", async ({ page }) => {
    await mockTemplateRoutes(page, { templateId: TEMPLATE_ID, latestDescriptionMd: NEW_BODY });
    await openItem(page, { descriptionMd: OLD_BODY });

    const banner = page.getByRole("complementary", { name: "Cập nhật nội dung mới" });
    await banner.getByRole("button", { name: "Ẩn thông báo cập nhật" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`banner cập nhật ${colorScheme}: axe sạch và không cuộn ngang`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openItem(page, { descriptionMd: OLD_BODY }, async () => {
        await mockTemplateRoutes(page, { templateId: TEMPLATE_ID, latestDescriptionMd: NEW_BODY });
      });
      await expect(page.getByRole("button", { name: "Cập nhật nội dung mới" })).toBeVisible();
      await expectNoAxeViolations(page);
      await expectNoSidewaysScroll(page);
    });
  }
});

test.describe("các bước của bài học", () => {
  const FILLER = Array.from({ length: 40 }, (_, line) => `Đoạn giảng số ${line + 1}.`).join("\n\n");
  const QUIZ = "## Thử nhanh\n\n1. Khóa `user_id` là gì?\n2. Câu thứ hai?\n\n**Đáp án:**\n\n1. Khóa ngoại.\n2. Đúng.";
  const CHINESE = `${FILLER}\n\n- **你好！** (*Nǐ hǎo!*) — Xin chào\n- **谢谢！** (*Xièxie!*) — Cảm ơn\n\n${QUIZ}`;
  const ENGLISH = `${FILLER}\n\n- **In my view, tests save time.** — Theo tôi, test tiết kiệm thời gian.\n- **I see your point, but it is slow.** — Tôi hiểu ý bạn, nhưng nó chậm.\n\n${QUIZ}`;
  const step = (page: Page, name: string) => page.getByRole("navigation", { name: /Các bước|Steps of/ }).getByRole("link", { name });

  /** Micro giả: đếm số lần tắt và cho phép giữ hộp hỏi quyền ở trạng thái chờ. */
  const fakeMic = (page: Page, isPending = false) =>
    page.addInitScript((waits) => {
      const state = { opened: 0, stopped: 0, grant: () => {} };
      Object.assign(window, { mic: state });
      const stream = { getTracks: () => [{ stop: () => (state.stopped += 1) }] };
      const getUserMedia = () =>
        new Promise((resolve) => {
          state.grant = () => {
            state.opened += 1;
            resolve(stream);
          };
          if (!waits) state.grant();
        });
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
      class FakeRecorder {
        static isTypeSupported = () => true;
        state = "inactive";
        mimeType = "audio/webm";
        ondataavailable: ((event: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = "recording";
        }
        stop() {
          this.state = "inactive";
          this.ondataavailable?.({ data: new Blob(["x"]) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, "MediaRecorder", { configurable: true, value: FakeRecorder });
    }, isPending);
  const mic = (page: Page) =>
    page.evaluate(() => {
      const { opened, stopped } = (window as unknown as { mic: { opened: number; stopped: number } }).mic;
      return { opened, stopped };
    });

  test("micro tắt khi đổi cách luyện và khi rời trang", async ({ page }) => {
    await fakeMic(page);
    await openItem(page, { descriptionMd: CHINESE });
    const record = page.getByRole("button", { name: "Ghi âm giọng bạn" });
    await record.click();
    await expect(page.getByRole("button", { name: "Dừng ghi âm" })).toBeVisible();
    expect(await mic(page)).toEqual({ opened: 1, stopped: 0 });
    await page.getByRole("button", { name: "Viết chữ" }).click();
    expect(await mic(page)).toEqual({ opened: 1, stopped: 1 });

    await page.getByRole("button", { name: "Nghe và nói" }).click();
    await record.click();
    await expect(page.getByRole("button", { name: "Dừng ghi âm" })).toBeVisible();
    await page.getByRole("link", { name: "Về lộ trình" }).click();
    await expect(page).toHaveURL(/\/roadmaps\/r1$/);
    // Địa chỉ đổi trước khi trang cũ được gỡ, nên phải chờ micro tắt.
    await expect.poll(() => mic(page)).toEqual({ opened: 2, stopped: 2 });
  });

  test("cho phép micro sau khi đã đổi cách luyện thì micro tắt ngay", async ({ page }) => {
    await fakeMic(page, true);
    await openItem(page, { descriptionMd: CHINESE });
    await page.getByRole("button", { name: "Ghi âm giọng bạn" }).click();
    await page.getByRole("button", { name: "Viết chữ" }).click();
    await page.evaluate(() => (window as unknown as { mic: { grant: () => void } }).mic.grant());
    await expect.poll(() => mic(page)).toEqual({ opened: 1, stopped: 1 });
  });

  test("gõ pinyin sai thanh thì báo sai thanh; đúng cả thanh mới là chính xác", async ({ page }) => {
    const server = await openItem(page, { descriptionMd: CHINESE });
    await page.getByRole("button", { name: "Gõ pinyin" }).click();
    await expect(page.getByText("Nǐ hǎo!", { exact: true })).toHaveCount(1); // chỉ còn trong bài giảng
    const input = page.getByLabel("Pinyin của mẫu này");
    await input.fill("ni2 hao3");
    expect(server.patches).toEqual([]);
    await input.press("Enter");
    await expect(page.getByText("Bạn gõ đúng chữ nhưng chưa đúng thanh.")).toBeVisible();
    await expect(page.getByText("Chính xác!")).toHaveCount(0);
    await input.fill("ni3 hao3");
    await input.press("Enter");
    await expect(page.getByText("Chính xác!")).toBeVisible();
    await expect(page.getByText("Bạn đã luyện đạt 1/2 mẫu.")).toBeVisible();
    await expect.poll(() => server.patches).toEqual([{ status: "in_progress" }]);
  });

  test("nghe và chép giấu câu cho tới khi chép đúng hoặc xem đáp án", async ({ page }) => {
    await openItem(page, { descriptionMd: ENGLISH });
    await page.getByRole("button", { name: "Nghe và chép" }).click();
    const practice = page.getByRole("region", { name: "Luyện tập" });
    await expect(practice.getByRole("button", { name: "Nghe mẫu" })).toBeVisible();
    await expect(practice).not.toContainText("In my view");
    await expect(practice).not.toContainText("tiết kiệm thời gian");
    await practice.getByRole("textbox").fill("in my view tests save");
    await practice.getByRole("button", { name: "Kiểm tra" }).click();
    await expect(practice).toContainText("số từ");
    await expect(practice).not.toContainText("Chính xác!");
    await expect(practice).not.toContainText("In my view");
    await practice.getByRole("button", { name: "Xem đáp án" }).click();
    await expect(practice).toContainText("In my view, tests save time.");
    // Chép lại sau khi xem đáp án thì không tính là luyện đạt.
    await practice.getByRole("textbox").fill("In my view, tests save time.");
    await practice.getByRole("button", { name: "Kiểm tra" }).click();
    await expect(practice).toContainText("Chính xác!");
    await expect(practice).toContainText("0/2");
  });

  test("bài giảng chỉ xong khi đã đọc tới cuối, kể cả khi nhảy bằng phím End", async ({ page }) => {
    await openItem(page, { descriptionMd: CHINESE });
    await expect(step(page, "Bài giảng")).toHaveAttribute("aria-current", "step");
    await page.getByRole("button", { name: "Đang làm" }).click();
    await expect(page.getByRole("button", { name: "Đang làm" })).toHaveAttribute("aria-pressed", "true");
    await expect(step(page, "Bài giảng")).not.toContainText("đã xong");
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await expect(step(page, "Bài giảng")).toContainText("đã xong");
    await expect(step(page, "Luyện tập")).toHaveAttribute("aria-current", "step");
  });

  test("nhảy bước: tắt chuyển động thì cuộn ngay, và focus theo tới bước đó", async ({ page }) => {
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      Object.assign(window, { scrolls: calls });
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (this.id.startsWith("step-")) calls.push((options as ScrollIntoViewOptions).behavior);
        original.call(this, options);
      };
    });
    const scrolls = () => page.evaluate(() => (window as unknown as { scrolls: string[] }).scrolls);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openItem(page, { descriptionMd: CHINESE });
    await step(page, "Luyện tập").press("Enter");
    await expect(page.locator("#step-practice")).toBeFocused();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await step(page, "Kiểm tra nhanh").press("Enter");
    await expect(page.locator("#step-check")).toBeFocused();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
    await step(page, "Luyện tập").press("Enter");
    expect(await scrolls()).toEqual(["smooth", "auto", "auto"]);
    await expect(page.getByRole("heading", { name: "Luyện tập" })).toBeInViewport({ ratio: 1 });
  });

  test("kiểm tra nhanh: tự chấm hết thì xong bước, không tự đánh dấu xong bài", async ({ page }) => {
    const server = await openItem(page, { descriptionMd: CHINESE });
    const check = page.getByRole("region", { name: "Kiểm tra nhanh" });
    await expect(page.getByText("user_id")).toHaveCount(1);
    await expect(check.getByText("Khóa ngoại.")).toBeHidden();
    await check.locator("summary").nth(0).click();
    await expect(check.getByText("Khóa ngoại.")).toBeVisible();
    await check.getByRole("button", { name: "Mình trả lời đúng" }).click();
    await check.locator("summary").nth(1).click();
    await check.getByRole("button", { name: "Mình cần xem lại" }).nth(1).click();
    await expect(check).toContainText("Bạn trả lời đúng 1/2 câu.");
    await expect(step(page, "Kiểm tra nhanh")).toContainText("đã xong");
    await expect(page.getByRole("button", { name: "Đang làm" })).toHaveAttribute("aria-pressed", "true");
    expect(server.patches).toEqual([{ status: "in_progress" }]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`bài có luyện tập ${colorScheme}: axe sạch, nút đủ 44px, không cuộn ngang`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openItem(page, { descriptionMd: CHINESE });
      for (const mode of ["Nghe và nói", "Viết chữ", "Gõ pinyin"]) {
        await page.getByRole("button", { name: mode }).click();
        await expectNoAxeViolations(page);
        await expectNoSidewaysScroll(page);
      }
      await page.getByRole("button", { name: "Viết chữ" }).click();
      await page.locator("#step-check summary").first().click();
      await expectNoAxeViolations(page);
      const small = await page
        .locator(".lesson-tools button, #step-practice button, #step-check button, #step-check summary, nav a[href^='#step-']")
        .evaluateAll((all) =>
          all
            .filter((element) => element.checkVisibility())
            .map((element) => ({ text: element.textContent, ...element.getBoundingClientRect().toJSON() }))
            .filter(({ width, height }) => width < 43.5 || height < 43.5)
            .map(({ text, width, height }) => `${text} ${width}x${height}`),
        );
      expect(small).toEqual([]);
      // Không có hàng nào cuộn ngang ngầm bên trong trang.
      const clipped = await page
        .locator(".lesson-tools, #step-practice *, nav:has(a[href^='#step-']) :not(.visually-hidden)")
        .evaluateAll((all) =>
          all
            .filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== "visible")
            .map((element) => `${element.tagName}.${element.className}`),
        );
      expect(clipped).toEqual([]);
    });
  }

  test.describe("bản tiếng Anh", () => {
    test.use({ locale: "en-US" });
    test("các bước không còn chữ tiếng Việt", async ({ page }) => {
      await openItem(page, {
        descriptionMd:
          "- **你好！** (*Nǐ hǎo!*) — Hello\n- **谢谢！** (*Xièxie!*) — Thanks\n\n## Quick check\n\n1. One?\n\n**Answers:**\n\n1. Yes.",
      });
      await expect(step(page, "Lesson")).toBeVisible();
      await expect(page.getByPlaceholder("Type your answer if you like")).toBeVisible();
      for (const name of ["Practice", "Quick check"]) {
        const region = page.getByRole("region", { name });
        await expect(region).toBeVisible();
        expect(await region.innerText()).not.toMatch(/[ăâđêôơưạảấầẩậắằặẹẻếềểệịỉọỏốồổộớờởợụủứừửựỳỹ]/i);
      }
    });
  });
});
