"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { buildDepotSlots, detectWebGLSupport, type DepotCourse, type DepotSlot } from "./depot-layout";
import type { startDepotScene } from "./depot-scene";
import styles from "./train-depot.module.css";

function LocomotiveFallbackSvg({ slot }: { slot: DepotSlot }) {
  const windowPositions = [22, 42, 68, 86];
  return (
    <svg className={styles.trainSvg} viewBox="0 0 132 48" aria-hidden="true">
      <line className={styles.trainRail} x1="4" y1="42" x2="128" y2="42" />
      <rect className={styles.trainBody} x="12" y="16" width="90" height="19" rx="3" />
      <path className={styles.trainBody} d="M102 16 H112 L122 28 V35 H102 Z" />
      <rect className={styles.trainStripe} x="12" y="29" width="110" height="3" />
      {windowPositions.map((wx, index) => (
        <rect
          key={wx}
          className={index < slot.litWindows ? styles.trainWinOn : styles.trainWinOff}
          x={wx}
          y="20"
          width="12"
          height="7"
          rx="1.5"
        />
      ))}
      <circle className={slot.ratio > 0 ? styles.trainLamp : styles.trainLampOff} cx="119" cy="29" r="3" />
      <circle fill="#23282a" cx="28" cy="39" r="3.5" />
      <circle fill="#23282a" cx="50" cy="39" r="3.5" />
      <circle fill="#23282a" cx="76" cy="39" r="3.5" />
      <circle fill="#23282a" cx="102" cy="39" r="3.5" />
    </svg>
  );
}

export function TrainDepot3D({ courses }: { courses: readonly DepotCourse[] }) {
  const { t } = usePreferences();
  const headingId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runnerRef = useRef<ReturnType<typeof startDepotScene>>(undefined);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [webglReady, setWebglReady] = useState(false);

  const slots = useMemo(() => buildDepotSlots(courses), [courses]);
  const safeIndex = slots.length === 0 ? 0 : Math.min(selectedIndex, slots.length - 1);
  const activeSlot = slots[safeIndex] ?? null;
  const completedCount = slots.filter((slot) => slot.isComplete).length;
  const sceneKey = slots.map((slot) => `${slot.course.id}:${slot.percent}:${slot.course.colorIndex}`).join("|");

  useEffect(() => {
    if (slots.length === 0) return;
    const frame = requestAnimationFrame(() => {
      setWebglReady(detectWebGLSupport());
    });
    return () => cancelAnimationFrame(frame);
  }, [slots.length]);

  useEffect(() => {
    runnerRef.current?.select(safeIndex);
  }, [safeIndex]);

  useEffect(() => {
    if (!webglReady || slots.length === 0 || !canvasRef.current) return;
    let cancelled = false;
    import("./depot-scene")
      .then((mod) => {
        if (cancelled || !canvasRef.current) return;
        runnerRef.current = mod.startDepotScene({
          canvas: canvasRef.current,
          slots,
          selected: safeIndex,
          onSelect: (index) => setSelectedIndex(index),
          onLost: () => {
            if (!cancelled) setWebglReady(false);
          },
        });
      })
      .catch(() => {
        if (!cancelled) setWebglReady(false);
      });
    return () => {
      cancelled = true;
      runnerRef.current?.stop();
      runnerRef.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sceneKey captures the structural inputs cleanly; safeIndex updates via runner.select().
  }, [webglReady, sceneKey]);

  return (
    <section id="train-depot" className={styles.section} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h2 id={headingId}>{t("depot.heading")}</h2>
        {slots.length > 0 && (
          <span className={styles.summary}>
            {t("depot.summary", { total: slots.length, completed: completedCount })}
          </span>
        )}
      </div>

      {slots.length === 0 ? (
        <div className={styles.empty}>
          <p>{t("depot.empty")}</p>
          <Link href="/roadmaps/templates" className="button">
            {t("depot.emptyCta")}
          </Link>
        </div>
      ) : (
        <>
          {webglReady ? (
            <div className={styles.stage}>
              <canvas ref={canvasRef} className={styles.canvas} aria-label={t("depot.canvasLabel")} role="img" />
              <p className={styles.hint} aria-hidden="true">
                {t("depot.dragHint")}
              </p>
            </div>
          ) : (
            <div className={styles.fallbackShelf} role="group" aria-label={t("depot.baysLabel")}>
              {slots.map((slot) => (
                <button
                  key={slot.course.id}
                  type="button"
                  className={styles.fallbackCard}
                  data-color={slot.course.colorIndex % 6}
                  aria-pressed={slot.index === safeIndex}
                  onClick={() => setSelectedIndex(slot.index)}
                >
                  <LocomotiveFallbackSvg slot={slot} />
                  <span className={styles.fallbackTitle}>{slot.course.title}</span>
                  <span className={styles.fallbackMeta}>
                    {t("depot.progressLine", {
                      done: slot.course.doneCount,
                      total: slot.course.totalCount,
                      percent: slot.percent,
                    })}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className={styles.bayList} role="group" aria-label={t("depot.baysLabel")}>
            {slots.map((slot) => (
              <button
                key={slot.course.id}
                type="button"
                className={styles.bayChip}
                data-color={slot.course.colorIndex % 6}
                aria-pressed={slot.index === safeIndex}
                onClick={() => setSelectedIndex(slot.index)}
              >
                <span className={styles.swatch} aria-hidden="true" />
                <span>{slot.course.title}</span>
              </button>
            ))}
          </div>

          {activeSlot && (
            <div className={styles.detail}>
              <div className={styles.detailInfo}>
                <div className={styles.detailTitleRow}>
                  <h3 className={styles.detailTitle}>{activeSlot.course.title}</h3>
                  <span className={styles.badge} data-complete={activeSlot.isComplete ? "true" : "false"}>
                    {activeSlot.isComplete ? t("depot.statusComplete") : t("depot.statusActive")}
                  </span>
                </div>
                <p className={styles.detailMeta}>
                  {t("depot.progressLine", {
                    done: activeSlot.course.doneCount,
                    total: activeSlot.course.totalCount,
                    percent: activeSlot.percent,
                  })}
                </p>
                <progress
                  className={styles.detailProgress}
                  max={activeSlot.course.totalCount || 1}
                  value={activeSlot.course.doneCount}
                  aria-label={activeSlot.course.title}
                />
              </div>
              <Link href={`/roadmaps/${activeSlot.course.id}`} className={styles.detailLink}>
                {t("depot.openCourse")}
              </Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}
