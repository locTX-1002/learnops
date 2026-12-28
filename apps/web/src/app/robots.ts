import type { MetadataRoute } from "next";

/** Chỉ trang công khai được đưa lên máy tìm kiếm. Link đặt lại mật khẩu mang token nên không cho đọc. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/$", "/login", "/signup$"], disallow: "/" } };
}
