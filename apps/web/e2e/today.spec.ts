import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test, type Reply } from "./support";

const OVERVIEW = {
  errorLogsLast7Days: 3,
  roadmaps: [
    {
      id: "r1",
      title: "Fullstack .NET",
      status: "studying",
      nextStep: { type: "item", id: "i2", title: "Truy vấn N+1", weekPosition: 2 },
      percent: 50,
      doneCount: 1,
      totalCount: 2,
      currentWeek: {
        id: "w2",
        position: 2,
        name: "EF Core",
        items: [
          { id: "i1", title: "Quan hệ một-nhiều", status: "done", version: 1, noteCount: 0, errorLogCount: 0 },
          { id: "i2", title: "Truy vấn N+1", status: "in_progress", version: 1, noteCount: 0, errorLogCount: 0 },
        ],
      },
      weeks: [{ id: "w2", position: 2, name: "EF Core", state: "current", percent: 50, doneCount: 1, totalCount: 2 }],
    },
  ],
};

const FULL_TODAY = {
  studyDate: "2026-12-29",
  timezone: "Asia/Ho_Chi_Minh",
  dayStartUtc: "2026-12-28T21:00:00Z",
  dayEndUtc: "2026-12-29T21:00:00Z",
  dailyGoal: 2,
  progress: {
    completedCount: 1,
    itemsDone: 1,
    homeworksSubmitted: 0,
    reviewsCompleted: 0,
    goalReached: false,
  },
  tasks: {
    review: { dueCount: 4, firstCardTitle: "FK lỗi khi migrate", doneToday: false },
    continueLearning: {
      type: "item",
      id: "i2",
      title: "Truy vấn N+1 trong EF Core",
      roadmapId: "r1",
      roadmapTitle: "Fullstack .NET",
      weekPosition: 2,
      doneToday: true,
    },
    oldError: {
      id: "e1",
      symptom: "CORS bị chặn khi gọi API cục bộ",
      createdAt: "2026-12-20T08:00:00Z",
      doneToday: false,
    },
  },
};

const EMPTY_TODAY = {
  ...FULL_TODAY,
  dailyGoal: 1,
  progress: {
    completedCount: 0,
    itemsDone: 0,
    homeworksSubmitted: 0,
    reviewsCompleted: 0,
    goalReached: false,
  },
  tasks: { review: null, continueLearning: null, oldError: null },
};

async function openToday(
  page: Page,
  todayReplies: Reply[],
  options?: {
    preferencesStatus?: number;
    overview?: object;
  },
) {
  let todayCalls = 0;
  const requestedUrls: string[] = [];
  const preferenceBodies: unknown[] = [];

  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư", dailyGoal: 2 } }));
  await page.route("**/bff/api/me/preferences", async (route) => {
    preferenceBodies.push(route.request().postDataJSON());
    const status = options?.preferencesStatus ?? 204;
    await route.fulfill(status === 204 ? { status: 204 } : { status, json: { code: "api_unavailable", status } });
  });
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: options?.overview ?? OVERVIEW }));
  await page.route("**/bff/api/roadmaps", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/bff/api/review/due*", (route) =>
    route.fulfill({ json: { dueCount: 0, newCount: 0, newRemainingToday: 10, incompleteErrorLogCount: 0, reviewedTodayCount: 0, cards: [] } }),
  );
  await page.route("**/bff/api/today*", async (route) => {
    requestedUrls.push(route.request().url());
    const reply = todayReplies[Math.min(todayCalls++, todayReplies.length - 1)]!;
    await route.fulfill({ status: reply.status, json: reply.body ?? {} });
  });

  await page.goto("/dashboard");
  return { requestedUrls, preferenceBodies };
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`TC-248 thẻ Hôm nay đủ 3 việc (${colorScheme}): toa đã làm sáng đèn, bấm 1 lần mở đúng chỗ, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const { requestedUrls } = await openToday(page, [{ status: 200, body: FULL_TODAY }]);
    const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });

    await expect(card.getByText("Hôm nay bạn đã xong 1/2 việc.")).toBeVisible();
    await expect(card.getByRole("link", { name: /Ôn thẻ.*4 thẻ đến hạn/ })).toHaveAttribute("href", "/review");
    const continueCar = card.getByRole("link", { name: /Học tiếp.*Truy vấn N\+1/ });
    await expect(continueCar).toHaveAttribute("href", "/items/i2");
    await expect(continueCar).toHaveAttribute("data-done", "true");
    await expect(continueCar).toContainText("Làm tiếp nếu muốn");
    await expect(card.getByText("Mục tiêu ngày", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: /Lỗi cũ.*CORS/ })).toHaveAttribute("href", "/error-logs/e1");
    expect(requestedUrls.some((url) => url.includes("tz="))).toBe(true);

    // Mọi nút và link trong thẻ phải cao ít nhất 44px.
    const smallTargets = await card.locator("a, button").evaluateAll((elements) =>
      elements
        .map((el) => ({ text: (el.textContent ?? "").trim(), height: el.getBoundingClientRect().height }))
        .filter((item) => item.height < 44),
    );
    expect(smallTargets).toEqual([]);

    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });

  test(`TC-248 thẻ Hôm nay hết việc (${colorScheme}): hiện lời khen ngắn và gợi ý, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openToday(page, [{ status: 200, body: EMPTY_TODAY }], { overview: { errorLogsLast7Days: 0, roadmaps: [] } });
    const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });

    await expect(card.getByText("Bạn chưa lên chuyến tàu nào. Chọn một khóa để bắt đầu nhé.")).toBeVisible();
    await expect(card.getByRole("link", { name: "Chọn một khóa học" })).toHaveAttribute("href", "/roadmaps");
    await expect(card.locator("li")).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("TC-248 đã có khóa mà hết việc: khen ngắn và gợi ý xem lại ghi chú", async ({ page }) => {
  await openToday(page, [{ status: 200, body: EMPTY_TODAY }]);
  await expect(page.getByText("Hôm nay gọn gàng rồi, bạn không còn việc tồn nào.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Xem lại ghi chú của bạn" })).toHaveAttribute("href", "/notes");
});

