"use client";

import { useEffect, useRef } from "react";

const SEARCH_AFTER_MS = 300;
const MAX_SEARCH_LENGTH = 200;

/** Ô tự giữ chữ đang gõ. Địa chỉ trang chỉ ghi vào ô khi đổi từ nơi khác, ví dụ bấm Quay lại. */
export function SearchBox({
  label,
  value,
  onSearch,
}: {
  label: string;
  value: string;
  onSearch: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (value !== sent.current && input.current) input.current.value = value;
    sent.current = value;
  }, [value]);
  useEffect(() => {
    // Người dùng có thể gõ trước khi trang chạy xong, lúc đó onChange chưa nghe được.
    if (input.current!.value.trim() !== sent.current) timer.current = setTimeout(() => input.current?.form?.requestSubmit());
    return () => clearTimeout(timer.current);
  }, []);

  function search() {
    clearTimeout(timer.current);
    const text = input.current!.value.trim();
    if (text === sent.current) return;
    sent.current = text;
    onSearch(text);
  }

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        search();
      }}
    >
      <label htmlFor="record-search">{label}</label>
      <input
        ref={input}
        id="record-search"
        type="search"
        autoComplete="off"
        maxLength={MAX_SEARCH_LENGTH}
        defaultValue={value}
        onChange={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(search, SEARCH_AFTER_MS);
        }}
      />
    </form>
  );
}
