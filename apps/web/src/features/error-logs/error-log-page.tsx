"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { backToList } from "@/features/api/list-place";
import type { Problem } from "@/features/auth/auth-client";
import type { DraftBox } from "@/features/drafts/draft-box";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { openSaved, type Opened } from "@/features/drafts/open-saved";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "@/features/roadmaps/problem-message";
import {
  emptyErrorLog,
  errorLogDraftKey,
  isErrorLogContent,
  NEW_PATH,
  newErrorLogDraftKey,
  sameErrorLog,
  toVersioned,
  type ErrorLogContent,
  type ErrorLogDetail,
} from "./error-log-data";
import { ErrorLogEditor } from "./error-log-editor";
import { buildPresetErrorLog } from "./error-log-presets";

type Loaded = { opened: Opened<ErrorLogContent>; problem: null } | { opened: null; problem: Problem | null };

async function readDraft(drafts: DraftBox, key: string) {
  await drafts.settled(key);
  const draft = await drafts.get(key);
  return draft && isErrorLogContent(draft.content) ? { content: draft.content, version: draft.version } : null;
}

async function openNew(drafts: DraftBox, itemId: string | null, preset: string | null): Promise<Loaded> {
  const draft = await readDraft(drafts, newErrorLogDraftKey(itemId));
  const empty = emptyErrorLog(null, null);
  if (draft) return { opened: { ...draft, saved: empty }, problem: null };
  // Mục học không đọc được thì vẫn cho ghi lỗi, chỉ là không gắn sẵn.
  const item = itemId && (await callApi<{ title: string }>("GET", `items/${encodeURIComponent(itemId)}`, drafts.locale));
  const resolvedItemId = item && item.ok ? itemId : null;
  const resolvedItemTitle = item && item.ok ? item.data.title : null;
  const content = buildPresetErrorLog(preset, resolvedItemId, resolvedItemTitle, drafts.locale);
  // Giữ saved rỗng để rời trang khi chưa gõ hiện tượng thì không tạo bản ghi rác trên máy chủ.
  return { opened: { content, version: 0, saved: empty }, problem: null };
}

async function openExisting(drafts: DraftBox, id: string): Promise<Loaded> {
  const draft = await readDraft(drafts, errorLogDraftKey(id));
  const result = await callApi<ErrorLogDetail>("GET", `error-logs/${id}`, drafts.locale);
  const server = result.ok ? toVersioned(result.data) : result.problem.status === 404 ? "gone" : "unreachable";
  const opened = openSaved(server, draft, sameErrorLog);
  return opened ? { opened, problem: null } : { opened, problem: result.ok ? null : result.problem };
}

export function ErrorLogPage() {
  const { t } = usePreferences();
  const drafts = useDrafts();
  const pathname = usePathname();
  const params = useSearchParams();
  // Chỉ đọc địa chỉ lúc mở: tạo xong thì địa chỉ đổi từ /new sang mã thật mà màn hình phải giữ nguyên.
  const [{ id, itemId, preset }] = useState(() => ({
    id: pathname === NEW_PATH ? null : pathname.split("/").at(-1)!,
    itemId: params.get("itemId"),
    preset: params.get("preset"),
  }));
  const [{ opened, problem }, setLoaded] = useState<Loaded>({ opened: null, problem: null });
  const load = useCallback(
    () => (id === null ? openNew(drafts, itemId, preset) : openExisting(drafts, id)).then(setLoaded),
    [drafts, id, itemId, preset],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const back = backToList("/error-logs");
  return (
    <article className="note-page">
      <p>
        <Link href={back.href} onClick={back.goingBack}>
          {t("errorLog.back")}
        </Link>
      </p>
      {opened ? (
        <ErrorLogEditor
          openedId={id}
          draftKey={id === null ? newErrorLogDraftKey(itemId) : errorLogDraftKey(id)}
          opened={opened}
        />
      ) : problem ? (
        <ProblemMessage problem={problem} onReload={problem.code === "not_found" ? undefined : load} />
      ) : (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("errorLog.loading")}</span>
        </div>
      )}
    </article>
  );
}