test("TC-248 thiếu từng việc thì ẩn đúng toa đó; bài tập dẫn tới /homeworks/:id", async ({ page }) => {
  await openToday(page, [
    {
      status: 200,
      body: {
        ...FULL_TODAY,
        tasks: {
          review: null,
          continueLearning: {
            type: "homework",
            id: "hw-9",
            title: null,
            roadmapId: "r1",
            roadmapTitle: "Fullstack .NET",
            weekPosition: 3,
            doneToday: false,
          },
          oldError: null,
        },
      },
    },
  ]);

  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });
  await expect(card.locator("li")).toHaveCount(1);
  await expect(card.getByRole("link", { name: /Học tiếp.*Bài tập tuần 3/ })).toHaveAttribute("href", "/homeworks/hw-9");
  await expect(card.getByText("Ôn thẻ")).toHaveCount(0);
  await expect(card.getByText("Lỗi cũ")).toHaveCount(0);
});

test("TC-248 đổi mục tiêu ngày bằng 3 nút và hoàn tác nếu PATCH lỗi", async ({ page }) => {
  const { preferenceBodies } = await openToday(page, [{ status: 200, body: FULL_TODAY }]);
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });
  const btn1 = card.getByRole("button", { name: "Mục tiêu 1 việc mỗi ngày" });
  const btn2 = card.getByRole("button", { name: "Mục tiêu 2 việc mỗi ngày" });
  const btn3 = card.getByRole("button", { name: "Mục tiêu 3 việc mỗi ngày" });

  await expect(btn2).toHaveAttribute("aria-pressed", "true");
  await btn1.click();
  await expect(btn1).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByText("Bạn đã đạt mục tiêu hôm nay (1/1 việc).")).toBeVisible();
  await expect.poll(() => preferenceBodies).toEqual([{ dailyGoal: 1 }]);

  await btn3.click();
  await expect(btn3).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByText("Hôm nay bạn đã xong 1/3 việc.")).toBeVisible();
  await expect.poll(() => preferenceBodies).toEqual([{ dailyGoal: 1 }, { dailyGoal: 3 }]);
});

test("TC-248 PATCH mục tiêu ngày lỗi thì giữ lại giá trị cũ và báo nhẹ", async ({ page }) => {
  await openToday(page, [{ status: 200, body: FULL_TODAY }], { preferencesStatus: 503 });
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });
  const btn2 = card.getByRole("button", { name: "Mục tiêu 2 việc mỗi ngày" });
  const btn3 = card.getByRole("button", { name: "Mục tiêu 3 việc mỗi ngày" });

  await btn3.click();
  await expect(card.getByText("Chưa lưu được mục tiêu mới. Bạn thử lại sau nhé.")).toBeVisible();
  await expect(btn2).toHaveAttribute("aria-pressed", "true");
});

