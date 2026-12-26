"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { DashboardWeek } from "./dashboard-data";
import { ROPE_HEIGHT, ropePieces, ropePoint, ropeShape, slotsPerWeek, type RopeShape } from "./rope-path";

const CARS = [0, 1, 2];
const CAR_GAP = 21;
const DURATION_MS = 900;

/** Hình minh họa tiến độ. Mọi con số đều có chữ bên cạnh nên trình đọc màn hình bỏ qua hình này. */
export function RoadmapRope({
  weeks,
  currentWeekId,
  color,
}: {
  weeks: DashboardWeek[];
  currentWeekId: string | null;
  color: number;
}) {
  const { motionOff } = usePreferences();
  const svgRef = useRef<SVGSVGElement>(null);
  const shown = useRef<RopeShape | null>(null);
  const [width, setWidth] = useState(0);
  const slots = slotsPerWeek(weeks.length, width);
  const target = useMemo(() => ropeShape(weeks, currentWeekId, slots), [weeks, currentWeekId, slots]);

  useEffect(() => {
    const svg = svgRef.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Ghi thẳng vào SVG: 60 lần mỗi giây mà đi qua React thì cả danh sách mục vẽ lại theo.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || width === 0) return;
    const count = target.curls.length;
    // Lần đầu hiện ra, cuộn dây ở trang đăng nhập gỡ dần thành tiến độ thật.
    const from =
      shown.current?.curls.length === count ? shown.current : { curls: target.curls.map(() => 1), train: 0 };
    const still = motionOff || matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const time = still ? 1 : Math.min(1, Math.max(0, (now - start) / DURATION_MS));
      const eased = 1 - (1 - time) ** 3;
      const shape: RopeShape = {
        curls: target.curls.map((curl, i) => from.curls[i]! + (curl - from.curls[i]!) * eased),
        train: from.train + (target.train - from.train) * eased,
      };
      shown.current = shape;
      paint(svg, shape, width);
      if (time < 1) frame = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [target, width, motionOff]);

  return (
    <svg ref={svgRef} className="rope" data-color={color} height={ROPE_HEIGHT} aria-hidden="true">
      {target.curls.flatMap((_, slot) =>
        [0, 1].map((half) => (
          <g key={`${slot}-${half}`} data-piece>
            <path className="rope-gap" />
            <path className="rope-edge" />
            <path className="rope-body" />
            <path className="rope-shine" />
          </g>
        )),
      )}
      {weeks.map((week, i) => (
        <g key={week.id} data-stop={i * slots} className="stop" data-state={week.state}>
          <circle r="8" />
          {(width / weeks.length > 26 || i % 5 === 0) && <text y="30">{week.position}</text>}
        </g>
      ))}
      {weeks.length > 0 &&
        CARS.map((car) => (
          <g key={car} data-car={car} className="car">
            <rect x="-9" y="-19" width="18" height="12" rx="5.5" />
            <rect className="car-window" x="-5" y="-16.5" width="10" height="4" rx="2" />
          </g>
        ))}
    </svg>
  );
}

function paint(svg: SVGSVGElement, { curls, train }: RopeShape, width: number) {
  const pieces = ropePieces(curls, width);
  svg.querySelectorAll("[data-piece]").forEach((group, i) => {
    for (const path of group.children) path.setAttribute("d", pieces[i] ?? "");
  });
  svg.querySelectorAll<SVGGElement>("[data-stop]").forEach((stop) => {
    const [x, y] = ropePoint(curls.map(() => 0), width, Number(stop.dataset.stop));
    stop.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  });
  const [head] = ropePoint(curls.map(() => 0), width, train);
  svg.querySelectorAll<SVGGElement>("[data-car]").forEach((car) => {
    const x = Math.max(head, 12 + CAR_GAP * 2) - Number(car.dataset.car) * CAR_GAP;
    const [, y] = ropePoint(curls.map(() => 0), width, 0);
    car.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  });
}
