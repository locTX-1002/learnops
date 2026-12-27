import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Gói server-only ném lỗi ngoài môi trường Next.js server; thay bằng stub rỗng khi chạy unit/integration test.
      "server-only": path.resolve(import.meta.dirname, "tests/support/server-only-stub.ts"),
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    globalSetup: ["./tests/support/postgres-global-setup.ts"],
    // Giữ chạy tuần tự để giảm RAM và tránh tranh chấp DB dùng chung.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      // BFF giữ phiên và token nên có ngưỡng riêng. Giao diện được kiểm bằng Playwright, không đo ở đây.
      include: ["src/server/**/*.ts"],
      reporter: ["text"],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
