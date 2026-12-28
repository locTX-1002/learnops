import { usePreferences } from "@/features/preferences/preferences-provider";
import type { MessageKey } from "@/i18n";

/** Lời giới thiệu ở đầu trang. Chưa có bản ghi nào thì kèm ví dụ, để biết nên viết gì. */
export function RecordsIntro({ intro, example, showExample }: { intro: MessageKey; example: MessageKey; showExample: boolean }) {
  const { t } = usePreferences();
  return (
    <div className="records-intro">
      <p>{t(intro)}</p>
      {showExample && (
        <figure>
          <figcaption>{t("records.example")}</figcaption>
          <dl>
            {t(example)
              .split("|")
              .map((line) => line.split(" :: "))
              .map(([term, detail]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{detail}</dd>
                </div>
              ))}
          </dl>
        </figure>
      )}
    </div>
  );
}
