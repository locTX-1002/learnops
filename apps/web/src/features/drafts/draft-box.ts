import type { Locale } from "@/i18n";
import type { Autosave, SaveOutcome } from "./autosave";
import { draftStore, type Draft } from "./draft-store";
import { sendDraft } from "./send-draft";

/**
 * Nháp của tài khoản đang đăng nhập. Chưa biết là ai thì không đọc cũng không ghi (BR-43).
 * Trình duyệt chặn IndexedDB thì mọi thứ vẫn chạy, chỉ là không có nháp.
 */
export class DraftBox {
  /** Ngôn ngữ cho câu lỗi của API. */
  locale: Locale = "vi";
  private readonly editors = new Set<Pick<Autosave<unknown>, "flush" | "stop">>();
  private readonly leaving = new Map<string, Promise<void>>();
  private syncing: Promise<void> | null = null;
  private owner: Promise<string | null> | null = null;
  private askAgainAt = 0;
  private writes: Promise<unknown> = Promise.resolve();

  speak(locale: Locale) {
    this.locale = locale;
  }

  async open() {
    await draftStore.purge(Date.now()).catch(() => undefined);
    await this.sync();
  }

  get(key: string): Promise<Draft | null> {
    return this.withOwner((userId) => draftStore.get(userId, key)).then((draft) => draft ?? null);
  }

  put(key: string, content: unknown, version: number) {
    return this.withOwner((userId) => draftStore.put({ userId, key, content, version, savedAt: Date.now() }));
  }

  remove(key: string) {
    return this.withOwner((userId) => draftStore.remove(userId, key));
  }

  async list(): Promise<Draft[]> {
    return (await this.withOwner((userId) => draftStore.list(userId))) ?? [];
  }

  /** Giữ khóa suốt lúc đang soạn, để tab khác không gửi hộ nháp của bản đang gõ dở. */
  register(key: string, editor: Pick<Autosave<unknown>, "flush" | "stop" | "leave">): () => void {
    this.editors.add(editor);
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    void navigator.locks?.request(lockName(key), { mode: "shared" }, () => held);
    return () => {
      const left = editor.leave().finally(() => {
        this.editors.delete(editor);
        release();
      });
      this.leaving.set(key, left);
    };
  }

  /** Mở lại một bản ghi vừa rời: chờ lần lưu cuối xong, nếu không sẽ đọc phải phiên bản cũ. */
  async settled(key: string) {
    await this.leaving.get(key);
  }

  /** Gửi các nháp còn sót của bản ghi không mở ở tab nào. Bản đã đổi ở nơi khác thì để dành, mở ra mới hỏi. */
  sync(): Promise<void> {
    this.syncing ??= this.sendLeftovers().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async sendLeftovers() {
    if (!navigator.locks) return;
    for (const draft of await this.list()) {
      // Tab khác có thể đã đổi tài khoản trên cùng trình duyệt: gửi lúc này là đưa nháp sang sổ người khác.
      if (!(await this.isStillSignedIn(draft.userId))) return;
      await navigator.locks.request(lockName(draft.key), { ifAvailable: true }, async (lock) => {
        // Đọc lại sau khi có khóa: tab khác có thể vừa lưu xong nháp này.
        const latest = lock && (await this.get(draft.key));
        if (!latest) return;
        const outcome: SaveOutcome<unknown> | null = await sendDraft(latest, this.locale);
        if (outcome?.kind === "saved") await this.remove(draft.key);
      });
    }
  }

  private async isStillSignedIn(userId: string): Promise<boolean> {
    return (await askWhoAmI()) === userId;
  }

  /** Trước khi đăng xuất: lưu nốt mọi thứ, trả về số bản còn chưa lên được máy chủ. */
  async saveAll(): Promise<number> {
    await Promise.all([...this.editors].map((editor) => editor.flush()));
    await this.sync();
    return (await this.list()).length;
  }

  /** Đã đăng xuất: không lưu gì thêm và xóa nháp của tài khoản này. */
  async discardAll() {
    this.editors.forEach((editor) => editor.stop());
    await this.withOwner((userId) => draftStore.clear(userId));
  }

  /**
   * Xếp hàng để lệnh ghi cũ không chạy sau lệnh xóa mới. Chỉ chờ lệnh trước bắt đầu, không chờ nó xong:
   * IndexedDB tự giữ thứ tự, còn chờ xong thì đóng tab lúc đang gõ sẽ mất những chữ cuối.
   */
  private withOwner<T>(work: (userId: string) => Promise<T>): Promise<T | null> {
    const started = this.writes.then(async () => {
      const userId = await this.whoAmI();
      // Bọc trong object để lời hứa bên trong không bị chờ cùng.
      return { result: userId === null ? null : work(userId) };
    });
    this.writes = started.catch(() => undefined);
    return started.then(({ result }) => result).catch(() => null);
  }

  private async whoAmI(): Promise<string | null> {
    // Hỏi hỏng thì nghỉ một lúc, không hỏi lại theo từng phím gõ.
    if (!this.owner && Date.now() < this.askAgainAt) return null;
    this.owner ??= askWhoAmI();
    const userId = await this.owner;
    if (userId === null) {
      this.owner = null;
      this.askAgainAt = Date.now() + ASK_AGAIN_MS;
    }
    return userId;
  }
}

const ASK_AGAIN_MS = 10_000;
const askWhoAmI = (): Promise<string | null> =>
  fetch("/bff/session")
    .then((response) => (response.ok ? (response.json() as Promise<{ userId?: unknown }>) : {}))
    .then(({ userId }: { userId?: unknown }) => (typeof userId === "string" ? userId : null))
    .catch(() => null);
const lockName = (key: string) => `learnops-draft:${key}`;
