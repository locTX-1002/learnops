import { forwardToApi } from "@/server/api-gateway";
import { getBffRuntime } from "@/server/bff-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request, { params }: RouteContext<"/bff/api/[...path]">): Promise<Response> {
  const { path } = await params;
  return forwardToApi(request, path, getBffRuntime());
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
