import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const ME = {
  id: "u1",
  email: "ban@learnops.test",
  displayName: "Minh Thư",
  uiLanguage: "vi",
  uiTheme: "system",
  createdAt: "2026-10-01T00:00:00Z",
};

const DASHBOARD = {
  displayName: "Minh Thư",
  errorLogsLast7Days: 0,
  roadmaps: [],
  studyActivity: {
    currentStreakDays: 2,
    longestStreakDays: 5,
    activeDaysLast84Days: 6,
    actionsLast7Days: 4,
    days: [{ date: "2026-12-29", count: 2 }],
  },
};

test("main nav shows the due badge on Practice, 4-tab mobile bar fits cleanly, and ? opens shortcuts dialog", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/me", (r) => r.fulfill({ json: ME }));
  await page.route("**/bff/api/dashboard", (r) => r.fulfill({ json: DASHBOARD }));
  await page.route("**/bff/api/today**", (r) =>
    r.fulfill({ json: { dailyGoal: 3, doneToday: 1, streakDays: 2, reviewDueCount: 7, nextItem: null, nextHomework: null } }),
  );
  await page.route("**/bff/api/review/due**", (r) =>
    r.fulfill({
      json: {
        dueCount: 7,
        newCount: 3,
        newRemainingToday: 7,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 1,
        cards: [],
      },
    }),
  );

  await page.goto("/profile");
  const nav = page.locator("header.app-header nav");
  const practiceLink = nav.getByRole("link", { name: /Luyện tập/ });
  await expect(practiceLink).toHaveAttribute("href", "/practice");
  await expect(practiceLink.locator(".nav-badge")).toHaveText("7");

  const links = await nav.locator("a").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent?.trim() ?? "", x: r.x, y: r.y, w: r.width, h: r.height };
    }),
  );
  expect(links).toHaveLength(4);
  for (let i = 0; i < links.length; i++) {
    for (let j = i + 1; j < links.length; j++) {
      const a = links[i]!;
      const b = links[j]!;
      const overlap = a.x < b.x + b.w - 1 && a.x + a.w > b.x + 1 && a.y < b.y + b.h - 1 && a.y + a.h > b.y + 1;
      expect(overlap).toBe(false);
    }
  }

  // Pressing ? opens keyboard shortcuts dialog; Esc closes it.
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Phím tắt" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Ctrl")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("bug-hunt renders syntax-colored code tokens cleanly", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/review/due**", (r) =>
    r.fulfill({
      json: {
        dueCount: 0,
        newCount: 0,
        newRemainingToday: 10,
        incompleteErrorLogCount: 0,
        reviewedTodayCount: 0,
        cards: [],
      },
    }),
  );
  await page.goto("/practice/bug-hunt");
  await expect(page.locator("code span[class*='tok_keyword']").first()).toBeVisible();
  await expect(page.locator("code span[class*='tok_string']").first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});
