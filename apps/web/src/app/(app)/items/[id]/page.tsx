import { ItemPage } from "@/features/items/item-page";
import { FocusTimer } from "@/features/study/focus-timer";

export default async function ItemDetailPage({ params }: PageProps<"/items/[id]">) {
  const { id } = await params;
  return (
    <>
      <FocusTimer />
      <ItemPage key={id} id={id} />
    </>
  );
}
