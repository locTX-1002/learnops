"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";

/** Tạo ghi chú trống rồi mở trang soạn. Có itemId thì gắn luôn vào mục đó (TC-121). */
export function useCreateNote() {
  const { locale } = usePreferences();
  const router = useRouter();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function create(itemId: string | null) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const result = await callApi<{ id: string }>("POST", "notes", locale, { title: null, contentMd: "", itemId });
    running.current = false;
    setBusy(false);
    setProblem(result.ok ? null : result.problem);
    if (result.ok) router.push(`/notes/${result.data.id}`);
  }

  return { create, busy, problem };
}
