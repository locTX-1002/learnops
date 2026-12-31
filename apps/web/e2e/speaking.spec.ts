import { expect, expectNoAxeViolations, expectNoSidewaysScroll, fakeSession, test } from "./support";

for (const colorScheme of ["light", "dark"] as const) {
  test(`luyện nói (${colorScheme}): đổi ngôn ngữ, ẩn hiện phiên âm, privacy badge, axe sạch`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await fakeSession(page);
    await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

    await page.goto("/practice/speaking");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Luyện nói");
    await expect(page.getByText("Ghi âm chỉ lưu tạm trong trình duyệt, không tải lên máy chủ.")).toBeVisible();
    await expect(page.getByText("Câu 1/6")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);

    // Chuyển sang English (UK) phải cập nhật thuộc tính lang và IPA
    const sentence = page.locator("main section p[lang]").first();
    await expect(sentence).toHaveAttribute("lang", "en-US");
    await page.getByRole("button", { name: "English (UK)" }).click();
    await expect(sentence).toHaveAttribute("lang", "en-GB");
    await expect(page.getByText(/ˈsləʊli/)).toBeVisible();

    // Chuyển sang 中文
    await page.getByRole("button", { name: "中文 (普通话)" }).click();
    await expect(sentence).toHaveAttribute("lang", "zh-CN");
    await expect(sentence).toHaveText("你好，请问怎么走去地铁站？");
    await expect(page.getByText(/Nǐ hǎo/)).toBeVisible();

    // Chuyển sang 日本語 & điều hướng câu
    await page.getByRole("button", { name: "日本語" }).click();
    await expect(sentence).toHaveAttribute("lang", "ja-JP");
    await expect(sentence).toHaveText("すみません、もう少しゆっくり話してください。");
    await page.getByRole("button", { name: "Câu sau" }).click();
    await expect(page.getByText("Câu 2/6")).toBeVisible();
    await expect(sentence).toHaveText("駅はどこにありますか。");

    // Ẩn / hiện phiên âm
    await page.getByRole("button", { name: "Ẩn phiên âm" }).click();
    await expect(page.getByRole("button", { name: "Hiện phiên âm" })).toBeVisible();
    await expect(page.getByText("えきはどこにありますか。")).toBeHidden();
    await page.getByRole("button", { name: "Hiện phiên âm" }).click();
    await expect(page.getByText(/えきはどこにありますか/)).toBeVisible();

    // Bật lặp lại câu
    const repeatBtn = page.getByRole("button", { name: "Lặp lại câu" });
    await repeatBtn.click();
    await expect(page.getByRole("button", { name: "Đang lặp lại câu" })).toHaveAttribute("aria-pressed", "true");

    await expectNoSidewaysScroll(page);
    await expectNoAxeViolations(page);
  });
}

test("luyện nói: báo rõ khi trình duyệt thiếu SpeechRecognition, thiếu giọng và MediaRecorder", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", { value: undefined, configurable: true });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined, configurable: true });
    Object.defineProperty(window, "MediaRecorder", { value: undefined, configurable: true });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        speak: () => {},
        cancel: () => {},
      },
    });
  });
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/speaking");
  await expect(page.getByText(/Trình duyệt hiện tại.*không hỗ trợ nhận diện giọng nói trực tiếp/)).toBeVisible();
  await expect(page.getByText(/chưa hỗ trợ ghi âm trực tiếp/)).toBeVisible();
  await expect(page.getByText(/chưa có giọng đọc chuẩn/)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAxeViolations(page);
});

test("luyện nói: báo rõ khi bị từ chối quyền microphone", async ({ page }) => {
  await page.addInitScript(() => {
    if (typeof window.MediaRecorder === "undefined") {
      Object.defineProperty(window, "MediaRecorder", {
        configurable: true,
        value: class FakeMediaRecorder {
          static isTypeSupported = () => true;
          state = "inactive";
          start() {}
          stop() {}
        },
      });
    }
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")),
      },
    });
  });
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/speaking");
  // Trang vừa mở còn chèn khung báo thiếu giọng đọc, đẩy nút đi chỗ khác: bấm lại tới khi trúng.
  await expect(async () => {
    await page.getByRole("button", { name: "Bắt đầu ghi âm" }).click();
    await expect(page.getByText(/Chưa được cấp quyền microphone/)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
});

test("tìm nhanh Ctrl+K có lối tắt tới Luyện nói", async ({ page }) => {
  await fakeSession(page);
  await page.route("**/bff/api/**", (route) => route.fulfill({ json: { items: [], nextCursor: null } }));

  await page.goto("/practice/speaking");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Luyện nói");
  const box = page.getByRole("combobox");
  await expect(async () => {
    if (!(await box.isVisible())) await page.keyboard.press("Control+k");
    await expect(box).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await box.fill("shadowing");
  await expect(page.getByRole("option", { name: /Luyện nói/ })).toBeVisible();
});
