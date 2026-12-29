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
        return route.fulfill({ status: 201, json: { id: noteId, version: 0 } });
      }
      if (path === `notes/${noteId}` && method === "PUT") {
        const body = route.request().postDataJSON() as { title: string | null; contentMd: string; itemId: string | null };
        savedNote = {
          ...savedNote,
          title: body.title ?? "",
          contentMd: body.contentMd,
          itemId: body.itemId,
          version: 1,
        };
        return route.fulfill({
          json: { id: noteId, title: savedNote.title, itemId: savedNote.itemId, version: 1, updatedAt: savedNote.updatedAt },
        });
      }
      if (path === `notes/${noteId}` && method === "GET") {
        return route.fulfill({ json: savedNote });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto("/notes");
    await expect(page.getByRole("button", { name: "Nhập .md/.txt" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "fake.md",
      mimeType: "text/markdown",
      buffer: Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]),
    });
    await expect(page.locator('p[role="alert"]')).toContainText("nhị phân");

    await fileInput.setInputFiles({
      name: "ef-core.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Học EF Core\n\nDùng AsNoTracking cho truy vấn đọc."),
    });
    await expect(page).toHaveURL(new RegExp(`/notes/${noteId}$`));
    await expect(page.getByRole("button", { name: "Xuất .md" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Xuất .html" })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);

    const [mdDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Xuất .md" }).click(),
    ]);
    expect(mdDownload.suggestedFilename()).toBe("học-ef-core.md");

    const [htmlDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Xuất .html" }).click(),
    ]);
    expect(htmlDownload.suggestedFilename()).toBe("học-ef-core.html");
  });
}
