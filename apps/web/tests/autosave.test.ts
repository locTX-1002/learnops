import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Autosave, failedOutcome, type AutosaveOptions, type SaveOutcome } from "@/features/drafts/autosave";
import { noteName, openNote, sameNote, type NoteContent, type NoteDetail } from "@/features/notes/note-data";
import type { Draft } from "@/features/drafts/draft-store";

interface Text {
  text: string;
  tie: string | null;
}
type Sent = { text: string; version: number; overwrite: boolean };

function setUp(options: Partial<AutosaveOptions<Text>> = {}) {
  const sent: Sent[] = [];
  const answers: (SaveOutcome<Text> | Promise<SaveOutcome<Text>>)[] = [];
  const draft = { kept: null as { text: string; version: number } | null };
  let version = 1;
  const autosave = new Autosave<Text>({
    content: { text: "a", tie: "m" },
    version: 1,
    saved: { text: "a", tie: "m" },
    same: (a, b) => a.text === b.text && a.tie === b.tie,
    send: async (content, base, overwrite) => {
      sent.push({ text: content.text, version: base, overwrite });
      return answers.shift() ?? { kind: "saved", version: ++version };
    },
    keepDraft: (content, base) => void (draft.kept = { text: content.text, version: base }),
    dropDraft: () => void (draft.kept = null),
    ...options,
  });
  autosave.start();
  return { autosave, sent, answers, draft, status: () => autosave.getState().status };
}
const problem = { status: 503, code: "api_unavailable", errors: {} };
const retry = { kind: "retry", problem } as const;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("tự lưu", () => {
  it("TC-26a chờ ngừng gõ đủ 2 giây mới gửi một lần, xong thì xóa nháp", async () => {
    const { autosave, sent, draft, status } = setUp();
    autosave.edit({ text: "ab" });
    await vi.advanceTimersByTimeAsync(1_500);
    autosave.edit({ text: "abc" });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(sent).toEqual([]);
    expect(draft.kept).toEqual({ text: "abc", version: 1 });
    expect(autosave.hasUnsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([{ text: "abc", version: 1, overwrite: false }]);
    expect(status()).toBe("saved");
    expect(draft.kept).toBeNull();
    expect(autosave.hasUnsaved).toBe(false);
  });

  it("gõ tiếp trong lúc đang gửi thì lượt sau mang phiên bản mới, không gửi chồng", async () => {
    const { autosave, sent, answers, draft } = setUp();
    let answer!: (outcome: SaveOutcome<Text>) => void;
    answers.push(new Promise((done) => (answer = done)));
    autosave.edit({ text: "ab" });
    await vi.advanceTimersByTimeAsync(2_000);
    autosave.edit({ text: "abc" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(1);
    answer({ kind: "saved", version: 5 });
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.kept).toEqual({ text: "abc", version: 5 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent[1]).toEqual({ text: "abc", version: 5, overwrite: false });
  });

  it("xóa chữ vừa gõ để về đúng bản đã lưu thì không gửi gì", async () => {
    const { autosave, sent, draft, status } = setUp();
    autosave.edit({ text: "ab" });
    autosave.edit({ text: "a" });
    expect(status()).toBe("saved");
    expect(draft.kept).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent).toEqual([]);
  });

  it("TC-84 mất mạng: giữ nháp, thử lại sau 5, 10, 20 giây; có mạng thì gửi ngay", async () => {
    const { autosave, sent, answers, draft, status } = setUp();
    answers.push(retry, retry, retry);
    autosave.edit({ text: "ab" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(status()).toBe("retrying");
    expect(draft.kept?.text).toBe("ab");
    await vi.advanceTimersByTimeAsync(4_999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(3);
    autosave.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(4);
    expect(status()).toBe("saved");
    expect(draft.kept).toBeNull();
  });

  it("API báo chờ thì chờ đúng số giây đó", async () => {
    const { autosave, sent, answers } = setUp();
    answers.push({ ...retry, afterMs: 30_000 });
    autosave.edit({ text: "ab" });
    await vi.advanceTimersByTimeAsync(31_999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(2);
  });

  describe("xung đột (TC-27, TC-83)", () => {
    const server = { content: { text: "nơi khác", tie: null }, version: 7 };
    async function conflicted() {
      const set = setUp();
      set.answers.push({ kind: "conflict", server });
      set.autosave.edit({ text: "của tôi" });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(set.status()).toBe("conflict");
      return set;
    }

    it("giữ cả hai bản và không tự gửi nữa, gõ thêm vẫn vào nháp với phiên bản cũ", async () => {
      const { autosave, sent, draft } = await conflicted();
      expect(autosave.getState()).toMatchObject({ content: { text: "của tôi" }, server });
      autosave.edit({ text: "của tôi, thêm" });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sent).toHaveLength(1);
      expect(draft.kept).toEqual({ text: "của tôi, thêm", version: 1 });
      expect(await autosave.flush()).toBe(false);
      expect(sent).toHaveLength(1);
    });

    it("gõ tiếp trong lúc gửi rồi mới biết xung đột: lượt gửi đã hẹn bị bỏ", async () => {
      const { autosave, sent, answers, status } = setUp();
      let answer!: (outcome: SaveOutcome<Text>) => void;
      answers.push(new Promise((done) => (answer = done)));
      autosave.edit({ text: "của tôi" });
      await vi.advanceTimersByTimeAsync(2_000);
      autosave.edit({ text: "của tôi, thêm" });
      answer({ kind: "conflict", server });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(status()).toBe("conflict");
      expect(sent).toHaveLength(1);
    });

    it("giữ bản của tôi thì ghi đè lên đúng phiên bản đã xem", async () => {
      const { autosave, sent, draft, status } = await conflicted();
      await autosave.keepMine();
      expect(sent[1]).toEqual({ text: "của tôi", version: 7, overwrite: true });
      expect(status()).toBe("saved");
      expect(autosave.getState().server).toBeNull();
      expect(draft.kept).toBeNull();
    });

    it("ghi đè hỏng thì vẫn còn hai bản để chọn lại, nháp không nhận phiên bản mới", async () => {
      const { autosave, sent, answers, draft } = await conflicted();
      answers.push(retry);
      await autosave.keepMine();
      expect(autosave.getState()).toMatchObject({ status: "conflict", server, problem });
      autosave.edit({ text: "x" });
      expect(draft.kept?.version).toBe(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sent).toHaveLength(2);
    });

    it("dùng bản trên máy chủ thì bỏ bản đang soạn, lần sau lưu tiếp từ phiên bản đó", async () => {
      const { autosave, sent, draft } = await conflicted();
      autosave.useServer();
      expect(autosave.getState()).toMatchObject({ content: server.content, status: "saved", server: null });
      expect(draft.kept).toBeNull();
      autosave.edit({ text: "tiếp" });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(sent[1]).toMatchObject({ text: "tiếp", version: 7, overwrite: false });
    });
  });

  it("máy chủ bỏ liên kết thì áp vào cả chữ gõ sau đó", async () => {
    const { autosave, answers, status } = setUp();
    answers.push({ kind: "saved", version: 2, correct: (content) => ({ ...content, tie: null }) });
    autosave.edit({ text: "ab" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(autosave.getState().content).toEqual({ text: "ab", tie: null });
    expect(status()).toBe("saved");
  });

  it("bị từ chối thì không gửi lại tới khi sửa; đã xóa thì không gửi nữa", async () => {
    const { autosave, sent, answers, status } = setUp();
    const rejected = { status: 413, code: "payload_too_large", errors: {} };
    answers.push({ kind: "rejected", problem: rejected }, { kind: "gone" });
    autosave.edit({ text: "dài" });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(1);
    expect(autosave.getState()).toMatchObject({ status: "rejected", problem: rejected });
    autosave.edit({ text: "ngắn" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(status()).toBe("gone");
    autosave.edit({ text: "nữa" });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(2);
  });

  it("rời trang thì lưu nốt ngay; lưu hỏng thì nháp còn và không hẹn thử lại", async () => {
    const { autosave, sent, answers, draft } = setUp();
    autosave.edit({ text: "ab" });
    answers.push(retry);
    await autosave.leave();
    expect(sent).toHaveLength(1);
    expect(draft.kept?.text).toBe("ab");
    await vi.advanceTimersByTimeAsync(300_000);
    expect(sent).toHaveLength(1);
  });

  it("đã dừng thì không gửi và không cảnh báo nữa", async () => {
    const { autosave, sent } = setUp();
    autosave.edit({ text: "ab" });
    autosave.stop();
    expect(autosave.hasUnsaved).toBe(false);
    await autosave.leave();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toEqual([]);
  });

  it("mở lại từ nháp thì gửi luôn, không chờ gõ thêm", async () => {
    const { sent } = setUp({ content: { text: "nháp", tie: "m" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([{ text: "nháp", version: 1, overwrite: false }]);
  });
});

describe("đọc lỗi khi lưu", () => {
  const kind = (status: number, retryAfterSeconds?: number) =>
    failedOutcome({ ok: false, problem: { status, code: "x", errors: {}, retryAfterSeconds } });
  it.each([0, 200, 401, 408, 429, 500, 503, 504])("%i là tạm thời, thử lại", (status) => {
    expect(kind(status).kind).toBe("retry");
  });
  it.each([400, 403, 413])("%i là bị từ chối", (status) => {
    expect(kind(status).kind).toBe("rejected");
  });
  it("404 là đã xóa, 429 lấy số giây API báo", () => {
    expect(kind(404).kind).toBe("gone");
    expect(kind(429, 30)).toMatchObject({ afterMs: 30_000 });
  });
});

describe("mở ghi chú khi còn nháp", () => {
  const detail: NoteDetail = {
    id: "n1", title: "Docker", contentMd: "cũ", itemId: null, itemTitle: null, version: 3, updatedAt: "2026-12-27T00:00:00Z",
  };
  const mine: NoteContent = { title: "Docker", contentMd: "mới", itemId: null, itemTitle: null };
  const draft = (version: number, content: unknown = mine): Draft => ({ userId: "u", key: "note:n1", content, version, savedAt: 0 });
  const ok = { ok: true, data: detail } as const;
  const failed = (status: number) => ({ ok: false, problem: { status, code: "x", errors: {} } }) as const;

  it("không có nháp, nháp hỏng hoặc nháp giống hệt thì mở bản máy chủ", () => {
    for (const kept of [null, draft(3, { rác: 1 }), draft(1, { ...mine, contentMd: "cũ" })]) {
      expect(openNote(ok, kept)).toEqual({ content: { ...mine, contentMd: "cũ" }, version: 3, saved: { ...mine, contentMd: "cũ" } });
    }
  });
  it("nháp cùng phiên bản thì mở tiếp nháp", () => {
    expect(openNote(ok, draft(3))).toMatchObject({ content: mine, version: 3, saved: { contentMd: "cũ" } });
    expect(openNote(ok, draft(3))?.status).toBeUndefined();
  });
  it("nháp khác phiên bản thì hỏi giữa hai bản", () => {
    expect(openNote(ok, draft(2))).toMatchObject({ content: mine, version: 2, status: "conflict", server: { version: 3 } });
  });
  it("API chưa trả lời thì vẫn mở được nháp; đã xóa thì cho chép lại; không có nháp thì chịu", () => {
    expect(openNote(failed(503), draft(2))).toEqual({ content: mine, version: 2, saved: null });
    expect(openNote(failed(404), draft(2))?.status).toBe("gone");
    expect(openNote(failed(503), null)).toBeNull();
  });
  it("so sánh bỏ qua tên mục, tính cả nội dung và mục gắn", () => {
    expect(sameNote(mine, { ...mine, title: " Docker ", itemTitle: "x" })).toBe(true);
    expect(sameNote(mine, { ...mine, contentMd: "mới " })).toBe(false);
    expect(sameNote(mine, { ...mine, itemId: "i" })).toBe(false);
  });
  it("BR-34 tên ghi chú: tiêu đề, không có thì dòng đầu có chữ", () => {
    expect(noteName({ title: " T ", contentMd: "x" })).toBe("T");
    expect(noteName({ title: "", contentMd: "\n---\n## Cài Docker\nx" })).toBe("Cài Docker");
    expect(noteName({ title: " ", contentMd: "" })).toBe("");
  });
});
