"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DashboardItem, DashboardWeek } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { StationCard } from "./station-card";
import type { JourneyState, startJourney } from "./journey-runner";
import { TRAIN_COLORS } from "./train-colors";

const TRIED_KEY = "learnops.journey-tried";

/** Trình duyệt chặn bộ nhớ thì lời mời hiện lại lần sau, không hỏng gì. */
function hasTried(): boolean {
  try {
    return localStorage.getItem(TRIED_KEY) !== null;
  } catch {
    return false;
  }
}

function journeyState(weeks: DashboardWeek[], currentWeekId: string | null, items: readonly DashboardItem[] | undefined): JourneyState {
  const current = weeks.findIndex((week) => week.id === currentWeekId);
  return {
    done: weeks.map((week) => week.state === "done"),
    current: current === -1 ? weeks.length : current,
    cargo: items?.map(({ id, title, status }) => ({ id, title, loaded: status === "done" })) ?? null,
  };
}

/** Cả lộ trình là một chuyến tàu, mỗi tuần một ga. `children` là tờ giấy ghi việc của tuần đang học; không có thì cảnh là một dải ngang. */
export function JourneyMap({
  weeks,
  currentWeekId,
  color,
  templateId,
  weekHref,
  items,
  onToggle,
  onUnavailable,
  alwaysNight = false,
  children,
}: {
  weeks: DashboardWeek[];
  currentWeekId: string | null;
  color: number;
  /** Khóa mẫu mà lộ trình này được tạo từ đó. */
  templateId: string | null;
  /** Nơi học của một tuần. */
  weekHref: (week: DashboardWeek) => string;
  /** Bài của tuần đang học, mỗi bài một thùng hàng kéo lên xuống tàu được. */
  items?: readonly DashboardItem[];
  onToggle?: (item: DashboardItem) => Promise<void>;
  onUnavailable: () => void;
  /** Vẽ cảnh đêm dù trang đang ở nền sáng. */
  alwaysNight?: boolean;
  children?: ReactNode;
}) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLSpanElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);
  const [visited, setVisited] = useState<number | null>(null);
  const [tried, setTried] = useState(hasTried);
  const running = useRef<ReturnType<typeof startJourney>>(undefined);
  const latest = useRef<JourneyState>(journeyState(weeks, currentWeekId, items));
  const unavailable = useRef(onUnavailable);
  const toggle = useRef<(id: string) => Promise<void>>(async () => {});
  const finalLabel = t("journey.final");

  const state = journeyState(weeks, currentWeekId, items);
  const signature = JSON.stringify(state);
  useEffect(() => {
    unavailable.current = onUnavailable;
    toggle.current = async (id) => {
      const item = items?.find((entry) => entry.id === id);
      if (item) await onToggle?.(item);
    };
  }, [onUnavailable, items, onToggle]);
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
          card: cardRef.current!,
          hint: () => hintRef.current,
          tag: tagRef.current!,
          colors: TRAIN_COLORS[color % TRAIN_COLORS.length]!,
          kind: color % TRAIN_COLORS.length,
          finalLabel: finalLabel.toUpperCase(),
          templateId,
          state: latest.current,
          onLost: () => unavailable.current(),
          onVisit: (station) => {
            setVisited(station);
          },
          onLoad: async (id) => {
            await toggle.current(id);
            // Lưu hỏng thì dữ liệu không đổi, nên phải tự đưa thùng về chỗ cũ.
            setTimeout(() => running.current?.update(latest.current));
          },
          onTouch: () => {
            setTried(true);
            try {
              localStorage.setItem(TRIED_KEY, "1");
            } catch {
              // Không lưu được thì lời mời hiện lại lần sau.
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) unavailable.current();
      });
    return () => {
      cancelled = true;
      running.current?.stop();
      running.current = undefined;
      setVisited(null);
    };
  }, [weeks.length, color, templateId, finalLabel]);

  useEffect(() => {
    if (visited === null) return;
    running.current?.placeCard();
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape") running.current?.goHome();
    };
    addEventListener("keydown", leave);
    return () => removeEventListener("keydown", leave);
  }, [visited]);

  return (
    <div className={children ? "journey" : "journey journey-band"}>
      <div className="journey-stage">
        {/* Danh sách tuần bên cạnh đã nói đủ và có link, nên trình đọc màn hình bỏ qua hình và nhãn. */}
        {/* Cảnh dựng lại thì cần khung mới: khung cũ đã trả ngữ cảnh đồ họa. */}
        <canvas key={`${weeks.length} ${color} ${templateId} ${finalLabel}`} ref={canvasRef} data-night={alwaysNight || undefined} className="journey-canvas" aria-hidden="true" />
        <div ref={labelsRef} className="journey-labels" aria-hidden="true">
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
        {!tried && <p ref={hintRef} className="journey-hint" aria-hidden="true">{t(items ? "journey.hintCargo" : "journey.hint")}</p>}
        <span ref={tagRef} className="crate-tag" aria-hidden="true" hidden />
        <div ref={cardRef} className="station-card" role="status">
          {visited !== null && (
            <StationCard weeks={weeks} index={visited} onLeave={() => running.current?.goHome()}>
              {weeks[visited] && (
                <Link className="button" href={weekHref(weeks[visited])}>
                  {t("journey.openWeek", { position: weeks[visited].position })}
                </Link>
              )}
            </StationCard>
          )}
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
