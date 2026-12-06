/**
 * 217 午餐訂購系統 v3.2.0 - Service Worker (sw.js)
 * 功能：分層快取（HTML 網路優先、靜態檔快取優先並背景更新）、繞過 Firebase 即時資料、
 *      配合 js/pwa-updater.js 實現免清資料一鍵更新，並保留推播通知點擊導向。
 */
const CACHE_VERSION = 'lunch217-v3.2.0';
const STATIC_CACHE = CACHE_VERSION + '-static';
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';

// 預先快取的核心靜態資源（皆為 v3.2.0 正式版檔案）
const PRECACHE_ASSETS = [
  './order.html',
  './admin.html',
  './manifest-order.json',
  './manifest-admin.json',
  './css/v320-layout-ui.css',
  './js/core-utils.js',
  './js/pwa-updater.js',
  './js/network-state.js',
  './js/theme-scheduler.js',
  './js/menu-discovery.js',
  './js/customize-checkout.js',
  './js/personal-account.js',
  './js/community-about.js',
  './js/admin-war-room.js',
  './js/admin-finance.js',
  './js/admin-schedule.js'
];

// 動態資料與外部 API 網域（絕不快取，確保即時訂單與 Firebase 同步不吃舊資料）
const BYPASS_HOST_PATTERNS = [
  /firebaseio\.com$/i,
  /firebasedatabase\.app$/i,
  /googleapis\.com$/i,
  /gstatic\.com$/i,
  /cloudfunctions\.net$/i
];

function shouldBypassCache(url) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  if (BYPASS_HOST_PATTERNS.some(function (re) { return re.test(url.hostname); })) return true;
  return false;
}

/* =========================================================================
 * 1. Install：預先快取核心檔案（不自動 skipWaiting，交由使用者點擊更新條觸發）
 * ========================================================================= */
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(function (cache) {
      // 逐一快取並容忍單檔遺漏，避免因個別路徑差異導致整個 SW 安裝失敗
      return Promise.all(
        PRECACHE_ASSETS.map(function (assetUrl) {
          return cache.add(new Request(assetUrl, { cache: 'reload' })).catch(function (err) {
            console.warn('[SW v3.2.0] precache skipped:', assetUrl, err);
          });
        })
      );
    })
  );
});

/* =========================================================================
 * 2. Activate：自動清除所有舊版快取，接管頁面
 * ========================================================================= */
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== STATIC_CACHE && key !== RUNTIME_CACHE) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

/* =========================================================================
 * 3. Message：接收 js/pwa-updater.js 送出的 SKIP_WAITING 指令立即啟用新版
 * ========================================================================= */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* =========================================================================
 * 4. Fetch：分層快取策略
 *    - 非 GET 或 Firebase/外部即時 API：直接走網路
 *    - HTML 頁面（navigation）：網路優先（Network-First），離線時回退快取
 *    - CSS / JS / 圖片 / 字型：快取優先並背景更新（Stale-While-Revalidate）
 * ========================================================================= */
self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (shouldBypassCache(url)) return;

  const isNavigation = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').indexOf('text/html') !== -1;

  if (isNavigation) {
    event.respondWith(
      fetch(req)
        .then(function (networkRes) {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(RUNTIME_CACHE).then(function (cache) {
              cache.put(req, clone);
            });
          }
          return networkRes;
        })
        .catch(function () {
          return caches.match(req).then(function (cached) {
            return cached || caches.match('./order.html');
          });
        })
    );
    return;
  }

  // 同網域靜態資源：先回應快取加速首屏，同時背景抓最新版寫回快取
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(function (cachedRes) {
        const networkPromise = fetch(req)
          .then(function (networkRes) {
            if (networkRes && networkRes.ok) {
              const clone = networkRes.clone();
              caches.open(RUNTIME_CACHE).then(function (cache) {
                cache.put(req, clone);
              });
            }
            return networkRes;
          })
          .catch(function () {
            return cachedRes;
          });

        return cachedRes || networkPromise;
      })
    );
  }
});

/* =========================================================================
 * 5. Push / Notification Click：保留推播顯示與點擊回站行為
 *    （支援後台全清訂單推播與未訂餐／催繳通知）
 * ========================================================================= */
self.addEventListener('push', function (event) {
  if (!event.data) return;
  let data = {};
  try {
    data = event.data.json();
  } catch (_) {
    data = { title: '217 午餐訂購系統', body: event.data.text() };
  }

  const title = data.title || (data.notification && data.notification.title) || '217 午餐通知';
  const body = data.body || (data.notification && data.notification.body) || '';
  const targetUrl = (data.data && data.data.url) || data.url || './order.html';

  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: data.icon || './icons/icon-192.png',
      badge: data.badge || './icons/icon-192.png',
      tag: data.tag || 'lunch217-notice',
      renotify: true,
      data: { url: targetUrl }
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './order.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url.indexOf(targetUrl.replace('./', '')) !== -1 && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return null;
    })
  );
});
