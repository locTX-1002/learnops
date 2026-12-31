"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { CiDominoLesson } from "./ci-domino-game";
import { GitConflictLesson } from "./git-conflict-game";
import { SentenceSwitchyardLesson } from "./sentence-switchyard-game";
import { ShadowingBeatLesson } from "./shadowing-beat-game";
import styles from "./six-games.module.css";
import { SqlOptimizerLesson } from "./sql-optimizer-game";
import { StrokeRaceLesson } from "./stroke-race-game";

type ArcadeGameId =
  | "stroke-race"
  | "shadowing-beat"
  | "sentence-switchyard"
  | "git-conflict"
  | "sql-optimizer"
  | "ci-domino";

type Filter = "all" | "language" | "engineering";

const GAMES_META: readonly {
  id: ArcadeGameId;
  category: "language" | "engineering";
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
  tagVi: string;
  tagEn: string;
}[] = [
  { id: "stroke-race", category: "language", titleVi: "Đua nét chữ (Stroke Race)", titleEn: "Stroke Race", descVi: "Tô 6 chữ Hán & Katakana để đẩy tàu qua từng ga.", descEn: "Trace 6 Hanzi & Katakana glyphs to advance the train.", tagVi: "Trung · Nhật", tagEn: "ZH · JA" },
  { id: "shadowing-beat", category: "language", titleVi: "Nhịp điệu Shadowing", titleEn: "Shadowing Rhythm Beat", descVi: "Nghe 0.75x/1.0x và chạm đúng các từ nhấn trọng âm.", descEn: "Listen and tap every stressed beat word.", tagVi: "Tiếng Anh", tagEn: "English" },
  { id: "sentence-switchyard", category: "language", titleVi: "Ghép toa câu", titleEn: "Sentence Switchyard", descVi: "Nối các toa từ Nhật, Trung, Anh theo đúng ngữ pháp.", descEn: "Couple Japanese, Chinese, and English word cars.", tagVi: "Đa ngôn ngữ", tagEn: "Multilingual" },
  { id: "git-conflict", category: "engineering", titleVi: "Gỡ xung đột Git", titleEn: "Git Conflict Rail", descVi: "Xử lý conflict cấu hình, migration và bảo mật an toàn.", descEn: "Resolve config, migration, and secret merge conflicts.", tagVi: ".NET · Git", tagEn: ".NET · Git" },
  { id: "sql-optimizer", category: "engineering", titleVi: "Tối ưu truy vấn SQL", titleEn: "SQL Query Optimizer", descVi: "Hạ độ trễ từ hàng trăm ms xuống xanh mượt.", descEn: "Drop query latency with indexes, projections, and ranges.", tagVi: "EF Core · SQL", tagEn: "EF Core · SQL" },
  { id: "ci-domino", category: "engineering", titleVi: "Chuỗi CI Domino", titleEn: "CI Pipeline Domino", descVi: "Xếp đúng thứ tự lint, test, build, scan và deploy.", descEn: "Order safe fail-fast CI/CD stages before deploy.", tagVi: "DevOps · CI", tagEn: "DevOps · CI" },
];

function GameEmblem({ id }: { id: ArcadeGameId }) {
  switch (id) {
    case "stroke-race":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
          <path d="M13 6l5 5" />
        </svg>
      );
    case "shadowing-beat":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 12v-1a8 8 0 0 1 16 0v1" />
          <rect x="3" y="12" width="4" height="7" rx="1.5" />
          <rect x="17" y="12" width="4" height="7" rx="1.5" />
        </svg>
      );
    case "sentence-switchyard":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="7" width="8" height="8" rx="2" />
          <rect x="14" y="7" width="8" height="8" rx="2" />
          <path d="M10 11h4M5 17h14" />
        </svg>
      );
    case "git-conflict":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="12" r="2.5" />
          <path d="M6 8.5v7M8.5 6.5c4 0 5.5 2 7 3.5M8.5 17.5c4 0 5.5-2 7-3.5" />
        </svg>
      );
    case "sql-optimizer":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
          <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
        </svg>
      );
    case "ci-domino":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="5" height="16" rx="1.5" />
          <rect x="10" y="7" width="5" height="13" rx="1.5" transform="rotate(-8 10 7)" />
          <rect x="17" y="10" width="4.5" height="10" rx="1.5" transform="rotate(-14 17 10)" />
        </svg>
      );
  }
}

