function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export type BrowserPushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushSetup = {
  publicKey: string;
  registration: ServiceWorkerRegistration;
};

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIosNonStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (ua.includes("Macintosh") && window.navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (window.navigator as { standalone?: boolean }).standalone === true;
  return !standalone;
}

export function getPushPermission(): NotificationPermission | null {
  if (typeof window === "undefined" || !("Notification" in window)) return null;
  return Notification.permission;
}

export async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Service worker недоступен");
  }
  let registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) {
    registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  }
  if (!registration.active) {
    // На iOS PWA ready иногда не резолвится после первой регистрации — ограничиваем ожидание.
    await Promise.race([
      navigator.serviceWorker.ready.then(() => undefined),
      new Promise<void>((resolve) => window.setTimeout(resolve, 15000)),
    ]);
  }
  return registration;
}

let cachedSetup: PushSetup | null = null;
let setupPromise: Promise<PushSetup> | null = null;

/**
 * Заранее получает VAPID-ключ и готовую регистрацию SW.
 * На Safari (macOS/iOS) pushManager.subscribe() должен вызываться из жеста
 * пользователя без сетевых await перед ним, поэтому ключ и SW прогреваем заранее.
 */
export async function warmPushSetup(
  fetchVapidKey: () => Promise<string>
): Promise<PushSetup | null> {
  if (!isWebPushSupported()) return null;
  if (cachedSetup) return cachedSetup;
  if (!setupPromise) {
    setupPromise = (async () => {
      const [publicKey, registration] = await Promise.all([
        fetchVapidKey(),
        getPushRegistration(),
      ]);
      cachedSetup = { publicKey, registration };
      return cachedSetup;
    })().finally(() => {
      setupPromise = null;
    });
  }
  return setupPromise;
}

export function getCachedPushSetup(): PushSetup | null {
  return cachedSetup;
}

function applicationServerKeyMatches(
  subscription: PushSubscription,
  publicKey: string
): boolean {
  try {
    const current = subscription.options?.applicationServerKey as
      | ArrayBuffer
      | ArrayBufferView
      | null
      | undefined;
    if (!current) return true;
    const currentBytes =
      current instanceof ArrayBuffer
        ? new Uint8Array(current)
        : new Uint8Array(current.buffer, current.byteOffset, current.byteLength);
    const expected = urlBase64ToUint8Array(publicKey);
    if (currentBytes.length !== expected.length) return false;
    for (let i = 0; i < currentBytes.length; i += 1) {
      if (currentBytes[i] !== expected[i]) return false;
    }
    return true;
  } catch {
    return true;
  }
}

function serializeSubscription(subscription: PushSubscription): BrowserPushSubscription {
  let json: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null = null;
  try {
    if (typeof subscription.toJSON === "function") {
      json = subscription.toJSON() as {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
    }
  } catch {
    // Safari может вернуть подписку без полноценного toJSON — ниже fallback на getKey().
  }
  const endpoint = subscription.endpoint || json?.endpoint || "";
  let p256dh = json?.keys?.p256dh || "";
  let auth = json?.keys?.auth || "";
  if ((!p256dh || !auth) && typeof subscription.getKey === "function") {
    try {
      if (!p256dh) {
        const key = subscription.getKey("p256dh");
        if (key) p256dh = arrayBufferToBase64Url(key);
      }
      if (!auth) {
        const key = subscription.getKey("auth");
        if (key) auth = arrayBufferToBase64Url(key);
      }
    } catch {
      // ignore
    }
  }
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Не удалось получить ключи push-подписки");
  }
  return { endpoint, p256dh, auth };
}

export async function getLocalPushSubscription(): Promise<BrowserPushSubscription | null> {
  if (!isWebPushSupported()) return null;
  const registration = await getPushRegistration();
  const existing = await registration.pushManager.getSubscription();
  if (!existing) return null;
  try {
    return serializeSubscription(existing);
  } catch {
    return null;
  }
}

/**
 * Важно: на Safari/iOS вызывать синхронно из обработчика клика/тапа,
 * до любых сетевых await — иначе Safari не показывает запрос разрешения
 * и отклоняет subscribe() с NotAllowedError. subscribe() сам запрашивает
 * разрешение (Chrome, Firefox, Safari).
 */
export function subscribeBrowserPush(setup: PushSetup): Promise<BrowserPushSubscription> {
  if (typeof Notification !== "undefined" && Notification.permission === "denied") {
    return Promise.reject(
      new Error("Уведомления запрещены в настройках браузера или системы")
    );
  }
  return (async () => {
    let subscription = await setup.registration.pushManager.getSubscription();
    if (subscription && !applicationServerKeyMatches(subscription, setup.publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription) {
      subscription = await setup.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(setup.publicKey),
      });
    }
    return serializeSubscription(subscription);
  })();
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  return endpoint;
}
