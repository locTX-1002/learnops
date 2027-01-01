"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead, type StationScene } from "@/features/shell/scene-head";
import { PRACTICES, type PracticeId } from "./practice-data";
import { practiceHint, practiceName, practiceText } from "./practice-texts";

/** Mỗi nhóm một cảnh để vào là biết mình đang ở đâu: luyện kỹ năng, trò chơi ngôn ngữ, trò chơi lập trình. */
function sceneOf(id: PracticeId): StationScene {
  if (id === "speaking" || id === "writing" || id === "typing") return "notebook";
  return PRACTICES.find((entry) => entry.id === id)?.samples.code ? "practice" : "review";
}

/** Đầu trang chung của mọi phần luyện, để tên trong danh sách và tên trên trang luôn là một. */
export function PracticeHeader({ id, children }: { id: PracticeId; children?: ReactNode }) {
  const { locale } = usePreferences();
  return (
    <SceneHead scene={sceneOf(id)} low>
      <title>{`${practiceName(locale, id)}, LearnOps`}</title>
      <Link href="/practice">{practiceText(locale, "back")}</Link>
      <h1>{practiceName(locale, id)}</h1>
      <p>{practiceHint(locale, id)}</p>
      {children}
    </SceneHead>
  );
}
