import type { Metadata } from "next";
import { readPreferences } from "@/features/preferences/request-preferences";
import { TypingPractice } from "@/features/typing/typing-practice";
import { typingText } from "@/features/typing/typing-texts";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return {
    title: `${typingText(locale, "title")} | LearnOps`,
  };
}

export default function TypingPracticePage() {
  return <TypingPractice />;
}
