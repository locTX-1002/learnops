"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { postAuth } from "@/features/auth/auth-client";
import { useDrafts } from "@/features/drafts/drafts-provider";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ConfirmDialog } from "./confirm-dialog";
import { clearCachedDisplayName } from "./user-avatar-event";

/** Trả về lệnh đăng xuất và phần hỏi lại, báo lỗi đi kèm. Nơi gọi đặt phần đó ngoài menu, vì menu đóng là ẩn hết bên trong. */
export function useLogout(): [askThenLogout: () => void, notice: ReactNode] {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const drafts = useDrafts();
  const leaving = useRef(false);
  const [failed, setFailed] = useState(false);
  const [unsaved, setUnsaved] = useState(0);

  /** Lưu nốt nháp trước. Còn nháp chưa lưu được thì hỏi, vì đăng xuất xong nháp bị xóa (BR-43). */
  async function askThenLogout() {
    if (leaving.current) return;
    leaving.current = true;
    setFailed(false);
    try {
      const left = await drafts.saveAll();
      if (left > 0) {
        setUnsaved(left);
        return;
      }
      await runLogout();
    } finally {
      leaving.current = false;
    }
  }

  async function logout() {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await runLogout();
    } finally {
      leaving.current = false;
    }
  }

  async function runLogout() {
    setUnsaved(0);
    setFailed(false);
    const result = await postAuth("logout", {}, locale);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    // Chỉ xóa nháp khi đã đăng xuất thật: đăng xuất hỏng thì người dùng còn ở lại và còn cần nháp.
    clearCachedDisplayName();
    await drafts.discardAll();
    router.replace("/login");
  }

  const notice = (
    <>
      {unsaved > 0 && (
        <ConfirmDialog
          title={t("logout.unsavedTitle", { count: unsaved })}
          confirmLabel={t("dashboard.logout")}
          stayLabel={t("logout.stay")}
          onConfirm={logout}
          onClose={() => setUnsaved(0)}
        >
          <p>{t("logout.unsavedBody")}</p>
        </ConfirmDialog>
      )}
      {failed && (
        <p role="alert" className="field-error">
          {t("error.api_unavailable")}
        </p>
      )}
    </>
  );
  return [() => void askThenLogout(), notice];
}
