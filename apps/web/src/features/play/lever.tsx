"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./play.module.css";

/** Cần gạt: kéo lên hết cỡ thì tàu chạy. Bàn phím dùng mũi tên lên hoặc Enter. */
export function Lever({ label, onTouch, onPush }: { label: string; onTouch: () => void; onPush: (byKeyboard: boolean) => void }) {
  const [pull, setPull] = useState(0);
  const isHeld = useRef(false);

  function move(value: number, byKeyboard = false) {
    const next = Math.max(0, Math.min(1, value));
    setPull(next);
    if (next > 0.85) {
      isHeld.current = false;
      onPush(byKeyboard);
    }
  }
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    move((box.bottom - 28 - event.clientY) / (box.height - 56));
  };
  const letGo = () => {
    isHeld.current = false;
    setPull(0);
  };
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowUp: 0.25, ArrowRight: 0.25, ArrowDown: -0.25, ArrowLeft: -0.25, Enter: 1, " ": 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    onTouch();
    move(pull + step, true);
  }

  return (
    <div
      className={styles.lever}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pull * 100)}
      onPointerDown={(event) => {
        onTouch();
        isHeld.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        follow(event);
      }}
      onPointerMove={(event) => isHeld.current && follow(event)}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={onKeyDown}
    >
      <span className={styles.knob} style={{ bottom: `calc(4px + ${pull} * (100% - 56px))` }} />
    </div>
  );
}
