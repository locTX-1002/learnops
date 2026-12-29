import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const noteId = "01900000-0000-7000-8000-00000000c001";

for (const colorScheme of ["light", "dark"] as const) {
  test(`nhập và xuất ghi chú (${colorScheme}): axe sạch, không cuộn ngang`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);

    let savedNote = {
      id: noteId,
      title: "Ghi chú mẫu",
      contentMd: "Nội dung **Markdown** ban đầu.",
      itemId: null as string | null,
      itemTitle: null as string | null,
      version: 1,
      updatedAt: "2026-12-29T03:00:00Z",
    };

    await page.route("**/bff/api/**", (route) => {
      const method = route.request().method();
      const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
      if (path === "notes" && method === "GET") {
        return route.fulfill({
          json: {
            items: [
              {
                id: savedNote.id,
                displayTitle: savedNote.title,
                hasTitle: true,
                excerpt: savedNote.contentMd,
                itemTitle: null,
                updatedAt: savedNote.updatedAt,
              },
            ],
            nextCursor: null,
          },
        });
      }
      if (path === "notes" && method === "POST") {
        const body = route.request().postDataJSON() as { title: string | null; contentMd: string; itemId: string | null };
        savedNote = { ...savedNote, title: body.title ?? "", contentMd: body.contentMd, itemId: body.itemId };
        return route.fulfill({ status: 201, json: { id: noteId, version: 1 } });
      }
      if (path === `notes/${noteId}` && method === "GET") {
        return route.fulfill({ json: savedNote });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto("/notes");
    await expect(page.getByRole("button", { name: "Nhập từ file" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "fake.md",
      mimeType: "text/markdown",
      buffer: Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]),
    });
    await expect(page.locator('p[role="alert"]')).toContainText("không phải văn bản");

    await fileInput.setInputFiles({
      name: "ef-core.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Học EF Core\n\nDùng AsNoTracking cho truy vấn đọc."),
    });
    await expect(page).toHaveURL(new RegExp(`/notes/${noteId}$`));
    const openMenu = () => page.getByRole("button", { name: "Tải về ghi chú này" }).click();
    await openMenu();
    await expect(page.getByRole("button", { name: "Markdown (.md)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Trang web (.html)" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    const [mdDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Markdown (.md)" }).click(),
    ]);
    expect(mdDownload.suggestedFilename()).toBe("học-ef-core.md");

    await openMenu();
    const [htmlDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Trang web (.html)" }).click(),
    ]);
    expect(htmlDownload.suggestedFilename()).toBe("học-ef-core.html");
  });
}

test("nhập hỏng thì báo tại chỗ và chỉ gọi máy chủ một lần, không để lại ghi chú trống", async ({ page }) => {
  await fakeSession(page);
  const writes: string[] = [];
  await page.route("**/bff/api/**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: [], nextCursor: null } });
    writes.push(route.request().method());
    return route.fulfill({ status: 500, json: { code: "internal", status: 500 } });
  });
  await page.goto("/notes");
  await page.locator('input[type="file"]').setInputFiles({ name: "a.md", mimeType: "text/markdown", buffer: Buffer.from("# A") });
  await expect(page.locator('p[role="alert"]')).toBeVisible();
  await expect(page).toHaveURL(/\/notes$/);
  expect(writes).toEqual(["POST"]);
});

test("in ghi chú: bản in chỉ có nội dung đã trình bày, in xong thì trở lại như cũ", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute("data-printed", "yes");
  });
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) =>
    route.fulfill({
      json: {
        id: noteId,
        title: "Khóa ngoại",
        contentMd: "| Cột | Kiểu |\n| --- | --- |\n| id | uuid |\n\n- cha",
        itemId: null,
        itemTitle: null,
        version: 1,
        updatedAt: "2026-12-29T03:00:00Z",
      },
    }),
  );
  await page.goto(`/notes/${noteId}`);
  await page.getByRole("button", { name: "Tải về ghi chú này" }).click();
  await page.getByRole("button", { name: "In hoặc lưu PDF" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-printed", "yes");
  await page.emulateMedia({ media: "print" });
  const printed = page.locator(".print-note");
  await expect(printed.getByRole("cell", { name: "uuid" })).toBeVisible();
  await expect(printed.locator("ul")).toHaveCSS("list-style-type", "disc");
  await expect(page.getByRole("textbox", { name: "Tiêu đề (không bắt buộc)" })).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(printed).toHaveCount(0);
});
