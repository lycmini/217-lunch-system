// ==========================================================================
// 217 午餐訂購系統 v3.1.0 - Service Worker (Network-First + 通知點擊跳轉)
// ==========================================================================

const CACHE_NAME = "lunch-217-shell-v3.1.0";
const SHELL_ASSETS = [
    "./shared.css",
    "./shared-ui.js",
    "./manifest-order.json",
    "./manifest-admin.json"
];

self.addEventListener("install", (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.map((key) => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                    return null;
                })
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);

    // Firebase 與第三方 API 絕對不經過快取，確保菜單與訂單 100% 即時
    if (
        url.origin !== self.location.origin ||
        url.hostname.includes("firebase") ||
        url.hostname.includes("googleapis") ||
        url.hostname.includes("gstatic") ||
        url.hostname.includes("jsdelivr")
    ) {
        return;
    }

    // 同源靜態檔案採用 Network-First：有網路一律抓最新版，斷網才退回快取
    event.respondWith(
        fetch(req, { cache: "no-cache" })
            .then((networkRes) => {
                if (networkRes && networkRes.status === 200) {
                    const copy = networkRes.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return networkRes;
            })
            .catch(() => caches.match(req))
    );
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const targetUrl = (event.notification.data && event.notification.data.url) || "./order.html";
    event.waitUntil(
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
            for (const client of clients) {
                if (client.url.includes("order.html") && "focus" in client) {
                    return client.focus();
                }
            }
            if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
        })
    );
});
