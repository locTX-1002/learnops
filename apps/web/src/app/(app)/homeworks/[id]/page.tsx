import { HomeworkPage } from "@/features/homeworks/homework-page";

export default async function HomeworkDetailPage({ params }: PageProps<"/homeworks/[id]">) {
  const { id } = await params;
  return <HomeworkPage key={id} id={id} />;
}
