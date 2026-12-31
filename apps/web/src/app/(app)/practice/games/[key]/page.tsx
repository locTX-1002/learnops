import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isPlayable } from "@/features/play/play-keys";
import { PRACTICES } from "@/features/practice/practice-data";
import { PracticeGame } from "@/features/practice/practice-game";
import { practiceName } from "@/features/practice/practice-texts";
import { readPreferences } from "@/features/preferences/request-preferences";

interface Props {
  params: Promise<{ key: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const { locale } = await readPreferences();
  return isPlayable(key) ? { title: `${practiceName(locale, key)} | LearnOps` } : {};
}

export default async function Page({ params }: Props) {
  const { key } = await params;
  if (!isPlayable(key)) notFound();
  // Ba trò có trang riêng đầy đủ hơn thì mở trang đó.
  const own = PRACTICES.find((entry) => entry.id === key)!.href;
  if (own !== `/practice/games/${key}`) redirect(own);
  return <PracticeGame playKey={key} />;
}
