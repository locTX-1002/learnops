import { handlePasswordReset } from "@/server/password-reset-routes";
import { getBffRuntime } from "@/server/bff-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handlePasswordReset(request, getBffRuntime());
}
