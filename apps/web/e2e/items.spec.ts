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
