import { RoadmapEditor } from "@/features/roadmaps/roadmap-editor";

export default async function RoadmapPage({ params }: PageProps<"/roadmaps/[id]">) {
  const { id } = await params;
  return <RoadmapEditor key={id} id={id} />;
}
