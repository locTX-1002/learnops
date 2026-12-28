"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { TRAIN_COLORS } from "./train-colors";
import type { startYard } from "./yard-runner";

export interface YardCourse {
  id: string;
  title: string;
  note: string;
  color: number;
}

/** Các tàu đang đỗ. Nút tên tàu luôn có, kể cả khi không vẽ được 3D, nên bàn phím dùng được như chuột. */
export function YardStage({
  courses,
  selectedId,
  departing,
  drawn,
  onSelect,
  onUnavailable,
  children,
}: {
  courses: YardCourse[];
  selectedId: string;
  departing: boolean;
  drawn: boolean;
  onSelect: (id: string) => void;
  onUnavailable: () => void;
  /** Tờ vé của tàu đang chọn. */
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const ticketRef = useRef<HTMLDivElement>(null);
  const running = useRef<ReturnType<typeof startYard>>(undefined);
  const selected = Math.max(0, courses.findIndex((course) => course.id === selectedId));
  const latest = useRef({ selected, courses, onSelect, onUnavailable });
  const colors = courses.map((course) => course.color).join();

  useEffect(() => {
    latest.current = { selected, courses, onSelect, onUnavailable };
    running.current?.select(selected);
  }, [selected, courses, onSelect, onUnavailable]);

  useEffect(() => {
    if (departing) running.current?.depart();
  }, [departing]);

  useEffect(() => {
    if (!drawn) return;
    let left = false;
    import("./yard-runner")
      .then((runner) => {
        if (left) return;
        running.current = runner.startYard({
          canvas: canvasRef.current!,
          labels: Array.from(labelsRef.current!.children) as HTMLElement[],
          ticket: ticketRef.current!,
          colors: colors.split(",").map((color) => TRAIN_COLORS[Number(color) % TRAIN_COLORS.length]!),
          selected: latest.current.selected,
          onSelect: (index) => latest.current.onSelect(latest.current.courses[index]!.id),
          onLost: () => latest.current.onUnavailable(),
        });
      })
      .catch(() => {
        if (!left) latest.current.onUnavailable();
      });
    return () => {
      left = true;
      running.current?.stop();
      running.current = undefined;
    };
  }, [drawn, colors]);

  return (
    <div className={drawn ? "journey yard" : "yard yard-plain"} data-departing={departing}>
      <div className="journey-stage">
        {drawn && <canvas key={colors} ref={canvasRef} className="journey-canvas" aria-hidden="true" />}
        <div ref={labelsRef} className="yard-labels" role="group" aria-label={t("templates.trains")}>
          {courses.map((course, index) => (
            <button
              key={course.id}
              type="button"
              data-color={course.color}
              aria-pressed={course.id === selectedId}
              onClick={() => onSelect(course.id)}
              onPointerEnter={() => running.current?.hover(index)}
              onPointerLeave={() => running.current?.hover(-1)}
              onFocus={() => running.current?.hover(index)}
              onBlur={() => running.current?.hover(-1)}
            >
              <strong>{course.title}</strong>
              <span>{course.note}</span>
            </button>
          ))}
        </div>
      </div>
      <div ref={ticketRef} className="journey-sheet" data-color={courses[selected]?.color}>
        {children}
      </div>
      <div className="yard-smoke" aria-hidden="true" />
    </div>
  );
}
