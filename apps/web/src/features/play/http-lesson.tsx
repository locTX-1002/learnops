"use client";

import { useCallback, type ReactNode } from "react";
import { SCENARIOS } from "@/features/http-microscope/http-microscope-data";
import { HttpMicroscopePage } from "@/features/http-microscope/http-microscope-page";
import { hmText } from "@/features/http-microscope/http-microscope-texts";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function HttpLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const complete = useCallback((results: PlayResult[]) => onFinish({ results, track: null }), [onFinish]);
  return <HttpMicroscopePage onComplete={complete} lessonFooter={children ?? null} />;
}

export function HttpResults({ results }: { results: PlayResult[] }) {
  const { locale } = usePreferences();
  const rows = SCENARIOS.flatMap(({ id, labelText }) => {
    const found = results.find(({ key }) => key === id);
    return found ? [{ key: id, label: hmText(locale, labelText), misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
