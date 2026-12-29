"use client";

import { useCallback, type ReactNode } from "react";
import { WAVES } from "@/features/load-balancer/load-balancer-data";
import { LoadBalancerPage } from "@/features/load-balancer/load-balancer-page";
import { loadBalancerText, waveTitleKey } from "@/features/load-balancer/load-balancer-texts";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ResultList } from "./result-list";
import type { FinishedPlay } from "./tone-track";
import type { PlayResult } from "./tones";

export function LoadLesson({
  onFinish,
  children,
}: {
  startsAtOnce: boolean;
  onFinish: (play: FinishedPlay) => void;
  children?: ReactNode;
}) {
  const complete = useCallback((results: PlayResult[]) => onFinish({ results, track: null }), [onFinish]);
  return <LoadBalancerPage onComplete={complete} lessonFooter={children ?? null} />;
}

export function LoadResults({ results }: { results: PlayResult[] }) {
  const { locale } = usePreferences();
  const rows = WAVES.flatMap(({ id }) => {
    const found = results.find(({ key }) => key === id);
    return found ? [{ key: id, label: loadBalancerText(locale, waveTitleKey(id)), misses: found.misses }] : [];
  });
  return <ResultList rows={rows} />;
}
