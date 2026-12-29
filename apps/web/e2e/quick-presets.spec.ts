import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`nút nhanh 1 chạm (${colorScheme}): mẫu ghi chú, checklist, preset lỗi và tag nhanh`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);

    await page.route("**/bff/api/**", (route) => {
      const method = route.request().method();
      const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
      if (path === "notes/n1" && method === "GET") {
        return route.fulfill({
          json: {
            id: "n1",
            title: "Bài học",
            contentMd: "",
            itemId: null,
            itemTitle: null,
            version: 1,
            updatedAt: "2026-12-29T05:00:00Z",
          },
        });
      }
      if (path === "notes/n1" && method === "PUT") {
        const body = route.request().postDataJSON() as { title: string | null; itemId: string | null };
        return route.fulfill({
          json: { id: "n1", title: body.title, itemId: body.itemId, version: 2, updatedAt: "2026-12-29T05:01:00Z" },
        });
      }
      if (path === "error-logs" && method === "GET") {
        return route.fulfill({ json: { items: [], nextCursor: null } });
      }
      if (path === "tags") {
        return route.fulfill({ json: { items: [] } });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto("/notes/n1");
    await page.getByRole("button", { name: "Tóm tắt bài" }).click();
    const editor = page.getByRole("textbox", { name: "Nội dung, viết bằng markdown" });
    await expect(editor).toHaveValue(/## Ý chính/);
    await page.getByRole("button", { name: "Checklist", exact: true }).click();
    await expect(editor).toHaveValue(/- \[ \] /);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    await page.goto("/error-logs");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await page.getByRole("link", { name: "API / 500" }).click();
    await expect(page).toHaveURL(/\/error-logs\/new\?preset=api$/);
    await expect(page.getByRole("textbox", { name: "Hiện tượng" })).toHaveValue("");
    await expect(page.getByRole("list", { name: "Tag" })).toContainText("api");
    await page.getByRole("button", { name: "+ sql" }).click();
    await expect(page.getByRole("list", { name: "Tag" })).toContainText("sql");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}
