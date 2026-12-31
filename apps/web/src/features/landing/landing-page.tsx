"use client";

import { useEffect, useRef } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { canAffordRopes, whenIdle } from "@/features/ropes/rope-budget";
import { SceneLink } from "@/features/shell/scene-link";

const SHOT_STOPS = [0, 0.36, 0.67, 1] as const;

function jumpToShot(ratio: number) {
  const story = document.querySelector<HTMLElement>("[data-film-story]");
  if (!story) return;
  const still =
    document.documentElement.dataset.motion === "off" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const top = Math.max(0, (story.offsetHeight - window.innerHeight) * ratio);
  window.scrollTo({ top, behavior: still ? "instant" : "smooth" });
}

function FilmActions({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  if (signedIn) {
    return (
      <div className="film-actions">
        <SceneLink className="film-cta" href="/dashboard">
          {t("landing.continue")}
        </SceneLink>
      </div>
    );
  }
  return (
    <div className="film-actions">
      <SceneLink className="film-cta" href="/signup">
        {t("landing.filmStartCta")}
      </SceneLink>
      <SceneLink className="film-link" href="/login">
        {t("nav.login")}
      </SceneLink>
    </div>
  );
}

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const storyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    delete document.documentElement.dataset.ropes;

    whenIdle()
      .then(() => {
        if (cancelled) return null;
        if (!canAffordRopes()) throw new Error("WebGL unavailable or constrained");
        return import("./film-engine");
      })
      .then((mod) => {
        if (!mod || cancelled || !canvasRef.current || !storyRef.current) return;
        stop = mod.startLandingFilm(canvasRef.current, storyRef.current);
      })
      .catch(() => {
        if (!cancelled) {
          document.documentElement.dataset.ropes = "off";
        }
      });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  const shotLabels = t("landing.filmShotLabels").split("|");

  return (
    <div data-page className="film-page">
      <title>{t("landing.title")}</title>
      <meta name="description" content={t("landing.description")} />

      <div ref={storyRef} className="film-story" data-film-story>
        <div className="film-stage">
          <canvas
            ref={canvasRef}
            className="film-canvas"
            data-scene="landing"
            aria-hidden="true"
          />

          <div className="film-scrim" aria-hidden="true" />
          <div className="film-bar film-bar-top" aria-hidden="true" />
          <div className="film-bar film-bar-bottom" aria-hidden="true" />

          {/* Shot 1: Macro Dark Studio Opening */}
          <section className="film-shot film-shot-open" data-film-shot="0">
            <h1 className="film-wordmark">LearnOps</h1>
            <p className="film-subtitle">{t("landing.filmSubtitle")}</p>
          </section>

          {/* Shot 2: Slow-Mo Pull-Back & Untangle */}
          <section className="film-shot film-shot-caption" data-film-shot="1">
            <h2 className="film-line">{t("landing.filmShot2Title")}</h2>
          </section>

          {/* Shot 3: Low-Angle 3D Train Hero Shot */}
          <section className="film-shot film-shot-caption" data-film-shot="2">
            <h2 className="film-line">{t("landing.filmShot3Title")}</h2>
          </section>

          {/* Shot 4: Dawn Crane Finale */}
          <section className="film-shot film-shot-finale" data-film-shot="3">
            <h2 className="film-finale-title">{t("landing.filmShot4Title")}</h2>
            <FilmActions signedIn={signedIn} />
          </section>

          <button
            type="button"
            className="film-cue"
            data-film-cue
            onClick={() => jumpToShot(SHOT_STOPS[1])}
          >
            <span>{t("landing.filmScrollCue")}</span>
            <span className="film-cue-line" aria-hidden="true" />
          </button>

          <nav className="film-rail" data-film-rail aria-label={t("landing.filmRailLabel")}>
            <span className="film-timecode" data-film-timecode aria-hidden="true">
              01 / 04
            </span>
            <span className="film-rail-track" aria-hidden="true">
              <span className="film-rail-fill" data-film-progress />
            </span>
            <div className="film-ticks">
              {shotLabels.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  className="film-tick"
                  data-film-tick={i}
                  aria-current={i === 0 ? "step" : undefined}
                  aria-label={`0${i + 1} ${label}`}
                  onClick={() => jumpToShot(SHOT_STOPS[i] ?? 0)}
                >
                  <span className="film-tick-dot" aria-hidden="true" />
                </button>
              ))}
            </div>
          </nav>
        </div>
      </div>
    </div>
  );
}
