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

/** Đầu máy LO 101 nhìn ngang, mũi quay sang trái: cùng dáng với mẫu 3D trong `journey/train`. */
function Locomotive() {
  const ink = "#2a1c33";
  return (
    <svg className={styles.loco} viewBox="0 0 190 104" aria-hidden="true">
      <path d="M112 20 L126 7 M130 20 L118 7 M102 6 H142" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      <path d="M88 22 V17 H150 V22" fill="#8d8fa6" stroke={ink} strokeWidth="2.5" />
      <clipPath id="loco-shell">
        <path d="M12 80 Q8 66 13 54 Q21 27 50 22 H187 V80 Z" />
      </clipPath>
      <g clipPath="url(#loco-shell)">
        <path d="M0 18 H190 V82 H0 Z" fill="#c3161c" />
        <path d="M0 18 H190 V27 H0 Z" fill="#e2483c" />
        <path d="M0 33 H190 V57 H0 Z" fill="#15131c" />
        <path d="M0 62 H190 V65 H0 Z" fill="#e2a93b" />
        <path d="M0 66 H190 V82 H0 Z" fill="#f4efe3" />
        <path d="M12 54 Q19 35 38 33 H52 L44 54 Z" fill="#5f83bb" />
        <path d="M27 54 L38 33 H43 L32 54 Z M36 54 L46 33 H48 L38 54 Z" fill="#dbe7fa" opacity="0.75" />
        <path d="M8 66 H31 L27 75 H8 Z" fill="#15131c" />
      </g>
      <path d="M12 80 Q8 66 13 54 Q21 27 50 22 H187 V80 Z" fill="none" stroke={ink} strokeWidth="3" strokeLinejoin="round" />
      <circle cx="17" cy="70.5" r="3.4" fill="#fff6d8" />
      <circle cx="25" cy="70.5" r="2.7" fill="#fff6d8" />
      <rect x="66" y="31" width="14" height="48" rx="1.5" fill="#c3161c" stroke={ink} strokeWidth="2" />
      <rect x="69.5" y="36" width="7" height="17" fill="#ffd98a" />
      <g fill="#ffd98a">
        <rect x="92" y="36" width="24" height="18" rx="2.5" />
        <rect x="123" y="36" width="24" height="18" rx="2.5" />
        <rect x="154" y="36" width="24" height="18" rx="2.5" />
      </g>
      <path d="M11 81 H42 V94 H19 Q12 92 11 81 Z" fill="#4a4150" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M42 81 H188 V87 H42 Z" fill={ink} />
      {[58, 82, 142, 166].map((x) => (
        <g key={x} className={styles.wheel}>
          <circle cx={x} cy="91" r="10" fill="#6f7390" stroke={ink} strokeWidth="3" />
          <path d={`M${x - 7} 91 H${x + 7} M${x} 84 V98`} stroke={ink} strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}
