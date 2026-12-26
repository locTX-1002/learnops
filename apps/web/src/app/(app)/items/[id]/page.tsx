import { ItemPage } from "@/features/items/item-page";

export default async function ItemDetailPage({ params }: PageProps<"/items/[id]">) {
  const { id } = await params;
  return <ItemPage key={id} id={id} />;
}
