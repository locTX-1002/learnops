import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test, user } from "./support";

const noteId = "01900000-0000-7000-8000-00000000a001";
const itemId = "01900000-0000-7000-8000-00000000a002";

for (const colorScheme of ["light", "dark"] as const) {
  test(`AI settings và note quiz (${colorScheme}): axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    let consented = false;
    let enabled = true;

    await page.route("**/bff/api/**", (route) => {
      const method = route.request().method();
      const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
      if (path === "me") return route.fulfill({ json: user });
      if (path === "me/sessions") return route.fulfill({ json: { items: [] } });
      if (path === "ai/status") {
        return route.fulfill({
          json: {
            consented,
            enabled,
            dailyLimitTokens: 20000,
            tokensUsedToday: 4000,
            usedPercent: 20,
            pausedUntil: null,
            regionBlocked: false,
            configured: true,
          },
        });
      }
      if (method === "PATCH" && path === "ai/settings") {
        const body = route.request().postDataJSON() as { acceptConsent?: boolean; enabled?: boolean };
        if (body.acceptConsent) consented = true;
        if (typeof body.enabled === "boolean") enabled = body.enabled;
        return route.fulfill({ status: 204 });
      }
      if (path === `notes/${noteId}` && method === "GET") {
        return route.fulfill({
          json: { id: noteId, title: "LINQ", contentMd: "Where Select", itemId: null, itemTitle: null, version: 1, updatedAt: "2026-12-28T03:00:00Z" },
        });
      }
      if (path === `notes/${noteId}/ai-questions` && method === "GET") {
        return route.fulfill({ json: { items: [] } });
      }
      if (path === `notes/${noteId}/ai-questions` && method === "POST") {
        return route.fulfill({
          json: {
            id: "01900000-0000-7000-8000-00000000a099",
            noteRowVersion: 0,
            isNoteModified: true,
            provider: "gemini",
            model: "gemini-2.0-flash",
            promptVersion: "v1",
            language: "vi",
            status: "done",
            inputTokens: 100,
            outputTokens: 200,
            createdAt: "2026-12-28T03:00:00Z",
            completedAt: "2026-12-28T03:00:05Z",
            questions: [
              { id: "q1", position: 1, question: "LINQ Where làm gì?", answer: "Lọc phần tử.", citation: "Where Select" },
            ],
          },
        });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto("/settings");
    await expect(page.getByText("Hôm nay bạn đã dùng 20% lượt AI")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.goto(`/notes/${noteId}`);
    await page.getByRole("button", { name: "Soạn câu hỏi" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Tôi hiểu và đồng ý" }).click();
    await expect(page.getByText("Ghi chú đã sửa sau khi soạn")).toBeVisible();
    await expect(page.getByText("LINQ Where làm gì?")).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("AI Copilot Drawer trên trang bài học stream SSE", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    if (path === "ai/status") {
      return route.fulfill({
        json: {
          consented: true,
          enabled: true,
          dailyLimitTokens: 20000,
          tokensUsedToday: 0,
          usedPercent: 0,
          pausedUntil: null,
          regionBlocked: false,
          configured: true,
        },
      });
    }
    if (path === `items/${itemId}`) {
      return route.fulfill({
        json: {
          id: itemId,
          roadmapId: "01900000-0000-7000-8000-00000000r001",
          weekId: "01900000-0000-7000-8000-00000000w001",
          title: "Async/Await",
          descriptionMd: "Hiểu Task và deadlock",
          resourceUrl: null,
          status: "todo",
          version: 1,
          notes: [],
          errorLogs: [],
        },
      });
    }
    if (path.startsWith("roadmaps/")) {
      return route.fulfill({
        json: {
          id: "01900000-0000-7000-8000-00000000r001",
          title: "C#",
          percent: 0,
          doneCount: 0,
          totalCount: 1,
          structureVersion: 0,
          weeks: [
            {
              id: "01900000-0000-7000-8000-00000000w001",
              position: 1,
              name: "Tuần 1",
              version: 0,
              percent: 0,
              doneCount: 0,
              totalCount: 1,
              items: [{ id: itemId, position: 1, title: "Async/Await", status: "todo", version: 1, resourceUrl: null, descriptionMd: null }],
            },
          ],
        },
      });
    }
    return route.fulfill({ status: 204 });
  });

  await page.route("**/bff/ai/chat/stream", (route) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8" },
      body: 'data: {"delta":"Async giúp "}\n\ndata: {"delta":"không chặn luồng."}\n\ndata: [DONE]\n\n',
    }),
  );

  await page.goto(`/items/${itemId}`);
  await page.getByRole("button", { name: "Hỏi Tàu" }).click();
  await page.getByRole("button", { name: "Tóm tắt 3 ý chính" }).click();
  await expect(page.getByText("Async giúp không chặn luồng.")).toBeVisible();
  await page.getByLabel("Câu hỏi của bạn").fill("Giải thích async");
  await page.getByRole("button", { name: "Gửi" }).click();
  await expect(page.getByText("Async giúp không chặn luồng.")).toBeVisible();
  await expectNoAxeViolations(page);
});
