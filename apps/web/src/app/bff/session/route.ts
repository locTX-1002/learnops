import { getBffRuntime } from "@/server/bff-runtime";
import { handleSessionOwner } from "@/server/session-owner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleSessionOwner(request, getBffRuntime());
}
