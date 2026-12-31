import { usePreferences } from "@/features/preferences/preferences-provider";
import type { MessageKey } from "@/i18n";

/** Ví dụ hiện khi chưa có bản ghi nào, để biết nên viết gì. */
export function RecordsExample({ example }: { example: MessageKey }) {
  const { t } = usePreferences();
  return (
    <div className="records-intro">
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
    </div>
  );
}
