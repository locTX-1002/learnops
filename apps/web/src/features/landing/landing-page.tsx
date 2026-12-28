"use client";

import { usePreferences } from "@/features/preferences/preferences-provider";
import { useRopeScene } from "@/features/ropes/rope-canvas";
import { SceneLink } from "@/features/shell/scene-link";

/** Có phiên thì mời học tiếp. Chưa có thì đăng nhập và tạo tài khoản đứng cạnh nhau. */
function EntryLinks({ signedIn }: { signedIn: boolean }) {
  const { t } = usePreferences();
  if (signedIn) {
    return (
      <SceneLink className="button" href="/dashboard">
        {t("landing.continue")}
      </SceneLink>
    );
  }
  return (
    <div className="entry-links">
      <SceneLink className="button" href="/login">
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
    <div data-page>
      <title>{t("landing.title")}</title>
      <meta name="description" content={t("landing.description")} />
      <div className="story" data-rope-story>
        <div className="stage">
          <section className="scene hero" data-rope-text>
            <h1>{t("landing.heroTitle")}</h1>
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
          <div className="station-rail" aria-hidden="true">
            {["01", "02", "03", "04"].map((step) => (
              <span key={step}>{step}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
