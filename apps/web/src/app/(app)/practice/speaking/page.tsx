import type { Metadata } from "next";
import { readPreferences } from "@/features/preferences/request-preferences";
import { SpeakingPractice } from "@/features/speaking/speaking-practice";
import { speakingText } from "@/features/speaking/speaking-texts";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return {
    title: `${speakingText(locale, "title")} | LearnOps`,
  };
}

export default function SpeakingPracticePage() {
  return <SpeakingPractice />;
}
