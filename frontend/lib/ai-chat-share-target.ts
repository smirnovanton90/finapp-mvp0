/**
 * Web Share Target → IndexedDB (заполняет service worker),
 * страница ассистента забирает файлы и очищает store.
 */

const DB_NAME = "finatik-share-target";
const DB_VERSION = 1;
const STORE = "pending";
const KEY = "latest";

type StoredShareFile = {
  name: string;
  type: string;
  lastModified: number;
  buffer: ArrayBuffer;
};

type StoredSharePayload = {
  files: StoredShareFile[];
  title?: string;
  text?: string;
  url?: string;
  createdAt: number;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

export async function consumeSharedAiChatFiles(): Promise<{
  files: File[];
  title?: string;
  text?: string;
  url?: string;
}> {
  if (typeof indexedDB === "undefined") {
    return { files: [] };
  }
  const db = await openDb();
  try {
    const payload = await new Promise<StoredSharePayload | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const getReq = store.get(KEY);
      getReq.onerror = () => reject(getReq.error ?? new Error("IndexedDB get failed"));
      getReq.onsuccess = () => {
        const value = getReq.result as StoredSharePayload | undefined;
        store.delete(KEY);
        resolve(value);
      };
    });
    if (!payload?.files?.length) {
      return {
        files: [],
        title: payload?.title,
        text: payload?.text,
        url: payload?.url,
      };
    }
    const files = payload.files.map(
      (f) =>
        new File([f.buffer], f.name || "shared-file", {
          type: f.type || "",
          lastModified: f.lastModified || Date.now(),
        })
    );
    return {
      files,
      title: payload.title,
      text: payload.text,
      url: payload.url,
    };
  } finally {
    db.close();
  }
}
