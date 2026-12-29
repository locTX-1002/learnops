import { forwardDataExport } from "@/server/export-route";
import { getBffRuntime } from "@/server/bff-runtime";

export async function GET(request: Request): Promise<Response> {
  return forwardDataExport(request, getBffRuntime());
}
