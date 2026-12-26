"use client";

import { useEffect, useRef } from "react";
import { ropeBus, type RopeScene } from "./rope-bus";

/** Một canvas cho mọi trang công khai, nên dây đi liền từ trang này sang trang kia. */
export function RopeCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // Nạp three.js sau khi chữ và form đã hiện; hỏng thì trang vẫn dùng được, chỉ không có hình.
    Promise.all([
      import("./rope-runner"),
      document.fonts.load('600 16px "JetBrains Mono"'),
      document.fonts.load('800 16px "Be Vietnam Pro"'),
    ])
      .then(([{ startRopes }]) => {
        if (!cancelled && canvasRef.current) stop = startRopes(canvasRef.current);
      })
      .catch(() => {
        document.documentElement.dataset.ropes = "off";
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return <canvas ref={canvasRef} className="ropes" aria-hidden="true" />;
}

export function useRopeScene(scene: RopeScene) {
  useEffect(() => ropeBus.enter(scene), [scene]);
}
