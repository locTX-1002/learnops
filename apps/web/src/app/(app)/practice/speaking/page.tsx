import type { Metadata } from "next";
import { readPreferences } from "@/features/preferences/request-preferences";
import { SpeakingPractice } from "@/features/speaking/speaking-practice";
import { practiceName } from "@/features/practice/practice-texts";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return {
    title: `${practiceName(locale, "speaking")} | LearnOps`,
  };
}

export default function SpeakingPracticePage() {
  return <SpeakingPractice />;
}
