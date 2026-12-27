import { handleSignupVerifyCode } from "@/server/signup-routes";
import { getBffRuntime } from "@/server/bff-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleSignupVerifyCode(request, getBffRuntime());
}
