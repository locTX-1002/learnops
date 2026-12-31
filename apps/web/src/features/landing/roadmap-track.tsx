"use client";

import { useEffect, useRef } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneLink } from "@/features/shell/scene-link";
import { handleSpotlightLeave, handleSpotlightMove } from "./pointer-tilt";

interface TrackItem {
  code: string;
  weeks: number;
  lessons: number;
  titleKey:
    | "landing.track1Title"
    | "landing.track2Title"
    | "landing.track3Title"
    | "landing.track4Title"
    | "landing.track5Title"
    | "landing.track6Title";
  descKey:
    | "landing.track1Desc"
    | "landing.track2Desc"
    | "landing.track3Desc"
    | "landing.track4Desc"
    | "landing.track5Desc"
    | "landing.track6Desc";
}

// Verified exact week & lesson counts from apps/api/src/LearnOps.Api/Modules/Roadmaps/Templates/*.json
// Per-carriage livery colors are mapped via data-track in landing.css to satisfy strict CSP style-src.
const TRACKS: readonly TrackItem[] = [
  {
    code: "01",
    weeks: 10,
    lessons: 29,
    titleKey: "landing.track1Title",
    descKey: "landing.track1Desc",
  },
  {
    code: "02",
    weeks: 10,
    lessons: 28,
    titleKey: "landing.track2Title",
    descKey: "landing.track2Desc",
  },
  {
    code: "03",
    weeks: 9,
    lessons: 25,
    titleKey: "landing.track3Title",
    descKey: "landing.track3Desc",
  },
  {
    code: "04",
    weeks: 6,
    lessons: 14,
    titleKey: "landing.track4Title",
    descKey: "landing.track4Desc",
  },
  {
    code: "05",
    weeks: 8,
    lessons: 17,
    titleKey: "landing.track5Title",
    descKey: "landing.track5Desc",
  },
  {
    code: "06",
    weeks: 6,
    lessons: 14,
    titleKey: "landing.track6Title",
    descKey: "landing.track6Desc",
  },
];

function isMotionStill() {
  return (
    document.documentElement.dataset.motion === "off" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function RoadmapTrack({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  const sectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const rail = railRef.current;
    if (!section || !rail) return;

    let raf = 0;
    const apply = () => {
      raf = 0;
      const desktop = window.innerWidth >= 900;
      if (!desktop || isMotionStill()) {
        rail.style.transform = "";
        section.style.setProperty("--track-p", "0");
        return;
      }
      const rect = section.getBoundingClientRect();
      const total = Math.max(1, section.offsetHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, -rect.top / total));
      const maxShift = Math.max(0, rail.scrollWidth - window.innerWidth + 120);
      rail.style.transform = `translate3d(${(-progress * maxShift).toFixed(2)}px, 0, 0)`;
      section.style.setProperty("--track-p", progress.toFixed(4));
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { attributeFilter: ["data-motion"] });
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    apply();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      mq.removeEventListener("change", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const href = signedIn ? "/roadmaps/templates" : "/signup";

  return (
    <section
      ref={sectionRef}
      className="tracks-section"
      aria-labelledby="tracks-heading"
    >
      <div className="tracks-sticky">
        <div className="tracks-head">
          <h2 id="tracks-heading">{t("landing.tracksTitle")}</h2>
          <p>{t("landing.tracksBody")}</p>
        </div>

        <div className="tracks-viewport" aria-label={t("landing.scrollTrackAria")}>
          <div ref={railRef} className="tracks-rail">
            {TRACKS.map((track) => (
              <article
                key={track.code}
                className="carriage-card spotlight-card"
                data-track={track.code}
                onPointerMove={handleSpotlightMove}
                onPointerLeave={handleSpotlightLeave}
              >
                <div className="carriage-stripe" aria-hidden="true" />
                <div className="carriage-top">
                  <span className="carriage-code">{track.code}</span>
                  <span className="carriage-window" aria-hidden="true" />
                </div>
                <h3>{t(track.titleKey)}</h3>
                <p>{t(track.descKey)}</p>
                <div className="carriage-stats">
                  <span>{t("landing.tracksWeeks", { count: track.weeks })}</span>
                  <span>{t("landing.tracksLessons", { count: track.lessons })}</span>
                </div>
                <div className="carriage-foot">
                  <SceneLink className="carriage-link" href={href}>
                    {t("landing.tracksAction")}
                  </SceneLink>
                </div>
                <div className="carriage-wheels" aria-hidden="true">
                  <span />
                  <span />
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className="tracks-progress-wrap" aria-hidden="true">
          <div className="tracks-progress-line">
            <span className="tracks-progress-fill" />
            <span className="tracks-progress-train" />
          </div>
          <span className="tracks-hint">{t("landing.tracksHint")}</span>
        </div>
      </div>
    </section>
  );
}
