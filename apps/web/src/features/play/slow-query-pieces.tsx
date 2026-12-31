"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";
import { isStill } from "./slow-query-ride";
import type { PieceId, PlaceId } from "./slow-query-rules";
import styles from "./slow-query.module.css";

/** Bàn đặt mảnh của truy vấn đang chơi. */
export interface Bench {
  placed: { piece: PieceId; place: PlaceId } | null;
  held: PieceId | null;
  isLocked: boolean;
  /** Chạm hoặc Enter vào một mảnh. */
  pick: (piece: PieceId) => void;
  /** Chạm hoặc Enter vào một ô trống. */
  choose: (place: PlaceId) => void;
  /** Thả mảnh vào ô; null là trả về chỗ cũ. */
  drop: (piece: PieceId, place: PlaceId | null) => void;
}

const HOME = "home";
/** Ngón tay che mất ô nhỏ, nên thả hơi lệch vẫn tính. */
const REACH = 26;

function placeUnder(root: Element, x: number, y: number) {
  let best: { element: HTMLElement; gap: number } | null = null;
  for (const element of root.querySelectorAll<HTMLElement>("[data-place]")) {
    const box = element.getBoundingClientRect();
    const gap = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
    if (gap <= REACH && gap < (best?.gap ?? Infinity)) best = { element, gap };
  }
  return best?.element ?? null;
}

/** Mảnh màu vàng: kéo bằng chuột hoặc ngón tay, chạm hay Enter để cầm rồi chọn ô. */
export function Piece({ id, bench, children }: { id: PieceId; bench: Bench; children: ReactNode }) {
  const grab = useRef<{ x: number; y: number; isMoving: boolean; over: HTMLElement | null } | null>(null);
  const justDragged = useRef(false);

  const mark = (next: HTMLElement | null) => {
    if (grab.current!.over === next) return;
    grab.current!.over?.removeAttribute("data-over");
    next?.setAttribute("data-over", "");
    grab.current!.over = next;
  };
  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    justDragged.current = false;
    if (bench.isLocked || event.button !== 0) return;
    grab.current = { x: event.clientX, y: event.clientY, isMoving: false, over: null };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const start = grab.current;
    if (!start) return;
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (!start.isMoving && Math.hypot(dx, dy) < 6) return;
    start.isMoving = true;
    const element = event.currentTarget;
    element.dataset.dragging = "";
    element.style.translate = `${dx}px ${dy}px`;
    mark(placeUnder(element.closest("[data-bench]")!, event.clientX, event.clientY));
  }
  function letGo(event: PointerEvent<HTMLButtonElement>, isDropped: boolean) {
    const start = grab.current;
    if (!start) return;
    const element = event.currentTarget;
    const target = start.over?.dataset.place;
    mark(null);
    grab.current = null;
    if (!start.isMoving) return;
    justDragged.current = true;
    const from = element.style.translate;
    delete element.dataset.dragging;
    element.style.translate = "";
    const current = bench.placed?.piece === id ? bench.placed.place : HOME;
    if (isDropped && target && target !== current) return bench.drop(id, target === HOME ? null : (target as PlaceId));
    if (!isStill()) element.animate([{ translate: from }, { translate: "0 0" }], { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }

  return (
    <button
      type="button"
      className={styles.piece}
      data-piece={id}
      aria-pressed={bench.held === id}
      aria-disabled={bench.isLocked || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => letGo(event, true)}
      onPointerCancel={(event) => letGo(event, false)}
      onClick={() => {
        if (justDragged.current) justDragged.current = false;
        else if (!bench.isLocked) bench.pick(id);
      }}
    >
      {children}
    </button>
  );
}

/** Ô nét đứt nhận mảnh. filled là mảnh đang nằm trong ô. */
export function Slot({ place, label, bench, children }: { place: PlaceId; label: string; bench: Bench; children: (piece: PieceId) => ReactNode }) {
  const piece = bench.placed?.place === place ? bench.placed.piece : null;
  return (
    <span className={styles.slot} data-place={place} data-filled={piece ? "" : undefined}>
      {piece ? (
        children(piece)
      ) : (
        <button type="button" data-ready={bench.held ? "" : undefined} disabled={bench.isLocked} onClick={() => bench.choose(place)}>
          {label}
        </button>
      )}
    </span>
  );
}

/** Chỗ ban đầu của mảnh. Kéo mảnh về đây là gỡ cách sửa ra. */
export function Home({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span data-place={HOME} className={className}>
      {children}
    </span>
  );
}

export function TurnoutIcon() {
  return (
    <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true">
      <path d="M1 4h18M5 4c5 0 5 8 10 8h4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
