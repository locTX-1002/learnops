"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RouteWeek } from "./route-layout";
import { TRAIN_COLORS } from "./train-colors";
import type { startYard } from "./yard-runner";

export interface YardCourse {
  id: string;
  title: string;
  note: string;
  color: number;
  weeks: RouteWeek[];
}

/** Các tàu đang đỗ. Nút tên tàu luôn có, kể cả khi không vẽ được 3D, nên bàn phím dùng được như chuột. */
export function YardStage({
  courses,
  selectedId,
  week,
  isFocused,
  departing,
  drawn,
  onSelect,
  onWeek,
  onLeave,
  onUnavailable,
  children,
}: {
  courses: YardCourse[];
  selectedId: string;
  /** Tuần đang mở, -1 là chưa mở tuần nào. */
  week: number;
  /** Đang xem đèn chiếu lộ trình của tàu đang chọn. */
  isFocused: boolean;
  departing: boolean;
  drawn: boolean;
  onSelect: (id: string) => void;
  onWeek: (week: number) => void;
  /** Quay ra xem cả ga. */
  onLeave: () => void;
  onUnavailable: () => void;
  /** Tờ vé của tàu đang chọn. */
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const ticketRef = useRef<HTMLDivElement>(null);
  const running = useRef<ReturnType<typeof startYard>>(undefined);
  const wasDeparting = useRef(false);
  const selected = Math.max(0, courses.findIndex((course) => course.id === selectedId));
  const state = { selected, isFocused, week, weeks: courses[selected]?.weeks ?? [] };
  const latest = useRef({ state, courses, onSelect, onWeek, onUnavailable });
  const colors = courses.map((course) => course.color).join();

  useEffect(() => {
    latest.current = { state, courses, onSelect, onWeek, onUnavailable };
    running.current?.show(state);
  });

  useEffect(() => {
    if (departing) running.current?.depart();
    else if (wasDeparting.current) running.current?.resetDepart();
    wasDeparting.current = departing;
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
          kinds: colors.split(",").map((color) => Number(color) % TRAIN_COLORS.length),
          state: latest.current.state,
          onSelect: (index) => latest.current.onSelect(latest.current.courses[index]!.id),
          onWeek: (index) => latest.current.onWeek(index),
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

  const isClose = drawn && isFocused;
  const step = (by: number) => onSelect(courses[(selected + by + courses.length) % courses.length]!.id);
  function leave() {
    onLeave();
    // Hàng nút này sắp biến mất, nên trả con trỏ về tên tàu.
    (labelsRef.current?.children[selected] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }
  function leaveOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && isClose) leave();
  }

  return (
    <div
      className={drawn ? "journey yard" : "journey yard yard-plain"}
      data-departing={departing}
      data-focused={isClose}
      onKeyDown={leaveOnEscape}
    >
      <div className="journey-stage">
        {drawn ? (
          <canvas key={colors} ref={canvasRef} className="journey-canvas" data-night aria-hidden="true" />
        ) : (
          <div className="yard-static-backdrop" aria-hidden="true" />
        )}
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
        {isClose && (
          <div className="yard-steps">
            <button type="button" onClick={leave}>
              {t("templates.wholeYard")}
            </button>
            <button type="button" onClick={() => step(-1)}>
              {t("templates.previousTrain")}
            </button>
            <button type="button" onClick={() => step(1)}>
              {t("templates.nextTrain")}
            </button>
          </div>
        )}
      </div>
      <div ref={ticketRef} className="journey-sheet" data-color={courses[selected]?.color}>
        {children}
      </div>
    </div>
  );
}
