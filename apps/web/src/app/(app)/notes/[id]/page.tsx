import { NotePage } from "@/features/notes/note-page";

export default async function NoteDetailPage({ params }: PageProps<"/notes/[id]">) {
  const { id } = await params;
  return <NotePage key={id} id={id} />;
}
