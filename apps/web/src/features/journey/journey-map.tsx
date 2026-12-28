"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { DashboardWeek } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { JourneyState, startJourney } from "./journey-runner";
import { TRAIN_COLORS } from "./train-colors";

function journeyState(weeks: DashboardWeek[], currentWeekId: string | null): JourneyState {
  const current = weeks.findIndex((week) => week.id === currentWeekId);
  return {
    done: weeks.map((week) => week.state === "done"),
    current: current === -1 ? weeks.length : current,
  };
}

/** Cả lộ trình là một chuyến tàu, mỗi tuần một ga. `children` là tờ giấy ghi việc của tuần đang học; không có thì cảnh là một dải ngang. */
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
  children?: ReactNode;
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
          sheet: sheetRef.current,
          colors: TRAIN_COLORS[color % TRAIN_COLORS.length]!,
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
    <div className={children ? "journey" : "journey journey-band"}>
      {/* Danh sách tuần trên tờ giấy đã nói đủ, nên trình đọc màn hình bỏ qua cả hình. */}
      <div className="journey-stage" aria-hidden="true">
        {/* Cảnh dựng lại thì cần khung mới: khung cũ đã trả ngữ cảnh đồ họa. */}
        <canvas key={`${weeks.length} ${color} ${finalLabel}`} ref={canvasRef} className="journey-canvas" />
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
      {children && (
        <div ref={sheetRef} className="journey-sheet" data-color={color}>
          {children}
        </div>
      )}
    </div>
  );
}
