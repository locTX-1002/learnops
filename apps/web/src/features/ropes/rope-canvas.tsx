"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { canAffordRopes, whenIdle } from "./rope-budget";
import { ropeBus, type RopeScene } from "./rope-bus";

/** Trang không dùng cảnh dây: trang chỉ để đọc và trang giới thiệu đã có phim 3D riêng. */
const READING_PATHS = new Set(["/privacy", "/"]);

/** Một canvas cho các trang công khai có cảnh dây, nên dây đi liền từ trang này sang trang kia. */
export function RopeCanvas() {
  return READING_PATHS.has(usePathname()) ? null : <Ropes />;
}

function Ropes() {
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
