import type { Metadata } from "next";
import { GamesArcade } from "@/features/play/games-arcade";
import { readPreferences } from "@/features/preferences/request-preferences";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return {
    title: `${locale === "vi" ? "Sảnh trò chơi đường tàu" : "Rail Arcade"} | LearnOps`,
  };
}

export default function GamesArcadePage() {
  return <GamesArcade />;
}
