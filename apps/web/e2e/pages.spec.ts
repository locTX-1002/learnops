import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, mockBff, problem, test } from "./support";

const NO_GPU_FIREFOX = "Firefox trên máy CI không có card đồ họa: vẽ bằng CPU quá 20 giây mỗi khung";
const PAGES = ["/", "/login", "/signup", "/forgot-password"];

for (const path of PAGES) {
  for (const colorScheme of ["light", "dark"] as const) {
    for (const locale of ["vi", "en"] as const) {
      test(`TC-76 ${path} ${colorScheme} ${locale}: axe sạch, không cuộn ngang`, async ({ page, context }) => {
        await context.addCookies([{ name: "lang", value: locale, url: "http://localhost:3210" }]);
        await page.emulateMedia({ colorScheme });
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoAxeViolations(page);
        await expectNoSidewaysScroll(page);
      });
    }
  }
}

test("TC-51 lần đầu theo ngôn ngữ trình duyệt, tiếng khác tiếng Việt thì hiện tiếng Anh", async ({ browser, baseURL }) => {
  for (const [locale, title] of [
    ["vi-VN", "Đăng nhập"],
    ["fr-FR", "Sign in"],
  ]) {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await page.goto(`${baseURL}/login`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
    await context.close();
  }
});

test("TC-52, TC-97 đổi ngôn ngữ và sáng tối giữ nguyên chữ đang gõ, tải lại vẫn nhớ", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  const background = () => page.evaluate(() => getComputedStyle(document.querySelector(".public")!).backgroundColor);
  await expect.poll(background).toBe("rgb(29, 32, 33)");

  await page.getByLabel("Email").fill("dang-go@learnops.test");
  await page.getByRole("button", { name: "Nền sáng" }).click();
  await expect.poll(background).toBe("rgb(223, 227, 222)");
  await page.getByRole("button", { name: /English/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
  await expect(page).toHaveTitle("Sign in, LearnOps");
  await expect(page.getByLabel("Email")).toHaveValue("dang-go@learnops.test");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect.poll(background).toBe("rgb(223, 227, 222)");
});

test("lỗi đang hiện cũng đổi theo ngôn ngữ", async ({ page }) => {
  await mockBff(page, "login", [problem(401, "invalid_credentials")]);
  await page.goto("/login");
  await page.getByLabel("Email").fill("a@learnops.test");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("sai-mat-khau");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByText("Email hoặc mật khẩu không đúng.")).toBeVisible();
  await page.getByRole("button", { name: /English/ }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
});

test("từ trang giới thiệu bấm Bắt đầu học thì sang đăng ký, đoàn tàu vẫn còn bên cạnh", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Bắt đầu học" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  const train = () => page.evaluate(() => getComputedStyle(document.querySelector(".public")!, "::before").backgroundImage);
  await expect.poll(train).toContain("wide");
});

test("trang giới thiệu: chưa đăng nhập có Bắt đầu học và Đăng nhập, còn phiên thì mời Học tiếp", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Bắt đầu học" })).toHaveAttribute("href", "/signup");
  await expect(main.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login");
  await expect(main.getByRole("link", { name: "Tạo tài khoản miễn phí" })).toHaveAttribute("href", "/signup");

  await fakeSession(page);
  await page.goto("/");
  await expect(main.getByRole("link", { name: "Học tiếp" })).toHaveCount(2);
  await expect(main.getByRole("link", { name: "Học tiếp" }).first()).toHaveAttribute("href", "/dashboard");
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toHaveCount(0);
});

test("nút dừng chuyển động nhớ qua lần tải lại", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Dừng chuyển động" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.reload();
  await expect(page.getByRole("button", { name: "Bật chuyển động" })).toBeVisible();
});

test("CSP có nonce mới mỗi lần, không cho script nội tuyến", async ({ request }) => {
  const policies = await Promise.all(
    [1, 2].map(async () => (await request.get("/login")).headers()["content-security-policy"]!),
  );
  expect(policies[0]).not.toBe(policies[1]);
  expect(policies[0]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(policies[0]).not.toContain("unsafe");
  expect(policies[0]).toContain("frame-ancestors 'none'");
});

test("TC-130 hai trang mở từ link email không gửi Referer", async ({ request }) => {
  for (const path of ["/signup/set-password", "/reset-password"]) {
    const response = await request.get(`${path}?token=abc`);
    expect(response.headers()["referrer-policy"], path).toBe("no-referrer");
  }
});

test("trang không có: có tiêu đề tab, axe sạch", async ({ page }) => {
  await page.goto("/khong-co-trang-nay");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Không tìm thấy trang này");
  await expect(page).toHaveTitle("Không tìm thấy trang này, LearnOps");
  await expectNoAxeViolations(page);
});

test("máy tìm kiếm chỉ đọc trang công khai; có biểu tượng tab", async ({ page, request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /\n");
  expect(robots).toContain("Allow: /$");
  await page.goto("/login");
  const icon = await page.locator('link[rel="icon"]').first().getAttribute("href");
  expect((await request.get(icon!)).headers()["content-type"]).toContain("image/svg+xml");
  const preview = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(new URL(preview!).pathname)).headers()["content-type"]).toContain("image/png");
});

test("điện thoại: nút dừng chuyển động không che link ở chân trang", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  // Không có WebGL thì nút này tự ẩn.
  await allowSoftwareWebGl(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const link = (await page.getByRole("contentinfo").getByRole("link").boundingBox())!;
  const button = (await page.locator(".motion-toggle").boundingBox())!;
  const apart = link.y + link.height <= button.y || button.y + button.height <= link.y || link.x + link.width <= button.x || button.x + button.width <= link.x;
  expect(apart).toBe(true);
  // Trang đăng nhập chỉ có ảnh tĩnh nên không còn gì để dừng.
  await page.goto("/login");
  await expect(page.locator(".motion-toggle")).toBeHidden();
});

test("màn 360: thanh đầu trang giới thiệu nằm trọn trong màn hình", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const login = page.getByRole("banner").getByRole("link", { name: "Đăng nhập" });
  await expect(login).toBeInViewport({ ratio: 1 });
  // Trang này lúc nào cũng sáng theo phim, nên không có nút đổi nền.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Nền/ })).toHaveCount(0);
});
