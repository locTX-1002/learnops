"use client";

import { useEffect, useRef } from "react";
import { canAffordRopes, whenIdle } from "./rope-budget";
import { ropeBus, type RopeScene } from "./rope-bus";

/** Một canvas cho mọi trang công khai, nên dây đi liền từ trang này sang trang kia. */
export function RopeCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // Nạp three.js khi trang đã rảnh, để không giành CPU và mạng với chữ và form. Hỏng thì trang chỉ thiếu hình.
    whenIdle()
      .then(() => {
        if (cancelled) return null;
        if (!canAffordRopes()) throw new Error("Máy hoặc mạng yếu");
        return Promise.all([
          import("./rope-runner"),
          document.fonts.load('600 16px "JetBrains Mono"'),
          document.fonts.load('800 16px "Be Vietnam Pro"'),
        ]);
      })
      .then((loaded) => {
        if (loaded && !cancelled && canvasRef.current) stop = loaded[0].startRopes(canvasRef.current);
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
