"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import styles from "./train-builder.module.css";

export interface TrainCar {
  id: string;
  label: string;
  note?: string;
  lang?: string;
}

/** Kéo quá mức này (px) thì là kéo toa, không phải bấm. */
const DRAG_FROM = 6;

/**
 * Cảnh ghép tàu: chạm vào toa để nối thêm vào đuôi, hoặc kéo toa tới đúng chỗ muốn nối.
 * Thứ tự đọc từ trái sang phải, đầu máy đứng trước.
 */
export function TrainBuilder({
  cars,
  order,
  onOrder,
  running,
  marks,
  labels,
}: {
  cars: readonly TrainCar[];
  order: readonly string[];
  onOrder: (order: string[]) => void;
  /** Đúng thứ tự rồi: tàu chạy, không tháo được nữa. */
  running: boolean;
  marks?: Readonly<Record<string, "ok" | "bad">>;
  labels: { train: string; empty: string; yard: string };
}) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const trainRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const draggedRef = useRef(false);

  // Nối thêm toa thì kéo khung nhìn theo đuôi tàu, màn hẹp không phải tự vuốt.
  useEffect(() => {
    const train = trainRef.current;
    if (train) train.scrollLeft = running ? 0 : train.scrollWidth;
  }, [order.length, running]);

  function drop(id: string, x: number, y: number) {
    const scene = sceneRef.current!.getBoundingClientRect();
    const rest = order.filter((other) => other !== id);
    if (y < scene.top || y > scene.bottom) return onOrder(rest);
    const spots = [...trainRef.current!.querySelectorAll<HTMLElement>("[data-car]")].filter((car) => car.dataset.car !== id);
    const before = spots.filter((car) => {
      const { left, width } = car.getBoundingClientRect();
      return left + width / 2 < x;
    }).length;
    onOrder([...rest.slice(0, before), id, ...rest.slice(before)]);
  }

  const dragging = (id: string) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      draggedRef.current = false;
      if (running || event.button !== 0) return;
      // Ngón tay đặt lên toa đã nối là để vuốt đoàn tàu sang ngang.
      if (event.pointerType === "touch" && order.includes(id)) return;
      dragRef.current = { id, x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const drag = dragRef.current;
      if (!drag) return;
      const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_FROM) return;
      drag.moved = true;
      event.currentTarget.dataset.dragging = "true";
      event.currentTarget.style.transform = `translate(${dx}px, ${dy}px) rotate(-2deg)`;
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const drag = dragRef.current;
      release(event.currentTarget);
      if (!drag?.moved) return;
      draggedRef.current = true;
      drop(id, event.clientX, event.clientY);
    },
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => release(event.currentTarget),
  });

  function release(car: HTMLElement) {
    dragRef.current = null;
    delete car.dataset.dragging;
    car.style.transform = "";
  }

  const press = (act: () => void) => () => {
    // Thả toa xong trình duyệt vẫn bắn thêm một lần bấm.
    if (draggedRef.current) draggedRef.current = false;
    else if (!running) act();
  };

  const paint = (id: string) => cars.findIndex((car) => car.id === id) % 6;

  return (
    <div className={styles.builder} data-running={running}>
      <div ref={sceneRef} className={styles.scene}>
        <div className={styles.sky} />
        <div className={styles.field} />
        <div className={styles.rails} />
        <div ref={trainRef} className={styles.train} role="group" aria-label={labels.train}>
          <Locomotive />
          {order.map((id) => {
            const car = cars.find((other) => other.id === id)!;
            return (
              <button
                key={id}
                type="button"
                className={styles.car}
                data-car={id}
                data-paint={paint(id)}
                data-mark={marks?.[id]}
                aria-disabled={running}
                onClick={press(() => onOrder(order.filter((other) => other !== id)))}
                {...dragging(id)}
              >
                <span lang={car.lang}>{car.label}</span>
                {car.note && <small>{car.note}</small>}
              </button>
            );
          })}
          {order.length === 0 && <p className={styles.empty}>{labels.empty}</p>}
        </div>
      </div>
      <div className={styles.yard} role="group" aria-label={labels.yard}>
        {cars.map((car) => (
          <button
            key={car.id}
            type="button"
            className={styles.car}
            data-paint={paint(car.id)}
            data-gone={order.includes(car.id)}
            aria-disabled={running || order.includes(car.id)}
            onClick={press(() => !order.includes(car.id) && onOrder([...order, car.id]))}
            {...(order.includes(car.id) ? {} : dragging(car.id))}
          >
            <span lang={car.lang}>{car.label}</span>
            {car.note && <small>{car.note}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Đầu máy LO 101 nhìn ngang, mũi quay sang trái. */
function Locomotive() {
  return (
    <svg className={styles.loco} viewBox="0 0 190 104" aria-hidden="true">
      <path d="M96 20 L112 6 L134 6 L120 20 M104 6 H142" fill="none" stroke="#2a1c33" strokeWidth="3" />
      <path d="M14 84 V58 Q18 30 44 22 H186 V84 Z" fill="#c3161c" stroke="#2a1c33" strokeWidth="3" strokeLinejoin="round" />
      <path d="M44 22 H186 V31 H34 Q38 25 44 22 Z" fill="#8d8fa6" />
      <path d="M14 66 H186 V76 H14 Z" fill="#f4f1ea" />
      <path d="M14 62 H186 V66 H14 Z" fill="#eeb020" />
      <path d="M24 54 Q28 38 42 36 H58 V56 H23 Z" fill="#22304c" stroke="#2a1c33" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M30 52 L40 39 H47 L36 54 Z" fill="#7f9cc9" opacity="0.7" />
      <rect x="68" y="36" width="15" height="40" rx="2" fill="#a91217" stroke="#2a1c33" strokeWidth="2" />
      <rect x="71" y="40" width="9" height="14" fill="#ffd98a" />
      <g fill="#ffd98a" stroke="#2a1c33" strokeWidth="2">
        <rect x="94" y="38" width="22" height="17" rx="3" />
        <rect x="123" y="38" width="22" height="17" rx="3" />
        <rect x="152" y="38" width="22" height="17" rx="3" />
      </g>
      <circle cx="21" cy="71" r="4.5" fill="#fff6d8" stroke="#2a1c33" strokeWidth="2" />
      <path d="M8 84 H188 V89 H8 Z" fill="#2a1c33" />
      {[42, 68, 138, 164].map((x) => (
        <g key={x} className={styles.wheel}>
          <circle cx={x} cy="91" r="10" fill="#6f7390" stroke="#2a1c33" strokeWidth="3" />
          <path d={`M${x - 7} 91 H${x + 7} M${x} 84 V98`} stroke="#2a1c33" strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}
