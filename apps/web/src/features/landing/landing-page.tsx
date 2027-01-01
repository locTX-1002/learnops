/* eslint-disable @next/next/no-img-element -- thẻ Image của Next.js ghi style vào HTML nên bị CSP của trang chặn */
"use client";

import { useEffect, useRef } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneLink } from "@/features/shell/scene-link";
import sunset from "./film/sunset.webp";
import { LandingFilm } from "./landing-film";
import { COURSE_SIZES, LANDING_TEXTS } from "./landing-texts";
import styles from "./landing.module.css";
import cardShot from "./shots/card.webp";
import gameShot from "./shots/game.webp";
import notebookShot from "./shots/notebook.webp";

const SHOTS = [gameShot, cardShot, notebookShot];

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const { locale } = usePreferences();
  const text = LANDING_TEXTS[locale];
  const pageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);

  // Qua khỏi phim thì chữ của trang chạy dưới thanh đầu trang, nên thanh phải có nền đặc.
  useEffect(() => {
    const watching = new IntersectionObserver(
      ([entry]) => pageRef.current?.toggleAttribute("data-past-film", !entry!.isIntersecting),
      { rootMargin: "-40% 0px 0px" },
    );
    watching.observe(heroRef.current!);
    return () => watching.disconnect();
  }, []);

  return (
    <div ref={pageRef} data-page className={`film-page ${styles.page}`}>
      <title>{text.title}</title>
      <meta name="description" content={text.description} />

      <section ref={heroRef} className={`film-story ${styles.hero}`}>
        <LandingFilm />
        <div className={styles.lowerThird}>
          <div>
            <h1>LearnOps</h1>
            <p>{text.tagline}</p>
          </div>
          <div className={styles.actions}>
            <SceneLink className={styles.go} href={signedIn ? "/dashboard" : "/signup"}>
              {signedIn ? text.continue : text.start}
            </SceneLink>
            {!signedIn && (
              <SceneLink className={styles.login} href="/login">
                {text.login}
              </SceneLink>
            )}
          </div>
        </div>
      </section>

      <section className={styles.day} aria-labelledby="day-heading">
        <h2 id="day-heading">{text.dayHeading}</h2>
        <div className={styles.line}>
          <div className={styles.rail} aria-hidden="true">
            <svg className={styles.train} viewBox="0 0 28 92">
              <rect x="1" y="1" width="26" height="90" rx="10" fill="#c8190f" />
              <path d="M3 78h22v3a10 10 0 0 1-10 10h-2A10 10 0 0 1 3 81z" fill="#17263f" />
              <path d="M5 70h18v4H5z" fill="#f5b700" />
              <rect x="8" y="10" width="12" height="16" rx="2" fill="#8f1009" />
              <rect x="8" y="34" width="12" height="16" rx="2" fill="#8f1009" />
            </svg>
          </div>
          <ol className={styles.stops}>
            {text.stops.map((stop, i) => (
              <li key={stop.title}>
                <div>
                  <h3>{stop.title}</h3>
                  <p>{stop.body}</p>
                </div>
                <img src={SHOTS[i]!.src} alt={stop.alt} width={SHOTS[i]!.width} height={SHOTS[i]!.height} loading="lazy" />
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className={styles.board} aria-labelledby="courses-heading">
        <div>
          <h2 id="courses-heading">{text.coursesHeading}</h2>
          <p>{text.coursesBody}</p>
          <ul>
            {(Object.keys(COURSE_SIZES) as (keyof typeof COURSE_SIZES)[]).map((id) => {
              const [name, about] = text.courses[id]!;
              const [weeks, lessons] = COURSE_SIZES[id];
              return (
                <li key={id} data-course={id}>
                  <h3>{name}</h3>
                  <p>{about}</p>
                  <span>{text.weeks.replace("{n}", String(weeks))}</span>
                  <span>{text.lessons.replace("{n}", String(lessons))}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className={styles.end} aria-labelledby="end-heading">
        <img src={sunset.src} alt="" width={sunset.width} height={sunset.height} loading="lazy" />
        <div>
          <h2 id="end-heading">{text.endHeading}</h2>
          <p>{text.endBody}</p>
          <SceneLink className={styles.go} href={signedIn ? "/dashboard" : "/signup"}>
            {signedIn ? text.continue : text.signup}
          </SceneLink>
        </div>
      </section>
    </div>
  );
}
