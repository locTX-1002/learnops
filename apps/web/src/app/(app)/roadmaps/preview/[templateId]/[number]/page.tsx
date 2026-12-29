import { LessonPreview } from "@/features/roadmaps/lesson-preview";

export default async function PreviewPage({ params }: PageProps<"/roadmaps/preview/[templateId]/[number]">) {
  const { templateId, number } = await params;
  return <LessonPreview key={`${templateId}-${number}`} templateId={templateId} number={number} />;
}