test("TC-248 API /api/today lỗi 503: phần còn lại của Tổng quan vẫn dùng được và thử lại được", async ({ page }) => {
  await openToday(page, [{ status: 503, body: { code: "api_unavailable", status: 503 } }, { status: 200, body: FULL_TODAY }]);
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });

  await expect(card.getByText("Chưa tải được việc của hôm nay. Bạn bấm Thử lại nhé.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fullstack .NET" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Truy vấn N+1" })).toBeVisible();
  await expect(page.locator(".in-app").getByRole("alert")).toHaveCount(0);

  await card.getByRole("button", { name: "Thử lại" }).click();
  await expect(card.getByRole("link", { name: /Ôn thẻ.*4 thẻ đến hạn/ })).toBeVisible();
});

test("TC-248 co giãn 360x740, 768x800, 1280x800, 1536x730 không cuộn ngang, chữ không bị che hay cắt", async ({ page }) => {
  await openToday(page, [{ status: 200, body: FULL_TODAY }]);
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });
  await expect(card.getByRole("link", { name: /Ôn thẻ.*4 thẻ đến hạn/ })).toBeVisible();

  for (const viewport of [
    { width: 360, height: 740 },
    { width: 768, height: 800 },
    { width: 1280, height: 800 },
    { width: 1536, height: 730 },
  ]) {
    await page.setViewportSize(viewport);
    await expectNoSidewaysScroll(page);
    const issues = await card.evaluate((section) => {
      const bounds = section.getBoundingClientRect();
      const clipped = [...section.querySelectorAll<HTMLElement>("h2, p, a, button")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width === 0 || r.right > bounds.right + 2 || r.left < bounds.left - 2 || el.getBoundingClientRect().height < 12;
      });
      return clipped.map((el) => el.textContent?.trim() ?? el.tagName);
    });
    expect(issues, `viewport ${viewport.width}x${viewport.height}`).toEqual([]);
  }
});

test("TC-248 tắt chuyển động thì đổi trạng thái ngay không có transition", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openToday(page, [{ status: 200, body: FULL_TODAY }]);
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Hôm nay" }) });
  const btn1 = card.getByRole("button", { name: "Mục tiêu 1 việc mỗi ngày" });
  await expect(btn1).toBeVisible();
  const duration = await btn1.evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration).toBe("0s");
  await btn1.click();
  await expect(btn1).toHaveAttribute("aria-pressed", "true");
});

test("TC-248 khung thẻ Hôm nay hiện ngay và không đẩy nội dung nhảy chỗ ở 1280x800", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let releaseToday = () => {};
  const todayReady = new Promise<void>((resolve) => {
    releaseToday = resolve;
  });

  await fakeSession(page);
  await page.route("**/bff/api/me", (route) => route.fulfill({ json: { displayName: "Minh Thư", dailyGoal: 2 } }));
  await page.route("**/bff/api/dashboard", (route) => route.fulfill({ json: OVERVIEW }));
  await page.route("**/bff/api/roadmaps", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/bff/api/review/due*", (route) =>
    route.fulfill({ json: { dueCount: 0, newCount: 0, newRemainingToday: 10, incompleteErrorLogCount: 0, reviewedTodayCount: 0, cards: [] } }),
  );
  await page.route("**/bff/api/today*", async (route) => {
    await todayReady;
    await route.fulfill({ json: FULL_TODAY });
  });

  await page.goto("/dashboard");
  const roadmapHeading = page.getByRole("heading", { name: "Fullstack .NET" });
  await expect(roadmapHeading).toBeVisible();
  const yBefore = (await roadmapHeading.boundingBox())!.y;

  releaseToday();
  await expect(page.getByRole("link", { name: /Ôn thẻ.*4 thẻ đến hạn/ })).toBeVisible();
  const yAfter = (await roadmapHeading.boundingBox())!.y;
  expect(Math.abs(yAfter - yBefore)).toBeLessThanOrEqual(2);
});

test("nghỉ vài ngày, thẻ dồn lại nhiều: nói rõ mỗi lượt chỉ 5 thẻ", async ({ page }) => {
  await openToday(page, [
    { status: 200, body: { ...FULL_TODAY, tasks: { ...FULL_TODAY.tasks, review: { ...FULL_TODAY.tasks.review, dueCount: 43 } } } },
  ]);
  await expect(page.getByRole("link", { name: /43 thẻ đến hạn.*Mỗi lượt chỉ 5 thẻ/ })).toHaveAttribute("href", "/review");
});
