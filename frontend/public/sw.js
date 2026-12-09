// PWA service worker: installability + Web Share Target → AI chat.
const CACHE_NAME = "finatik-v4";
const SHARE_DB = "finatik-share-target";
const SHARE_STORE = "pending";
const SHARE_KEY = "latest";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function openShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB, 1);
    req.onerror = () => reject(req.error || new Error("share db open failed"));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE)) {
        db.createObjectStore(SHARE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

async function storeSharedFormData(formData) {
  const files = [];
  const collected = formData.getAll("files").concat(formData.getAll("file"));
  for (const entry of collected) {
    if (!entry || typeof entry === "string") continue;
    const buffer = await entry.arrayBuffer();
    files.push({
      name: entry.name || "shared-file",
      type: entry.type || "",
      lastModified: entry.lastModified || Date.now(),
      buffer,
    });
  }
  const payload = {
    files,
    title: String(formData.get("title") || ""),
    text: String(formData.get("text") || ""),
    url: String(formData.get("url") || ""),
    createdAt: Date.now(),
  };
  const db = await openShareDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("share db write failed"));
    tx.objectStore(SHARE_STORE).put(payload, SHARE_KEY);
  });
  db.close();
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          await storeSharedFormData(formData);
        } catch (err) {
          console.error("share-target store failed", err);
        }
        return Response.redirect("/assistant?shared=1", 303);
      })()
    );
  }
});
