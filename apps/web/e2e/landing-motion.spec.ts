import { allowSoftwareWebGl, expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from "./support";

test("station rail shows 4 stops, jumps between scenes on click, and stays axe clean", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.ropes")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const rail = page.locator("[data-rope-rail]");
  await expect(rail).toBeVisible();
  await expect(rail.locator("[data-stop]")).toHaveCount(4);
  await expect(rail.locator('[data-stop="0"]')).toHaveAttribute("aria-current", "step");

  await rail.locator('[data-stop="1"]').click();
  await expect(page.getByRole("heading", { name: "Kéo thẳng ra, lỗi nào cũng đọc được." })).toBeVisible({ timeout: 10_000 });
  await expect(rail.locator('[data-stop="1"]')).toHaveAttribute("aria-current", "step");

  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("primary CTA magnetic pull responds to pointer and resets on leave", async ({ page, browserName }) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.ropes")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const cta = page.locator(".scene.hero .button:not(.secondary)");
  await expect(cta).toBeVisible();
  const box = await cta.boundingBox();
  expect(box).not.toBeNull();
  const rightX = box!.x + box!.width * 0.92;
  const centerY = box!.y + box!.height * 0.5;
  await page.mouse.move(rightX, centerY);

  const magX = await cta.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--mag-x")));
  expect(magX).toBeGreaterThan(0);
  expect(magX).toBeLessThanOrEqual(4);

  await page.mouse.move(box!.x - 60, centerY);
  await expect(cta).toHaveCSS("--mag-x", "0px");
});

test("scroll parallax and scene 4 reveal animate cleanly and respect data-motion=off", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "firefox" && Boolean(process.env.CI), "No GPU on CI Firefox");
  await allowSoftwareWebGl(page);
  await page.goto("/");
  await expect(page.locator("canvas.ropes")).toHaveAttribute("data-drawn", "true", { timeout: 20_000 });

  const scene2 = page.locator("[data-rope-text]").nth(1);
  const scene4 = page.locator("[data-rope-text]").nth(3);

  await page.evaluate(() => {
    const story = document.querySelector<HTMLElement>("[data-rope-story]")!;
    scrollTo({ top: (story.offsetHeight - innerHeight) * 0.24, behavior: "instant" });
  });
  await expect(scene2).toBeVisible({ timeout: 10_000 });
  const scene2State = await page.evaluate(() => {
    const railP = document.querySelector<HTMLElement>("[data-rope-rail]")?.style.getPropertyValue("--rail-p") ?? "";
    const el = document.querySelectorAll<HTMLElement>("[data-rope-text]")[1];
    return { railP, drift: el?.style.getPropertyValue("--scene-drift") ?? "" };
  });
  expect(Number.isFinite(parseFloat(scene2State.drift))).toBe(true);
  // Software WebGL on slow CPUs can trigger rope-runner's automatic still fallback (snapping to 0.3300).
  const autoStill = scene2State.railP === "0.3300";
  if (!autoStill) {
    expect(Math.abs(parseFloat(scene2State.drift))).toBeGreaterThan(0);
  }

  await page.evaluate(() => {
    const story = document.querySelector<HTMLElement>("[data-rope-story]")!;
    scrollTo({ top: (story.offsetHeight - innerHeight) * 0.95, behavior: "instant" });
  });
  await expect(scene4.locator(".entry-links > .button").first()).toBeVisible({ timeout: 10_000 });
  const scene4State = await page.evaluate(() => {
    const railP = document.querySelector<HTMLElement>("[data-rope-rail]")?.style.getPropertyValue("--rail-p") ?? "";
    const el = document.querySelectorAll<HTMLElement>("[data-rope-text]")[3];
    return {
      railP,
      drift: el?.style.getPropertyValue("--scene-drift") ?? "",
      reveal: el?.dataset.entryReveal ?? null,
    };
  });
  const autoStillAtEnd = scene4State.railP === "1.0000" && scene4State.drift === "0";
  if (!autoStill && !autoStillAtEnd) {
    expect(scene4State.reveal).toBe("shown");
  }

  await page.getByRole("button", { name: "Dừng chuyển động" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await expect(scene4).not.toHaveAttribute("data-entry-reveal");
  await expect(scene4).toHaveCSS("--scene-drift", "0");
});
