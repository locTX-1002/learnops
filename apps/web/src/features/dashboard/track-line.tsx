"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { trainStop, type DashboardWeek } from "./dashboard-data";

/**
 * Đường ray nhẹ cho máy không vẽ được bản đồ 3D: mỗi tuần một ga, tàu đỗ ở tuần đang học.
 * Vuốt ngang để xem các ga, chạm một ga để mở tuần đó. Danh sách tuần bên dưới đã đủ chữ và link,
 * nên trình đọc màn hình và phím Tab bỏ qua hình này.
 */
export function TrackLine({
  weeks,
  currentWeekId,
  color,
  weekHref,
}: {
  weeks: DashboardWeek[];
  currentWeekId: string | null;
  color: number;
  weekHref?: (week: DashboardWeek) => string;
}) {
  const { t } = usePreferences();
  const scrollRef = useRef<HTMLDivElement>(null);
  const at = trainStop(weeks, currentWeekId);

  useEffect(() => {
    const box = scrollRef.current!;
    // Chỉ cuộn ngang trong khung, trang không nhảy theo.
    box.scrollLeft = ((at + 0.5) / weeks.length) * box.scrollWidth - box.clientWidth / 2;
  }, [at, weeks.length]);

  return (
    <div ref={scrollRef} className="track-line" data-color={color} aria-hidden="true">
      <div className="track-bed" style={{ "--stops": weeks.length, "--at": at } as CSSProperties}>
        <svg className="track-train" viewBox="0 0 92 34" width="92" height="34">
          <g className="track-car">
            <rect x="1" y="10" width="25" height="17" rx="3" />
            <rect x="30" y="10" width="25" height="17" rx="3" />
            <path d="M59 27V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v5h9q7 0 7 8v4a3 3 0 0 1-3 3z" />
            <path d="M78 12V5h6v7z" />
          </g>
          <path className="track-window" d="M5 14h6v6H5zM15 14h6v6h-6zM34 14h6v6h-6zM44 14h6v6h-6zM63 8h7v7h-7z" />
          <path className="track-coupling" d="M26 24h4M55 24h4" />
          {[7, 20, 36, 49, 65, 81].map((x) => (
            <circle key={x} cx={x} cy="29" r="4" />
          ))}
        </svg>
        {weeks.map((week) => {
          const label = (
            <>
              <strong>{t("dashboard.week", { position: week.position })}</strong>
              {week.name && <span>{week.name}</span>}
            </>
          );
          const shared = { className: "track-stop", "data-state": week.id === currentWeekId ? "current" : week.state };
          return weekHref ? (
            <Link key={week.id} {...shared} href={weekHref(week)} tabIndex={-1} draggable={false}>
              {label}
            </Link>
          ) : (
            <span key={week.id} {...shared}>
              {label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
