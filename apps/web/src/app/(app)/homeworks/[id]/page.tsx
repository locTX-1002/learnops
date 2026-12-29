import { HomeworkPage } from "@/features/homeworks/homework-page";
import { FocusTimer } from "@/features/study/focus-timer";

export default async function HomeworkDetailPage({ params }: PageProps<"/homeworks/[id]">) {
  const { id } = await params;
  return (
    <>
      <FocusTimer />
      <HomeworkPage key={id} id={id} />
    </>
  );
}
