// ==========================================================================
// 217 午餐訂購系統 v3.0.0 - Service Worker (Network-First 防舊資料快取)
// ==========================================================================

const CACHE_NAME = "lunch-217-shell-v3.0.0";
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

    // 1. 只處理 GET 請求
    if (req.method !== "GET") return;

    const url = new URL(req.url);

    // 2. Firebase 與第三方 API 絕對不經過快取，確保菜單與訂單 100% 即時
    if (
        url.origin !== self.location.origin ||
        url.hostname.includes("firebase") ||
        url.hostname.includes("googleapis") ||
        url.hostname.includes("gstatic")
    ) {
        return;
    }

    // 3. 同源靜態檔案採用 Network-First：有網路一律抓最新版，斷網才退回快取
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
