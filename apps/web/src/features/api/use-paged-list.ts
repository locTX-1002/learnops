"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { Locale } from "@/i18n";
import { callApi, type ApiResult } from "./api-client";

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

const EMPTY = { items: [], nextCursor: null };

/** Tải tiếp từ một trang cho tới khi đủ số dòng hoặc hết. */
async function fetchPages<T>(path: string, query: string, locale: Locale, from: Page<T>, atLeast: number) {
  let page = from;
  do {
    const params = new URLSearchParams(query);
    if (page.nextCursor) params.set("cursor", page.nextCursor);
    const result: ApiResult<Page<T>> = await callApi("GET", params.size ? `${path}?${params}` : path, locale);
    if (!result.ok) return result;
    page = { items: [...page.items, ...result.data.items], nextCursor: result.data.nextCursor };
  } while (page.nextCursor && page.items.length < atLeast);
  return { ok: true, data: page } as const;
}

/**
 * Danh sách có tìm, lọc và "Xem thêm". Đổi query thì tải lại từ đầu, dòng cũ còn hiện tới khi có kết quả mới.
 * firstCount trả số dòng cần có ngay, để quay lại trang vẫn đủ dài mà cuộn về chỗ cũ (TC-126).
 */
export function usePagedList<T>(path: string, query: string, firstCount: () => number, refreshKey = 0) {
  const { locale } = usePreferences();
  const [page, setPage] = useState<Page<T> | null>(null);
  const [answeredQuery, setAnsweredQuery] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Gõ nhanh thì phản hồi về lộn thứ tự: chỉ nhận lần gọi mới nhất. */
  const turn = useRef(0);

  const load = useCallback(
    (from: Page<T>, atLeast: number) => {
      const mine = ++turn.current;
      return fetchPages(path, query, locale, from, atLeast).then((result) => {
        if (mine !== turn.current) return;
        if (result.ok) setPage(result.data);
        setProblem(result.ok ? null : result.problem);
        setAnsweredQuery(query);
        setLoadingMore(false);
      });
    },
    [path, query, locale],
  );
  const reload = useCallback(() => load(EMPTY, firstCount()), [load, firstCount]);
  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  const busy = loadingMore || answeredQuery !== query;
  const loadMore = () => {
    if (!page?.nextCursor || busy) return;
    setLoadingMore(true);
    void load(page, 0);
  };

  /** Bỏ một dòng vừa xử lý xong mà không tải lại, để danh sách dài không co về trang đầu. */
  const drop = (matches: (item: T) => boolean) =>
    setPage((shown) => shown && { ...shown, items: shown.items.filter((item) => !matches(item)) });

  return { items: page?.items ?? null, hasMore: Boolean(page?.nextCursor), problem, busy, reload, loadMore, drop };
}
