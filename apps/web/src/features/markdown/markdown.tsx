import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { CodeBlock } from "./code-block";
import { safeMarkdownHref } from "./links";

/** Trang đã dùng h1 và h2, nên tiêu đề trong nội dung bắt đầu từ h3 để giữ đúng thứ bậc. */
const COMPONENTS: Components = {
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
  a: ({ href, children }) => <SafeLink href={href}>{children}</SafeLink>,
  // Ảnh ngoài để lộ địa chỉ IP người đọc cho trang chứa ảnh, nên chỉ hiện chữ thay thế.
  img: ({ alt }) => <>{alt}</>,
  table: ({ children }) => (
    <div className="table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  input: ({ type, checked, disabled }) => (type === "checkbox" ? <Checkbox checked={Boolean(checked)} disabled={disabled} /> : null),
};

function Checkbox({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  const { t } = usePreferences();
  return <input type="checkbox" checked={checked} disabled={disabled} readOnly aria-label={t("item.checkbox")} />;
}

function SafeLink({ href, children }: { href?: string; children: ReactNode }) {
  const safe = safeMarkdownHref(href);
  return safe ? (
    <a href={safe} rel="noopener noreferrer nofollow" target="_blank">
      {children}
    </a>
  ) : (
    <>{children}</>
  );
}

/** HTML nhúng trong markdown bị bỏ, không bao giờ thành thẻ thật (TC-24). */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS} skipHtml>
        {source}
      </ReactMarkdown>
    </div>
  );
}
