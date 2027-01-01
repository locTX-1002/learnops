"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./lesson-toc.module.css";

export interface TocEntry {
  id: string;
  text: string;
  level: 1 | 2;
}

/** Tạo slug ổn định, giữ chữ tiếng Việt và số, bỏ ký tự đặc biệt. */
export function slugifyHeading(text: string): string {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "section";
}

/** Người học đã tắt chuyển động, trong app hoặc trong hệ điều hành. */
export function prefersInstantScroll(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement.dataset.motion === "off") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Mục lục của bài, chỉ hiện khi có ít nhất 2 đề mục: cột trái trên màn rộng, gấp gọn ở đầu bài trên màn hẹp.
 * Đọc trực tiếp h3 / h4 (tương ứng # / ## trong Markdown bài học).
 */
export function LessonToc({ containerSelector, sourceKey }: { containerSelector: string; sourceKey: string }) {
  const { t } = usePreferences();
  const [entries, setEntries] = useState<TocEntry[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  /** Màn rộng có cột riêng cho mục lục nên mở sẵn; màn hẹp thì gấp lại để bài lên trước. */
  const [startsOpen, setStartsOpen] = useState(false);

  useEffect(() => {
    let observer: IntersectionObserver | null = null;
    const raf = window.requestAnimationFrame(() => {
      const container = document.querySelector(containerSelector);
      if (!container) {
        setEntries([]);
        return;
      }

      const headings = Array.from(container.querySelectorAll<HTMLElement>(".markdown h3, .markdown h4"));
      const usedIds = new Map<string, number>();
      const next: TocEntry[] = [];

      for (const heading of headings) {
        const text = heading.textContent?.trim() ?? "";
        if (!text) continue;
        let id = heading.id;
        if (!id) {
          const base = `sec-${slugifyHeading(text)}`;
          const count = (usedIds.get(base) ?? 0) + 1;
          usedIds.set(base, count);
          id = count === 1 ? base : `${base}-${count}`;
          heading.id = id;
        }
        next.push({ id, text, level: heading.tagName === "H3" ? 1 : 2 });
      }

      setEntries(next);
      setStartsOpen(window.matchMedia("(min-width: 1200px)").matches);
      if (next.length < 2) {
        setActiveId("");
        return;
      }
      setActiveId(next[0]!.id);

      const targets = next
        .map((entry) => document.getElementById(entry.id))
        .filter((el): el is HTMLElement => el !== null);
      if (targets.length === 0 || typeof IntersectionObserver === "undefined") return;

      const visible = new Set<string>();
      observer = new IntersectionObserver(
        (records) => {
          for (const record of records) {
            if (record.isIntersecting) visible.add(record.target.id);
            else visible.delete(record.target.id);
          }
          const firstVisible = next.find((entry) => visible.has(entry.id));
          if (firstVisible) {
            setActiveId(firstVisible.id);
            return;
          }
          // Fallback: choose the last heading scrolled past the top quarter of viewport.
          let current = next[0]!.id;
          const threshold = window.innerHeight * 0.25;
          for (const target of targets) {
            if (target.getBoundingClientRect().top <= threshold) current = target.id;
          }
          setActiveId(current);
        },
        { rootMargin: "-10% 0px -65% 0px", threshold: 0 },
      );

      for (const target of targets) observer.observe(target);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [containerSelector, sourceKey]);

  if (entries.length < 2) return null;

  return (
    <details className={styles.toc} data-lesson-toc="" open={startsOpen}>
      <summary>{t("item.toc")}</summary>
      <ul className={styles.list}>
        {entries.map((entry) => (
          <li key={entry.id} className={entry.level === 2 ? styles.itemSub : undefined}>
            <a
              href={`#${entry.id}`}
              className={styles.link}
              aria-current={activeId === entry.id ? "location" : undefined}
              onClick={(event) => {
                const target = document.getElementById(entry.id);
                if (!target) return;
                event.preventDefault();
                setActiveId(entry.id);
                target.scrollIntoView({ behavior: prefersInstantScroll() ? "auto" : "smooth", block: "start" });
                history.replaceState(null, "", `#${entry.id}`);
              }}
            >
              {entry.text}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
