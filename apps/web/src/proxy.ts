import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy } from "@/server/content-security-policy";

const CSP_HEADER = "Content-Security-Policy";

export function proxy(request: NextRequest) {
  const policy = buildContentSecurityPolicy({
    nonce: Buffer.from(crypto.randomUUID()).toString("base64"),
    isDev: process.env.NODE_ENV === "development",
    isHttps: (process.env.APP_BASE_URL ?? "").startsWith("https://"),
  });
  // Next.js đọc nonce từ header của request để gắn vào script nó sinh ra.
  const headers = new Headers(request.headers);
  headers.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP_HEADER, policy);
  return response;
}

export const config = {
  matcher: ["/((?!bff/|_next/static|_next/image|favicon.ico).*)"],
};
