interface AccountPreferences {
  uiLanguage?: string;
  uiTheme?: string;
}

let queue: Promise<unknown> = Promise.resolve();

/** Gửi lần lượt, để bấm đổi nhanh hai lần thì lựa chọn cuối vẫn là cái được lưu. Lỗi thì bỏ qua: cookie của máy này đã nhớ. */
export function saveToAccount(preferences: AccountPreferences) {
  queue = queue.then(() =>
    fetch("/bff/api/me/preferences", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(preferences),
      keepalive: true,
    }).catch(() => undefined),
  );
}
