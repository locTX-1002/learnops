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

      <header>
        <h1>{locale === "vi" ? "Sảnh trò chơi đường tàu" : "Rail Arcade"}</h1>
        <p className={styles.prompt}>
          {locale === "vi"
            ? "Chọn nhanh 6 mini-game thực hành mới cho cả ngoại ngữ lẫn kỹ thuật phần mềm."
            : "Jump straight into 6 new hands-on mini-games for languages and engineering."}
        </p>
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
          <article key={g.id} className={styles.arcadeCard}>
            <span className={styles.arcadeTag}>{locale === "vi" ? g.tagVi : g.tagEn}</span>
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
