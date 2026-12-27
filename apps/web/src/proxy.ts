import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy } from "@/server/content-security-policy";

const CSP_HEADER = "Content-Security-Policy";
/** Layout của Next.js không biết mình đang ở đường dẫn nào, nên proxy ghi lại để đăng nhập xong quay về đúng trang. */
const RETURN_TO_HEADER = "x-return-to";

export function proxy(request: NextRequest) {
  const policy = buildContentSecurityPolicy({
    nonce: Buffer.from(crypto.randomUUID()).toString("base64"),
    isDev: process.env.NODE_ENV === "development",
    isHttps: (process.env.APP_BASE_URL ?? "").startsWith("https://"),
  });
  // Next.js đọc nonce từ header của request để gắn vào script nó sinh ra.
  const headers = new Headers(request.headers);
  headers.set(CSP_HEADER, policy);
  headers.set(RETURN_TO_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP_HEADER, policy);
  // Bước deploy đọc mã commit này để biết bản mới đã lên thật (Render tự đặt RENDER_GIT_COMMIT).
  response.headers.set("X-LearnOps-Version", process.env.RENDER_GIT_COMMIT ?? "local");
  return response;
}

export const config = {
  matcher: ["/((?!bff/|_next/static|_next/image|favicon.ico).*)"],
};
