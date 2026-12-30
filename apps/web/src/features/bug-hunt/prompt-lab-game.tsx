"use client";

import { useCallback, type ReactNode } from "react";
import type { BugHuntPlayResult } from "./bug-hunt-data";
import { BugHuntGame, BugHuntResults } from "./bug-hunt-game";
import { PROMPT_LAB_CASES, PROMPT_LAB_PLAY_KEY } from "./prompt-lab-data";

export function PromptLabResults({ results }: { results: readonly BugHuntPlayResult[] }) {
  return <BugHuntResults results={results} cases={PROMPT_LAB_CASES} />;
}

export function PromptLabLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: { results: BugHuntPlayResult[]; track: null }) => void;
  children?: ReactNode;
}) {
  const finish = useCallback(({ results }: { results: BugHuntPlayResult[] }) => onFinish({ results, track: null }), [onFinish]);
  return (
    <BugHuntGame
      cases={PROMPT_LAB_CASES}
      playKey={PROMPT_LAB_PLAY_KEY}
      onComplete={finish}
      lessonFooter={children ?? null}
    />
  );
}
