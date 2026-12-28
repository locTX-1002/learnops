"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { DashboardWeek } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { JourneyState, startJourney } from "./journey-runner";

/** Màu tàu theo màu của lộ trình (cùng thứ tự với --rope-*). */
const TRAINS = [
  { body: "#a81f12", roof: "#7d1a10", skirt: "#f1ece0", line: "#e2a93b" },
  { body: "#0b5a58", roof: "#083f40", skirt: "#eef0ea", line: "#ee7d2b" },
  { body: "#0d4391", roof: "#0a2d61", skirt: "#eceef2", line: "#6fd0e4" },
  { body: "#dc9a14", roof: "#a8740f", skirt: "#f6f0e1", line: "#a8241a" },
];

function journeyState(weeks: DashboardWeek[], currentWeekId: string | null): JourneyState {
  const current = weeks.findIndex((week) => week.id === currentWeekId);
  return {
    done: weeks.map((week) => week.state === "done"),
    current: current === -1 ? weeks.length : current,
  };
}

/** Cả lộ trình là một chuyến tàu, mỗi tuần một ga. `children` là tờ giấy ghi việc của tuần đang học. */
export function JourneyMap({
  weeks,
  currentWeekId,
  color,
  onUnavailable,
  children,
}: {
  weeks: DashboardWeek[];
  currentWeekId: string | null;
  color: number;
  onUnavailable: () => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const running = useRef<ReturnType<typeof startJourney>>(undefined);
  const latest = useRef<JourneyState>(journeyState(weeks, currentWeekId));
  const unavailable = useRef(onUnavailable);
  const finalLabel = t("journey.final");

  const state = journeyState(weeks, currentWeekId);
  const signature = JSON.stringify(state);
  useEffect(() => {
    unavailable.current = onUnavailable;
  }, [onUnavailable]);
  useEffect(() => {
    latest.current = JSON.parse(signature) as JourneyState;
    running.current?.update(latest.current);
  }, [signature]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([import("./journey-runner"), document.fonts.load('700 60px "Barlow Condensed"')])
      .then(([runner]) => {
        if (cancelled) return;
        running.current = runner.startJourney({
          canvas: canvasRef.current!,
          labels: Array.from(labelsRef.current!.children) as HTMLElement[],
          sheet: sheetRef.current!,
          colors: TRAINS[color % TRAINS.length]!,
          finalLabel: finalLabel.toUpperCase(),
          state: latest.current,
          onLost: () => unavailable.current(),
        });
      })
      .catch(() => {
        if (!cancelled) unavailable.current();
      });
    return () => {
      cancelled = true;
      running.current?.stop();
      running.current = undefined;
    };
  }, [weeks.length, color, finalLabel]);

  return (
    <div className="journey">
      {/* Danh sách tuần trên tờ giấy đã nói đủ, nên trình đọc màn hình bỏ qua cả hình. */}
      <div className="journey-stage" aria-hidden="true">
        <canvas ref={canvasRef} className="journey-canvas" />
        <div ref={labelsRef} className="journey-labels">
          {weeks.map((week) => (
            <span key={week.id} data-state={week.id === currentWeekId ? "current" : week.state}>
              <strong>{t("dashboard.week", { position: week.position })}</strong>
              {week.name && <span>{week.name}</span>}
            </span>
          ))}
          <span>
            <strong>{finalLabel}</strong>
          </span>
        </div>
      </div>
      <div ref={sheetRef} className="journey-sheet" data-color={color}>
        {children}
      </div>
    </div>
  );
}
