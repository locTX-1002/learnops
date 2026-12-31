"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Ride } from "./slow-query-rules";

export const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";

/** Lượt chậm chạy lâu hơn hẳn để thấy được sự chênh lệch, nhưng không theo tỉ lệ thật. */
export function rideTime(ride: Ride) {
  switch (ride.kind) {
    case "scan":
      return 4200;
    case "trips":
      return { "one-by-one": 4200, everything: 3200, joined: 1300 }[ride.load];
    case "copies":
      return ride.compares ? 3600 : ride.copies ? 2600 : 1500;
    case "slice":
      return ride.to > ride.from ? 1300 : 900;
    case "jump":
      return 1300;
    case "stuck":
      return 350;
  }
}

/** Đồng hồ của một lượt chạy: share đi từ 0 tới 1. Khi tắt chuyển động thì tới đích ngay. */
export function useRide(first: Ride) {
  const [state, setState] = useState<{ stage: "ready" | "running" | "done"; share: number }>({ stage: "running", share: 0 });
  const frame = useRef(0);

  const stop = useCallback(() => cancelAnimationFrame(frame.current), []);
  const finish = useCallback(() => {
    stop();
    setState({ stage: "done", share: 1 });
  }, [stop]);
  const start = useCallback(
    (ride: Ride) => {
      stop();
      const total = isStill() ? 0 : rideTime(ride);
      let from: number | null = null;
      const tick = (now: number) => {
        from ??= now;
        const share = total === 0 ? 1 : Math.min(1, (now - from) / total);
        if (share >= 1) return finish();
        setState({ stage: "running", share });
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    },
    [finish, stop],
  );
  /** Đổi cách sửa thì tàu về vạch xuất phát chờ chạy lại. */
  const park = useCallback(() => {
    stop();
    setState({ stage: "ready", share: 0 });
  }, [stop]);

  const firstRide = useRef(first);
  useEffect(() => {
    start(firstRide.current);
    return stop;
  }, [start, stop]);

  return { ...state, start, finish, park };
}
