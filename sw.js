// ==========================================================================
// 217 午餐訂購系統 v3.1.0 - Service Worker (Network-First + 安全離線回退)
// ==========================================================================

const CACHE_NAME = "lunch-217-shell-v3.1.0";
const SHELL_ASSETS = [
    "./shared.css",
    "./shared-ui.js",
    "./manifest-order.json",
    "./manifest-admin.json"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) =>
                Promise.all(
                    SHELL_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
                )
            )
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key !== CACHE_NAME)
                        .map((key) => caches.delete(key))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});

self.addEventListener("fetch", (event) => {
    const req = event.request;

    // 1. 只處理 GET 請求，並避開 DevTools 的 only-if-cached 跨來源衝突
    if (req.method !== "GET") return;
    if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

    let url;
    try {
        url = new URL(req.url);
    } catch {
        return;
    }

    // 2. 非 http/https、跨來源、Firebase 與第三方 CDN 皆不經快取
    if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.origin !== self.location.origin ||
        url.hostname.includes("firebase") ||
        url.hostname.includes("googleapis") ||
        url.hostname.includes("gstatic") ||
        url.hostname.includes("jsdelivr")
    ) {
        return;
    }

    // 3. 同源靜態檔案採用 Network-First：有網路一律抓最新版，斷網才退回快取
    event.respondWith(
        fetch(req)
            .then((networkRes) => {
                if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
                    const copy = networkRes.clone();
                    event.waitUntil(
                        caches.open(CACHE_NAME)
                            .then((cache) => cache.put(req, copy))
                            .catch(() => {})
                    );
                }
                return networkRes;
            })
            .catch(() =>
                caches.match(req).then((cachedRes) => {
                    if (cachedRes) return cachedRes;
                    return new Response("目前處於離線狀態，無法載入此資源。", {
                        status: 503,
                        statusText: "Service Unavailable",
                        headers: { "Content-Type": "text/plain; charset=utf-8" }
                    });
                })
            )
    );
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const rawTarget = (event.notification.data && event.notification.data.url) || "./order.html";
    const resolvedUrl = new URL(rawTarget, self.registration.scope).href;

    event.waitUntil(
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
            for (const client of clients) {
                if (client.url.includes("order.html") && "focus" in client) {
                    return client.focus();
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(resolvedUrl);
            }
            return undefined;
        })
    );
});
