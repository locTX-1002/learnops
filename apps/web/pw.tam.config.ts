import { defineConfig, devices } from "@playwright/test";

const PORT = 3227;
const browsers = {
  chromium: { ...devices['Desktop Chrome'], channel: 'chrome' },
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
};
// Hai cỡ màn hình của NFR-09.
const viewports = { "360": { width: 360, height: 800 }, "1280": { width: 1280, height: 800 } };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  // Mỗi WebKit chiếm khoảng 3 GB RAM, nhiều luồng hơn là trình duyệt sập giữa chừng.
  workers: 2,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, locale: "vi-VN", trace: "retain-on-failure" },
  projects: Object.entries(browsers).flatMap(([browser, device]) =>
    Object.entries(viewports).map(([width, viewport]) => ({
      name: `${browser}-${width}`,
      use: { ...device, viewport },
    })),
  ),
  // Route BFF được giả trong từng test, nên web chạy không cần API hay DB.
  webServer: {
    command: `node node_modules/next/dist/bin/next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA" },
  },
});
