"use client";

import { useEffect, useRef, type PointerEvent } from "react";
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

/** Con trỏ là chùm đèn pha: báo vị trí của nó cho từng thẻ để thẻ được rọi, và viền thẻ kế bên, sáng lên theo. */
function aimHeadlight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return;
  for (const card of event.currentTarget.querySelectorAll<HTMLElement>("[data-lit]")) {
    const box = card.getBoundingClientRect();
    card.style.setProperty("--beam-x", `${event.clientX - box.left}px`);
    card.style.setProperty("--beam-y", `${event.clientY - box.top}px`);
  }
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
  const pageRef = useRef<HTMLDivElement>(null);
  const showcaseRef = useRef<HTMLElement>(null);

  // Hết đoạn phim thì chữ của trang chạy dưới thanh đầu trang, nên thanh phải có nền đặc.
  useEffect(() => {
    const watching = new IntersectionObserver(([entry]) => {
      pageRef.current?.toggleAttribute("data-past-film", entry!.isIntersecting || entry!.boundingClientRect.top < 0);
    });
    watching.observe(showcaseRef.current!);
    return () => watching.disconnect();
  }, []);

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
  const openStats = t("landing.filmOpenStats").split("|");
  const shot2Chips = t("landing.filmShot2Chips").split("|");
  const shot3Chips = t("landing.filmShot3Chips").split("|");
  const shot4Chips = t("landing.filmShot4Chips").split("|");
  const loopSteps = [
    { num: "01", title: t("landing.scStep1Title"), desc: t("landing.scStep1Desc") },
    { num: "02", title: t("landing.scStep2Title"), desc: t("landing.scStep2Desc") },
    { num: "03", title: t("landing.scStep3Title"), desc: t("landing.scStep3Desc") },
    { num: "04", title: t("landing.scStep4Title"), desc: t("landing.scStep4Desc") },
  ];
  const tracks = [
    { color: "0", name: t("landing.scTrackDotnetName"), meta: t("landing.scTrackDotnetMeta"), desc: t("landing.scTrackDotnetDesc") },
    { color: "1", name: t("landing.scTrackDevopsName"), meta: t("landing.scTrackDevopsMeta"), desc: t("landing.scTrackDevopsDesc") },
    { color: "2", name: t("landing.scTrackAiName"), meta: t("landing.scTrackAiMeta"), desc: t("landing.scTrackAiDesc") },
    { color: "3", name: t("landing.scTrackZhName"), meta: t("landing.scTrackZhMeta"), desc: t("landing.scTrackZhDesc") },
    { color: "4", name: t("landing.scTrackEnName"), meta: t("landing.scTrackEnMeta"), desc: t("landing.scTrackEnDesc") },
    { color: "5", name: t("landing.scTrackJaName"), meta: t("landing.scTrackJaMeta"), desc: t("landing.scTrackJaDesc") },
  ];
  const pillars = [
    { title: t("landing.scPillar1Title"), desc: t("landing.scPillar1Desc") },
    { title: t("landing.scPillar2Title"), desc: t("landing.scPillar2Desc") },
    { title: t("landing.scPillar3Title"), desc: t("landing.scPillar3Desc") },
    { title: t("landing.scPillar4Title"), desc: t("landing.scPillar4Desc") },
  ];

  return (
    <div ref={pageRef} data-page className="film-page">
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
          <div className="film-cut-flash" data-film-cut aria-hidden="true" />
          <div className="film-bar film-bar-top" aria-hidden="true" />
          <div className="film-bar film-bar-bottom" aria-hidden="true" />

          {/* Shot 1: Product Opening over Dawn Clouds + Floating 3D Knowledge Cards */}
          <section className="film-shot film-shot-open" data-film-shot="0">
            <h1 className="film-wordmark">LearnOps</h1>
            <p className="film-subtitle">{t("landing.filmSubtitle")}</p>
            <div className="film-chips" aria-label={t("landing.filmHighlightsLabel")}>
              {openStats.map((chip) => (
                <span key={chip} className="film-chip">
                  {chip}
                </span>
              ))}
            </div>
            <FilmActions signedIn={signedIn} />
          </section>

          {/* Shot 2: Structured Roadmaps */}
          <section className="film-shot film-shot-caption" data-film-shot="1">
            <div className="film-caption-card">
              <span className="film-eyebrow">{t("landing.filmShot2Eyebrow")}</span>
              <h2 className="film-line">{t("landing.filmShot2Title")}</h2>
              <p className="film-desc">{t("landing.filmShot2Desc")}</p>
              <div className="film-chips">
                {shot2Chips.map((chip) => (
                  <span key={chip} className="film-chip">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Shot 3: 6-Track Train + Interactive Mini-Games & Practice Labs */}
          <section className="film-shot film-shot-caption" data-film-shot="2">
            <div className="film-caption-card">
              <span className="film-eyebrow">{t("landing.filmShot3Eyebrow")}</span>
              <h2 className="film-line">{t("landing.filmShot3Title")}</h2>
              <p className="film-desc">{t("landing.filmShot3Desc")}</p>
              <div className="film-chips">
                {shot3Chips.map((chip) => (
                  <span key={chip} className="film-chip">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Shot 4: Dawn Station Finale (FSRS-5 Review, 90-day Heatmap & 3D Depot) */}
          <section className="film-shot film-shot-finale" data-film-shot="3">
            <span className="film-eyebrow">{t("landing.filmShot4Eyebrow")}</span>
            <h2 className="film-finale-title">{t("landing.filmShot4Title")}</h2>
            <p className="film-desc film-desc-center">{t("landing.filmShot4Desc")}</p>
            <div className="film-chips film-chips-center">
              {shot4Chips.map((chip) => (
                <span key={chip} className="film-chip">
                  {chip}
                </span>
              ))}
            </div>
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
            <span className="film-timecode visually-hidden" data-film-timecode aria-hidden="true">
              01 / 04
            </span>
            <span className="film-rail-track visually-hidden" aria-hidden="true">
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

      {/* Concise System Overview Showcase below the 4-shot 3D film */}
      <section ref={showcaseRef} className="film-showcase" aria-labelledby="showcase-heading" onPointerMove={aimHeadlight}>
        <div className="sc-inner">
          <header className="sc-head">
            <h2 id="showcase-heading" className="sc-heading">
              {t("landing.scHeading")}
            </h2>
            <p className="sc-lead">{t("landing.scLead")}</p>
          </header>

          <div className="sc-loop" aria-label={t("landing.scLoopLabel")}>
            {loopSteps.map((step) => (
              <article key={step.num} className="sc-step" data-lit>
                <span className="sc-step-num">{step.num}</span>
                <h3 className="sc-step-title">{step.title}</h3>
                <p className="sc-step-desc">{step.desc}</p>
              </article>
            ))}
          </div>

          <div className="sc-block">
            <h3 className="sc-subhead">{t("landing.scTracksHeading")}</h3>
            <div className="sc-tracks">
              {tracks.map((track) => (
                <article key={track.name} className="sc-track" data-track={track.color} data-lit>
                  <div className="sc-track-top">
                    <strong className="sc-track-name">{track.name}</strong>
                    <span className="sc-track-meta">{track.meta}</span>
                  </div>
                  <p className="sc-track-desc">{track.desc}</p>
                </article>
              ))}
            </div>
          </div>

          <div className="sc-block">
            <h3 className="sc-subhead">{t("landing.scPillarsHeading")}</h3>
            <div className="sc-pillars">
              {pillars.map((pillar) => (
                <article key={pillar.title} className="sc-pillar" data-lit>
                  <h4 className="sc-pillar-title">{pillar.title}</h4>
                  <p className="sc-pillar-desc">{pillar.desc}</p>
                </article>
              ))}
            </div>
          </div>

          <div className="sc-cta-band">
            <div>
              <h3 className="sc-cta-title">{t("landing.scCtaTitle")}</h3>
              <p className="sc-cta-desc">{t("landing.scCtaDesc")}</p>
            </div>
            <SceneLink className="film-cta" href={signedIn ? "/dashboard" : "/signup"}>
              {t(signedIn ? "landing.scCtaSignedIn" : "landing.scCtaSignedOut")}
            </SceneLink>
          </div>
        </div>
      </section>
    </div>
  );
}
