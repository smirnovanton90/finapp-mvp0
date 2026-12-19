// PWA service worker: installability + Web Share Target + media cache on device.
const CACHE_NAME = "finatik-v9";
const SHARE_DB = "finatik-share-target";
const SHARE_STORE = "pending";
const SHARE_KEY = "latest";

/** Критичные маленькие иконки — кладём сразу при install SW (не весь /images ~25MB). */
const PRECACHE_URLS = [
  "/images/brand/finatik-icon.png",
  "/images/brand/loading-hourglass.png",
  "/images/navigation/add.png",
  "/images/navigation/assets.png",
  "/images/navigation/assistant.png",
  "/images/navigation/categories.png",
  "/images/navigation/contacts.png",
  "/images/navigation/dashboard.png",
  "/images/navigation/expand.png",
  "/images/navigation/filter.png",
  "/images/navigation/logout.png",
  "/images/navigation/menu.png",
  "/images/navigation/refresh.png",
  "/images/navigation/settings.png",
  "/images/navigation/transactions.png",
  "/images/ui/search.png",
  "/images/ui/filter.png",
  "/images/ui/comment.png",
  "/images/ui/checkpoint.png",
  "/images/ui/checkpoint-ok.png",
  "/images/ui/checkpoint-mismatch.png",
  "/images/dashboard-widgets/goals.png",
  "/images/dashboard-widgets/cashflow.png",
  "/images/dashboard-widgets/net-worth.png",
  "/images/transaction-type/actual.png",
  "/images/transaction-type/planned.png",
  "/images/counterparties/person.png",
  "/images/counterparties/legal.png",
  "/images/counterparties/none.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

function isUserMediaPath(pathname) {
  return (
    /\/items\/\d+\/photo$/i.test(pathname) ||
    /\/counterparties\/\d+\/(photo|logo)$/i.test(pathname) ||
    /\/categories\/\d+\/photo$/i.test(pathname)
  );
}

function isCacheableAsset(url) {
  if (isUserMediaPath(url.pathname)) return true;
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  return (
    path.startsWith("/images/") ||
    path.startsWith("/icons/") ||
    path === "/apple-touch-icon.png"
  );
}

function isWarmableUrl(value) {
  if (typeof value !== "string" || !value) return false;
  if (value.startsWith("/")) return true;
  if (!value.startsWith("http://") && !value.startsWith("https://")) return false;
  try {
    const url = new URL(value);
    return isCacheableAsset(url);
  } catch {
    return false;
  }
}

async function putInCache(request, response) {
  if (!response) return;
  // CORS: ok; no-cors opaque: status 0, type opaque — тоже кладём.
  if (!response.ok && response.type !== "opaque") return;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  } catch {
    // Quota / abort — не роняем ответ пользователю.
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await putInCache(request, response);
  return response;
}

async function fetchForCache(url) {
  // Сначала cors (нормальный ответ с API), иначе no-cors для чужого origin.
  try {
    const cors = await fetch(url, { cache: "reload", mode: "cors", credentials: "omit" });
    if (cors.ok) return cors;
  } catch {
    // fall through
  }
  return fetch(url, { cache: "reload", mode: "no-cors", credentials: "omit" });
}

async function precacheUrls(urls) {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    urls.map(async (url) => {
      try {
        if (await cache.match(url)) return;
        const response = await fetchForCache(url);
        if (response.ok || response.type === "opaque") {
          await cache.put(url, response);
        }
      } catch {
        // Пропуск битых/офлайн URL при прогреве.
      }
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await precacheUrls(PRECACHE_URLS);
      self.skipWaiting();
    })()
  );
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

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "WARM_CACHE" && Array.isArray(data.urls)) {
    const urls = data.urls.filter(isWarmableUrl);
    event.waitUntil(precacheUrls(urls));
  }
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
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

self.addEventListener("push", (event) => {
  let payload = { title: "Финатик", body: "Новое сообщение в чате", url: "/assistant" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    const text = event.data ? event.data.text() : "";
    if (text) payload.body = text;
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Финатик", {
      body: payload.body || "Новое сообщение в чате",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: payload.url || "/assistant" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/assistant";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            await client.navigate(target);
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});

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
    return;
  }

  if (event.request.method === "GET" && isCacheableAsset(url)) {
    event.respondWith(cacheFirst(event.request));
  }
});
