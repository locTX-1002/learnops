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

test("TC-51 lần đầu theo ngôn ngữ trình duyệt, tiếng khác tiếng Việt thì hiện tiếng Anh", async ({ browser }) => {
  for (const [locale, title] of [
    ["vi-VN", "Đăng nhập"],
    ["fr-FR", "Sign in"],
  ]) {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await page.goto("http://localhost:3210/login");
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

test("dây 3D vẽ được và đi liền từ trang giới thiệu sang đăng ký", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await allowSoftwareWebGl(page);
  await page.goto("/");
  const ropes = page.locator("canvas.ropes");
  await expect(ropes).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });
  await expect(ropes).toHaveAttribute("data-scene", "landing");
  await ropes.evaluate((canvas) => (canvas.dataset.same = "yes"));

  await page.getByRole("link", { name: "Tạo tài khoản" }).first().click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(ropes).toHaveAttribute("data-scene", "coil");
  await expect(ropes).toHaveAttribute("data-same", "yes");
});

test("trang giới thiệu: chưa đăng nhập có hai nút cạnh nhau, còn phiên thì mời học tiếp", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Tạo tài khoản" }).first()).toBeVisible();
  await main.getByRole("link", { name: "Đăng nhập" }).first().click();
  await expect(page).toHaveURL(/\/login$/);

  await fakeSession(page);
  await page.goto("/");
  await expect(main.getByRole("link", { name: "Học tiếp" }).first()).toHaveAttribute("href", "/dashboard");
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toHaveCount(0);
});

test("cuộn trang giới thiệu lần lượt hiện bốn cảnh", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.ropes")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });
  for (const [progress, title] of [
    [0.31, "Kéo thẳng ra, lỗi nào cũng đọc được."],
    [0.64, "Mỗi tuần là một ga."],
    [1, "Gỡ từng sợi, bện thành nghề."],
  ] as const) {
    await page.evaluate((p) => {
      const story = document.querySelector<HTMLElement>("[data-rope-story]")!;
      scrollTo({ top: (story.offsetHeight - innerHeight) * p, behavior: "instant" });
    }, progress);
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  }
});

test("không có WebGL: trang vẫn đọc đủ bốn khối chữ và các phần giới thiệu, nút dừng chuyển động ẩn đi", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-ropes", "off", { timeout: 20_000 });
  for (const heading of await page.getByRole("heading").all()) await expect(heading).toBeVisible();
  // 4 cảnh dây + 2 tiêu đề phần Preview/Tracks + 6 tiêu đề toa lộ trình = 12 semantic headings.
  await expect(page.getByRole("heading")).toHaveCount(12);
  // Không còn gì chuyển động nên không để lại nút vô dụng.
  await expect(page.getByRole("button", { name: "Dừng chuyển động" })).toBeHidden();
});

test("nút dừng chuyển động nhớ qua lần tải lại", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), NO_GPU_FIREFOX);
  await allowSoftwareWebGl(page);
  await page.goto("/login");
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
  for (const path of ["/", "/login"]) {
    await page.goto(path);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const link = (await page.getByRole("contentinfo").getByRole("link").boundingBox())!;
    const button = (await page.locator(".motion-toggle").boundingBox())!;
    const apart = link.y + link.height <= button.y || button.y + button.height <= link.y || link.x + link.width <= button.x || button.x + button.width <= link.x;
    expect(apart, path).toBe(true);
  }
});
