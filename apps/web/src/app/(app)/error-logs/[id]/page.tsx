import { ErrorLogPage } from "@/features/error-logs/error-log-page";

/** id là "new" khi viết bản mới. */
export default async function ErrorLogDetailPage({ params }: PageProps<"/error-logs/[id]">) {
  const { id } = await params;
  return <ErrorLogPage key={id} />;
}