export function GamesArcade() {
  const { locale } = usePreferences();
  const [filter, setFilter] = useState<Filter>("all");
  const [active, setActive] = useState<ArcadeGameId | null>(null);
  const [runKey, setRunKey] = useState(0);

  const visible = GAMES_META.filter((g) => filter === "all" || g.category === filter);

  const renderActive = () => {
    const noopFinish = () => {};
    switch (active) {
      case "stroke-race":
        return <StrokeRaceLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      case "shadowing-beat":
        return <ShadowingBeatLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      case "sentence-switchyard":
        return <SentenceSwitchyardLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      case "git-conflict":
        return <GitConflictLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      case "sql-optimizer":
        return <SqlOptimizerLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      case "ci-domino":
        return <CiDominoLesson key={runKey} startsAtOnce onFinish={noopFinish} />;
      default:
        return null;
    }
  };

  return (
    <div className={styles.shell}>
      <Link href="/dashboard">{locale === "vi" ? "← Về tổng quan" : "← Back to dashboard"}</Link>

      <header className={styles.arcadeHero}>
        <div className={styles.arcadeHeroBody}>
          <span className={styles.arcadeEyebrow}>
            {locale === "vi" ? "LEARNOPS RAIL ARCADE" : "LEARNOPS RAIL ARCADE"}
          </span>
          <h1>{locale === "vi" ? "Sảnh trò chơi đường tàu" : "Rail Arcade"}</h1>
          <p className={styles.arcadeHeroLead}>
            {locale === "vi"
              ? "Chọn nhanh 6 mini-game thực hành mới cho cả ngoại ngữ lẫn kỹ thuật phần mềm."
              : "Jump straight into 6 new hands-on mini-games for languages and engineering."}
          </p>
        </div>
        <div className={styles.arcadeHeroStats} aria-hidden="true">
          <div>
            <span>{locale === "vi" ? "TRÒ CHƠI" : "GAMES"}</span>
            <strong>6</strong>
          </div>
          <div>
            <span>{locale === "vi" ? "CHỦ ĐỀ" : "TRACKS"}</span>
            <strong>2</strong>
          </div>
        </div>
      </header>

      <div className={styles.filterRow} role="group" aria-label={locale === "vi" ? "Lọc trò chơi" : "Filter games"}>
        {(
          [
            ["all", locale === "vi" ? "Tất cả (6)" : "All (6)"],
            ["language", locale === "vi" ? "Ngoại ngữ (3)" : "Languages (3)"],
            ["engineering", locale === "vi" ? "Kỹ thuật (3)" : "Engineering (3)"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={styles.filterBtn}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {active && (
        <section className={styles.card} aria-label={GAMES_META.find((g) => g.id === active)?.titleVi}>
          <div className={styles.hud}>
            <strong>
              {locale === "vi"
                ? GAMES_META.find((g) => g.id === active)?.titleVi
                : GAMES_META.find((g) => g.id === active)?.titleEn}
            </strong>
            <div className={styles.actions}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setRunKey((k) => k + 1)}>
                {locale === "vi" ? "Chơi lại" : "Restart"}
              </button>
              <button type="button" className={styles.secondaryBtn} onClick={() => setActive(null)}>
                {locale === "vi" ? "Đóng game" : "Close game"}
              </button>
            </div>
          </div>
          {renderActive()}
        </section>
      )}

      <div className={styles.arcadeGrid}>
        {visible.map((g) => (
          <article key={g.id} className={styles.arcadeCard} data-cat={g.category}>
            <div className={styles.arcadeCardHead}>
              <span className={styles.arcadeEmblem} data-cat={g.category}>
                <GameEmblem id={g.id} />
              </span>
              <span className={styles.arcadeTag}>{locale === "vi" ? g.tagVi : g.tagEn}</span>
            </div>
            <h2 className={styles.title}>{locale === "vi" ? g.titleVi : g.titleEn}</h2>
            <p className={styles.prompt}>{locale === "vi" ? g.descVi : g.descEn}</p>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => {
                setActive(g.id);
                setRunKey((k) => k + 1);
              }}
            >
              {locale === "vi" ? "Chơi ngay" : "Play now"}
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
