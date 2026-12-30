"use client";

import type { PointerEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";
import { DecodeHeadline } from "./decode-headline";
import { PreviewTabs } from "./preview-tabs";
import { RoadmapTrack } from "./roadmap-track";

const RAIL_STOPS = [0, 0.33, 0.64, 1] as const;
const MAX_MAGNETIC_PULL_PX = 4;

function isMotionStill() {
  return (
    document.documentElement.dataset.motion === "off" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function handleMagneticMove(event: PointerEvent<HTMLAnchorElement>) {
  if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
  if (isMotionStill() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    return;
  }
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
  const x = Math.max(-MAX_MAGNETIC_PULL_PX, Math.min(MAX_MAGNETIC_PULL_PX, nx * MAX_MAGNETIC_PULL_PX));
  const y = Math.max(-MAX_MAGNETIC_PULL_PX, Math.min(MAX_MAGNETIC_PULL_PX, ny * MAX_MAGNETIC_PULL_PX));
  el.style.setProperty("--mag-x", `${x.toFixed(2)}px`);
  el.style.setProperty("--mag-y", `${y.toFixed(2)}px`);
}

function handleMagneticLeave(event: PointerEvent<HTMLAnchorElement>) {
  const el = event.currentTarget;
  el.style.setProperty("--mag-x", "0px");
  el.style.setProperty("--mag-y", "0px");
}

function jumpToStop(ratio: number) {
  const story = document.querySelector<HTMLElement>("[data-rope-story]");
  if (!story) return;
  const still = isMotionStill();
  const top = Math.max(0, (story.offsetHeight - window.innerHeight) * ratio);
  window.scrollTo({ top, behavior: still ? "instant" : "smooth" });
}

/** Có phiên thì mời học tiếp. Chưa có thì đăng nhập và tạo tài khoản đứng cạnh nhau. */
function EntryLinks({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  if (signedIn) {
    return (
      <SceneLink
        className="button"
        href="/dashboard"
        onPointerMove={handleMagneticMove}
        onPointerLeave={handleMagneticLeave}
      >
        {t("landing.continue")}
      </SceneLink>
    );
  }
  return (
    <div className="entry-links">
      <SceneLink
        className="button"
        href="/login"
        onPointerMove={handleMagneticMove}
        onPointerLeave={handleMagneticLeave}
      >
        {t("nav.login")}
      </SceneLink>
      <SceneLink className="button secondary" href="/signup">
        {t("nav.signup")}
      </SceneLink>
    </div>
  );
}

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  useRopeScene("landing");
  return (
    <div data-page className="landing-page">
      <title>{t("landing.title")}</title>
      <meta name="description" content={t("landing.description")} />
      <div className="story" data-rope-story>
        <div className="stage">
          <section className="scene hero" data-rope-text>
            <DecodeHeadline text={t("landing.heroTitle")} />
            <p>{t("landing.heroBody")}</p>
            <EntryLinks signedIn={signedIn} />
          </section>
          <section className="scene" data-rope-text>
            <h2>{t("landing.readTitle")}</h2>
            <p>{t("landing.readBody")}</p>
          </section>
          <section className="scene" data-rope-text>
            <h2>{t("landing.weekTitle")}</h2>
            <p>{t("landing.weekBody")}</p>
            <p className="visually-hidden">{t("landing.mapAlt")}</p>
          </section>
          <section className="scene" data-rope-text>
            <h2>{t("landing.endTitle")}</h2>
            <p>{t("landing.endBody")}</p>
            <EntryLinks signedIn={signedIn} />
          </section>
          <div className="stop-labels" data-rope-labels aria-hidden="true">
            {t("landing.stops")
              .split("|")
              .map((stop, i) => (
                <span key={i}>{stop}</span>
              ))}
          </div>
          <nav
            className="station-rail"
            data-rope-rail
            data-in-story="true"
            aria-label={t("landing.railLabel")}
          >
            <span className="station-rail-track" aria-hidden="true">
              <svg className="station-rail-svg" viewBox="0 0 100 4" preserveAspectRatio="none">
                <path d="M 0 2 L 100 2" className="station-rail-svg-bg" />
                <path
                  d="M 0 2 L 100 2"
                  pathLength="1"
                  className="station-rail-svg-fill"
                  data-rail-progress
                />
              </svg>
              <span className="station-rail-train" data-rail-train />
            </span>
            {t("landing.railStops")
              .split("|")
              .map((label, i) => (
                <button
                  key={label}
                  type="button"
                  className="station-dot"
                  data-stop={i}
                  aria-current={i === 0 ? "step" : undefined}
                  aria-label={`0${i + 1} ${label}`}
                  onClick={() => jumpToStop(RAIL_STOPS[i] ?? 0)}
                >
                  <span className="station-dot-node" aria-hidden="true" />
                  <span className="station-dot-label">{label}</span>
                </button>
              ))}
          </nav>
        </div>
      </div>

      <div className="landing-after-story">
        <PreviewTabs />
        <RoadmapTrack signedIn={signedIn} />
      </div>
    </div>
  );
}
