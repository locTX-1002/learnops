"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { CreateRoadmap } from "@/features/roadmaps/create-roadmap";

/** Có khóa nhưng khóa nào cũng đang tạm dừng: mời học lại, không mời tạo lộ trình đầu tiên. */
export function AllPaused() {
  const { t } = usePreferences();
  return (
    <section className="roadmap">
      <h2>{t("dashboard.pausedTitle")}</h2>
      <p>{t("dashboard.pausedBody")}</p>
      <p>
        <Link className="button" href="/roadmaps">
          {t("courses.seeAll")}
        </Link>
      </p>
    </section>
  );
}

export function FirstRoadmap({ onCreated }: { onCreated: () => Promise<void> }) {
  const { t } = usePreferences();
  return (
    <section className="roadmap">
      <h2>{t("dashboard.emptyTitle")}</h2>
      <p>{t("dashboard.emptyBody")}</p>
      <p>
        <Link className="button" href="/roadmaps">
          {t("roadmaps.chooseTemplate")}
        </Link>
      </p>
      {/* Khóa có sẵn là lối chính; tự soạn thì gập lại để không tranh chỗ. */}
      <details className="own-roadmap">
        <summary>{t("dashboard.createFirst")}</summary>
        <CreateRoadmap submitLabel={t("roadmaps.create")} onCreated={onCreated} />
      </details>
    </section>
  );
}
