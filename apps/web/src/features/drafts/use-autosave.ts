"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Autosave } from "./autosave";
import { useDrafts } from "./drafts-provider";
import { useLeaveWarning } from "./use-leave-warning";

/** createdKey là khóa nháp sau khi bản mới được tạo trên máy chủ, null khi chưa tạo. */
export function useAutosave<T>(autosave: Autosave<T>, draftKey: string, createdKey: string | null = null) {
  const drafts = useDrafts();
  useLeaveWarning(() => autosave.hasUnsaved);
  useEffect(() => {
    autosave.start();
    const wake = () => autosave.wake();
    window.addEventListener("online", wake);
    const leave = drafts.register(draftKey, autosave);
    return () => {
      window.removeEventListener("online", wake);
      leave();
    };
  }, [autosave, drafts, draftKey]);
  useEffect(() => (createdKey === null ? undefined : drafts.register(createdKey, autosave)), [autosave, drafts, createdKey]);
  return useSyncExternalStore(autosave.subscribe, autosave.getState, autosave.getState);
}
