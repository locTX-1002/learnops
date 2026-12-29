import type { Page } from "@playwright/test";
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

const symptom = (page: Page) => page.getByRole("textbox", { name: "Hiện tượng" });
const pasteButton = (page: Page) => page.getByRole("button", { name: "Dán lỗi vừa chép" });

async function openNewError(page: Page, copied: string | null) {
  await page.addInitScript((text) => {
    Object.defineProperty(navigator, "clipboard", {
      value: { readText: () => (text === null ? Promise.reject(new Error("denied")) : Promise.resolve(text)) },
    });
  }, copied);
  await fakeSession(page);
  const posts: { symptom: string; tags: string[]; rootCauseMd: string | null }[] = [];
  await page.route("**/bff/api/**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: [], nextCursor: null } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: "e1", itemId: null, version: posts.length } });
  });
  await page.goto("/error-logs/new");
  await expect(pasteButton(page)).toBeVisible();
  return posts;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`dán lỗi vừa chép (${colorScheme}): điền hiện tượng, che mật khẩu, gợi ý tag`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const posts = await openNewError(page, "Npgsql.PostgresException: 28P01\nHost=db;Password=hunter22;Port=5432");
    await expectNoAxeViolations(page);
    await pasteButton(page).click();
    await expect(symptom(page)).toHaveValue("Npgsql.PostgresException: 28P01\nHost=db;Password=***;Port=5432");
    await expect(pasteButton(page)).toHaveCount(0);
    await expect(page.getByText(/Đã che mật khẩu/)).toBeVisible();
    await page.getByRole("button", { name: "+ sql" }).click();
    await expect(page.getByRole("list", { name: "Tag" })).toContainText("sql");
    await expect.poll(() => posts.at(-1)?.tags).toEqual(["sql"]);
    expect(posts[0]!.rootCauseMd).toBeNull();
    expect(JSON.stringify(posts)).not.toContain("hunter22");
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("trình duyệt không cho đọc phần vừa chép thì chỉ cách dán tay, không lưu gì", async ({ page }) => {
  const posts = await openNewError(page, null);
  await pasteButton(page).click();
  await expect(page.getByText(/Trình duyệt không cho đọc/)).toBeVisible();
  await symptom(page).fill("Gõ tay");
  await expect(page.getByText(/Trình duyệt không cho đọc/)).toHaveCount(0);
  await expect.poll(() => posts.length).toBe(1);
});

test("mẫu ghi chú: ghi chú trống thì có, bấm xong con trỏ nằm ở chỗ trống đầu tiên rồi mẫu ẩn đi", async ({ page }) => {
  await fakeSession(page);
  const note = { id: "n1", title: "Bài học", contentMd: "", itemId: null, itemTitle: null, version: 1, updatedAt: "2026-12-29T05:00:00Z" };
  await page.route("**/bff/api/**", (route) =>
    route.fulfill({ json: route.request().method() === "GET" ? note : { ...note, version: 2 } }),
  );
  await page.goto("/notes/n1");
  await expect(page.getByRole("button", { name: "Tóm tắt bài" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Tóm tắt bài" }).click();
  const editor = page.getByRole("textbox", { name: "Nội dung, viết bằng markdown" });
  await expect(editor).toBeFocused();
  await page.keyboard.type("Khóa ngoại");
  await expect(editor).toHaveValue(/^## Ý chính\n- Khóa ngoại\n/);
  await expect(page.getByRole("button", { name: "Tóm tắt bài" })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});
