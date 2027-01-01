import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    // Trình duyệt chỉ nghe header này khi trang chạy https, nên bật luôn không ảnh hưởng localhost.
    key: "Strict-Transport-Security",
    value: "max-age=31536000",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    // CSP đầy đủ làm ở 10b; bước nền chặn nhúng iframe ngay từ đầu (chống clickjacking).
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'",
  },
  {
    // Luyện nói cần micro; chỉ trang của chính app được xin quyền.
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "off",
  },
];

const noReferrerHeaders = [
  {
    // Đặt sau rule /:path* để ghi đè cho trang chứa token trên query string (TC-130).
    key: "Referrer-Policy",
    value: "no-referrer",
  },
];

const nextConfig: NextConfig = {
  // Chỉ Dockerfile bật, vì "next start" (test trình duyệt) không chạy được với bản standalone.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  poweredByHeader: false,
  // Trang không chứa dữ liệu người dùng (trình duyệt tự gọi API), nên giữ khung trang đã mở để quay lại là hiện ngay.
  experimental: { staleTimes: { dynamic: 300 } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/signup/set-password",
        headers: noReferrerHeaders,
      },
      {
        source: "/reset-password",
        headers: noReferrerHeaders,
      },
    ];
  },
};

export default nextConfig;
