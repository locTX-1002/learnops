import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, problem, test, user } from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`chính sách quyền riêng tư ${colorScheme}: axe sạch, không cuộn ngang, đủ mục FR-15`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Chính sách quyền riêng tư" })).toBeVisible();
    await expect(page.getByText("30 ngày")).toBeVisible();
    await expect(page.getByText("7 ngày", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("32 ngày")).toBeVisible();
    await expect(page.getByText("Cloudflare Turnstile").first()).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

test("vào chính sách từ trang giới thiệu: dây rối không theo sang đè lên chữ, quay lại thì dây còn", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("canvas.film-canvas")).toHaveCount(1);
  await page.locator('footer a[href="/privacy"]').click();
  await expect(page.getByRole("heading", { name: "Chính sách quyền riêng tư" })).toBeVisible();
  await expect(page.locator("canvas.film-canvas, canvas.ropes")).toHaveCount(0);
  const header = await page.locator("header").first().boundingBox();
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
  await expect(page.locator(".motion-toggle")).toBeHidden();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("canvas.film-canvas")).toHaveCount(1);
});

test("cài đặt: danh sách thiết bị, xuất dữ liệu 429, xóa tài khoản với xác thực lại tại chỗ", async ({ page }) => {
  await fakeSession(page);
  const calls: string[] = [];
  let reauthed = false;

  await page.route("**/bff/me/export", (route) =>
    route.fulfill({
      status: 429,
      json: { status: 429, code: "rate_limited", retryAfterSeconds: 3600 },
    }),
  );

  await page.route("**/bff/api/**", (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    calls.push(`${method} ${path}`);

    if (method === "GET" && path === "me") return route.fulfill({ json: user });
    if (method === "GET" && path === "me/sessions") {
      return route.fulfill({
        json: {
          items: [
            {
              id: "s-current",
              userAgent: "Chrome Desktop",
              ip: "10.0.0.1",
              createdAt: "2026-12-28T00:00:00Z",
              lastSeenAt: "2026-12-28T02:00:00Z",
              isCurrent: true,
            },
            {
              id: "s-other",
              userAgent: "Firefox Laptop",
              ip: "10.0.0.2",
              createdAt: "2026-12-27T00:00:00Z",
              lastSeenAt: "2026-12-27T02:00:00Z",
              isCurrent: false,
            },
          ],
        },
      });
    }
    if (method === "DELETE" && path === "me/sessions/s-other") {
      return route.fulfill({ status: 204 });
    }
    if (method === "POST" && path === "me/delete") {
      if (!reauthed) {
        return route.fulfill({ status: 403, json: { status: 403, code: "reauth_required" } });
      }
      return route.fulfill({ status: 200, json: { status: "pending_deletion", deletionDueAt: "2027-01-04T03:00:00Z" } });
    }
    if (method === "POST" && path === "auth/reauthenticate") {
      reauthed = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });

  await page.route("**/bff/auth/logout", (route) => route.fulfill({ status: 204 }));

  await page.goto("/settings");
  await expect(page.getByText("Firefox Laptop")).toBeVisible();
  await page.getByRole("region", { name: "Thiết bị đang đăng nhập" }).getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await expect(page.getByText("Đã đăng xuất thiết bị đó.")).toBeVisible();

  await page.getByRole("button", { name: "Tải dữ liệu của tôi" }).click();
  await expect(page.getByText("Hôm nay bạn đã tải dữ liệu rồi.", { exact: false })).toBeVisible();

  await page.locator("summary", { hasText: "Xóa tài khoản" }).click();
  await page.getByLabel(`Gõ ${user.email} để xác nhận`).fill(user.email);
  await page.getByRole("button", { name: "Xóa tài khoản" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Mật khẩu hiện tại").last().fill("MatKhau!2026");
  await page.getByRole("button", { name: "Xóa tài khoản của tôi" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(calls).toContain("DELETE me/sessions/s-other");
  expect(calls).toContain("POST auth/reauthenticate");
});

test("tài khoản đang chờ xóa: hiện màn hình hủy yêu cầu xóa", async ({ page }) => {
  await fakeSession(page);
  let cancelled = false;
  await page.route("**/bff/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/bff/api/", "");
    if (path === "me") {
      return route.fulfill({
        json: {
          ...user,
          status: cancelled ? "active" : "pending_deletion",
          deletionDueAt: cancelled ? null : "2027-01-04T03:00:00Z",
        },
      });
    }
    if (path === "me/delete/cancel") {
      cancelled = true;
      return route.fulfill({ json: { status: "active" } });
    }
    if (path === "me/sessions") return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 403, json: problem(403, "account_pending_deletion").body });
  });

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Tài khoản đang chờ xóa" })).toBeVisible();
  await page.getByRole("button", { name: "Hủy yêu cầu xóa" }).click();
  await expect(page.getByRole("heading", { name: "Cài đặt" })).toBeVisible();
});
