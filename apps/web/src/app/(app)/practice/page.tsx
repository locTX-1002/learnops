import type { Metadata } from "next";
import { Suspense } from "react";
import { PracticePage } from "@/features/practice/practice-page";
import { practiceText } from "@/features/practice/practice-texts";
import { readPreferences } from "@/features/preferences/request-preferences";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await readPreferences();
  return { title: `${practiceText(locale, "heading")} | LearnOps` };
}

export default function Page() {
  return (
    <Suspense fallback={<div className="roadmap-loading" aria-busy="true" />}>
      <PracticePage />
    </Suspense>
  );
}
