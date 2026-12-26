"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";

export function LandingPage() {
  const { t } = usePreferences();
  useRopeScene("landing");
  return (
    <div data-page>
      <title>{t("landing.title")}</title>
      <meta name="description" content={t("landing.description")} />
      <div className="story" data-rope-story>
        <div className="stage">
          <section className="scene hero" data-rope-text>
            <h1>{t("landing.heroTitle")}</h1>
            <p>{t("landing.heroBody")}</p>
            <SceneLink className="button" href="/signup">
              {t("nav.signup")}
            </SceneLink>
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
            <SceneLink className="button" href="/signup">
              {t("nav.signup")}
            </SceneLink>
          </section>
          <div className="stop-labels" data-rope-labels aria-hidden="true">
            {t("landing.stops")
              .split("|")
              .map((stop, i) => (
                <span key={i}>{stop}</span>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
