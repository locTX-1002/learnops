import type { Metadata } from "next";
import { readPreferences } from "@/features/preferences/request-preferences";
import { TypingPractice } from "@/features/typing/typing-practice";
import { practiceName } from "@/features/practice/practice-texts";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return {
    title: `${practiceName(locale, "typing")} | LearnOps`,
  };
}

export default function TypingPracticePage() {
  return <TypingPractice />;
}
