/** Một bản đang soạn chưa lên được máy chủ. version là phiên bản máy chủ mà bản này dựa vào. */
export interface Draft {
  userId: string;
  key: string;
  content: unknown;
  version: number;
  savedAt: number;
}

const STORE = "drafts";
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Trang có thể đọc nháp trước khi lệnh dọn chạy xong, nên lúc đọc cũng phải bỏ nháp quá hạn (BR-43). */
export const isFresh = (draft: Draft, now = Date.now()) => now - draft.savedAt <= DRAFT_MAX_AGE_MS;

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("learnops", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: ["userId", "key"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await open()).transaction(STORE, mode);
  const request = work(transaction.objectStore(STORE));
  // Chốt ngay: trang bị đóng lúc này thì lệnh ghi vẫn được giữ.
  if (mode === "readwrite") transaction.commit();
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const draftStore = {
  get: (userId: string, key: string) =>
    run<Draft | undefined>("readonly", (store) => store.get([userId, key]) as IDBRequest<Draft | undefined>).then((draft) =>
      draft && isFresh(draft) ? draft : undefined,
    ),
  put: (draft: Draft) => run("readwrite", (store) => store.put(draft)),
  remove: (userId: string, key: string) => run("readwrite", (store) => store.delete([userId, key])),
  // Mảng rỗng xếp sau mọi chuỗi, nên khoảng này gồm mọi nháp của đúng một người.
  list: (userId: string) =>
    run<Draft[]>("readonly", (store) => store.getAll(IDBKeyRange.bound([userId], [userId, []])) as IDBRequest<Draft[]>).then(
      (drafts) => drafts.filter((draft) => isFresh(draft)),
    ),
  clear: (userId: string) =>
    run("readwrite", (store) => store.delete(IDBKeyRange.bound([userId], [userId, []]))),
  /** Xóa nháp quá 7 ngày của mọi tài khoản trên trình duyệt này (BR-43). */
  async purge(now: number) {
    const all = await run<Draft[]>("readonly", (store) => store.getAll() as IDBRequest<Draft[]>);
    for (const draft of all) {
      if (!isFresh(draft, now)) await draftStore.remove(draft.userId, draft.key);
    }
  },
};
