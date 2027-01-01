"use client";

import { useEffect, useRef } from "react";
import tallPoster from "./film/tall.webp";
import widePoster from "./film/wide.webp";
import styles from "./landing.module.css";

const FILMS = {
  wide: [new URL("./film/wide.webm", import.meta.url).href, new URL("./film/wide.mp4", import.meta.url).href],
  tall: [new URL("./film/tall.webm", import.meta.url).href, new URL("./film/tall.mp4", import.meta.url).href],
};
const TALL_SCREEN = "(max-aspect-ratio: 4/5)";

/** Người dùng bật tiết kiệm dữ liệu thì giữ ảnh tĩnh. */
const savesData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/**
 * Phim nền dựng sẵn. Ảnh tĩnh hiện trước, phim chỉ tải khi được phép chuyển động,
 * và dừng khi cuộn khỏi màn hình, nên máy yếu vẫn cuộn mượt.
 */
export function LandingFilm() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current!;
    const root = document.documentElement;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const tall = matchMedia(TALL_SCREEN);
    let isOnScreen = true;

    const load = () => {
      const [webm, mp4] = FILMS[tall.matches ? "tall" : "wide"];
      const source = video.canPlayType('video/webm; codecs="vp9"') ? webm! : mp4!;
      if (video.getAttribute("src") !== source) video.src = source;
    };
    const mayPlay = () => !reduced.matches && root.dataset.motion !== "off" && isOnScreen && !savesData();
    const update = () => {
      if (!mayPlay()) return video.pause();
      load();
      // Trình duyệt không cho tự chạy thì ảnh tĩnh vẫn ở đó.
      video.play().catch(() => {});
    };
    const onPlaying = () => {
      video.toggleAttribute("data-playing", true);
      // WebKit tự phát lại nếu lệnh dừng tới lúc trình phát còn đang khởi động, nên phải dừng thêm lần nữa.
      if (!mayPlay()) video.pause();
    };

    const screen = new IntersectionObserver(([entry]) => {
      isOnScreen = entry!.isIntersecting;
      update();
    });
    screen.observe(video);
    const motion = new MutationObserver(update);
    motion.observe(root, { attributeFilter: ["data-motion"] });
    reduced.addEventListener("change", update);
    tall.addEventListener("change", update);
    video.addEventListener("playing", onPlaying);
    return () => {
      screen.disconnect();
      motion.disconnect();
      reduced.removeEventListener("change", update);
      tall.removeEventListener("change", update);
      video.removeEventListener("playing", onPlaying);
      video.pause();
    };
  }, []);

  return (
    <div className={styles.film} aria-hidden="true">
      <picture>
        <source media={TALL_SCREEN} srcSet={tallPoster.src} />
        <img src={widePoster.src} alt="" width={widePoster.width} height={widePoster.height} fetchPriority="high" />
      </picture>
      <video ref={videoRef} muted loop playsInline preload="none" disablePictureInPicture tabIndex={-1} />
    </div>
  );
}
