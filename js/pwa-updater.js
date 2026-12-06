/**
 * 217 午餐訂購系統 v3.2.0 - PWA 即時更新偵測與安裝引導模組 (js/pwa-updater.js)
 * 相容既有 sw.js，不刪除或破壞原有離線快取與安裝能力。
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  let _registration = null;
  let _deferredInstallPrompt = null;
  let _reloading = false;
  let _checkIntervalId = null;

  function isStandaloneMode() {
    return (
      (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) ||
      global.navigator.standalone === true
    );
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !global.MSStream;
  }

  /* =========================================================================
   * 1. 輕量「系統已有新版本」更新提示列
   * ========================================================================= */
  function showUpdateBanner(waitingWorker) {
    if (!waitingWorker || !document.body) return;
    if (document.getElementById('l217-pwa-update-banner')) return;

    const bar = document.createElement('div');
    bar.id = 'l217-pwa-update-banner';
    bar.setAttribute('role', 'status');
    bar.style.cssText = [
      'position:fixed', 'bottom:18px', 'left:50%', 'transform:translateX(-50%)',
      'z-index:10060', 'width:min(94vw,440px)',
      'background:#0f172a', 'color:#f8fafc',
      'padding:12px 14px', 'border-radius:14px',
      'box-shadow:0 14px 34px rgba(15,23,42,0.32)',
      'display:flex', 'align-items:center', 'justify-content:space-between', 'gap:12px'
    ].join(';');

    bar.innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
        '<span style="font-size:18px;flex-shrink:0;">✨</span>' +
        '<div style="font-size:13px;line-height:1.4;">' +
          '<div style="font-weight:700;">系統已有新版本就緒</div>' +
          '<div style="color:#cbd5e1;font-size:12px;">點此立即更新，無需清除資料或重裝捷徑</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
        '<button type="button" class="l217-pwa-btn-later" style="background:transparent;border:none;color:#94a3b8;font-size:12px;padding:6px 8px;cursor:pointer;">稍後</button>' +
        '<button type="button" class="l217-pwa-btn-apply" style="background:#38bdf8;color:#0f172a;border:none;border-radius:10px;padding:8px 12px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;">立即更新</button>' +
      '</div>';

    bar.querySelector('.l217-pwa-btn-later').addEventListener('click', function () {
      bar.remove();
    });

    const applyBtn = bar.querySelector('.l217-pwa-btn-apply');
    applyBtn.addEventListener('click', function () {
      applyBtn.disabled = true;
      applyBtn.textContent = '更新中...';
      try {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } catch (err) {
        console.warn('[Lunch217.PWA] postMessage failed, reloading directly:', err);
        global.location.reload();
      }
      // 保底：若 2.5 秒內未觸發 controllerchange，強制重新整理
      global.setTimeout(function () {
        if (!_reloading) {
          _reloading = true;
          global.location.reload();
        }
      }, 2500);
    });

    document.body.appendChild(bar);
  }

  function monitorRegistration(reg) {
    if (!reg) return;
    _registration = reg;

    // 已有等待中的新版本
    if (reg.waiting && navigator.serviceWorker.controller) {
      showUpdateBanner(reg.waiting);
    }

    // 偵測到新安裝的 Service Worker
    reg.addEventListener('updatefound', function () {
      const newWorker = reg.installing;
      if (!newWorker) return;
      newWorker.addEventListener('statechange', function () {
        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(newWorker);
          if (Lunch217.Events) {
            Lunch217.Events.emit('pwa:update-available', { worker: newWorker });
          }
        }
      });
    });
  }

  /* =========================================================================
   * 2. 公開 API：初始化偵測、手動檢查、清快取救援、安裝引導
   * ========================================================================= */
  Lunch217.PWA = {
    isStandalone: isStandaloneMode,

    init: function (options) {
      const opts = Object.assign({
        swPath: './sw.js',
        pollIntervalMs: 15 * 60 * 1000 // 每 15 分鐘背景檢查一次
      }, options || {});

      // 捕捉 Android Chrome / Edge 原生安裝事件
      global.addEventListener('beforeinstallprompt', function (e) {
        e.preventDefault();
        _deferredInstallPrompt = e;
        if (Lunch217.Events) {
          Lunch217.Events.emit('pwa:installable', { available: true });
        }
      });

      if (!('serviceWorker' in navigator)) return;

      // 新版 Service Worker 接管後自動重新載入一次
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (_reloading) return;
        _reloading = true;
        global.location.reload();
      });

      // 取得既有註冊，若尚未註冊則協助註冊 sw.js
      navigator.serviceWorker.getRegistration().then(function (existingReg) {
        if (existingReg) {
          monitorRegistration(existingReg);
          existingReg.update().catch(function () {});
        } else if (opts.autoRegister !== false) {
          navigator.serviceWorker.register(opts.swPath)
            .then(monitorRegistration)
            .catch(function (err) {
              console.warn('[Lunch217.PWA] SW register skipped/failed:', err);
            });
        }
      });

      // 切回分頁或 PWA 視窗時主動檢查更新
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
          Lunch217.PWA.checkForUpdate(false);
        }
      });

      // 定期背景檢查
      if (_checkIntervalId) global.clearInterval(_checkIntervalId);
      _checkIntervalId = global.setInterval(function () {
        Lunch217.PWA.checkForUpdate(false);
      }, opts.pollIntervalMs);
    },

    /**
     * 主動檢查是否有新版本
     */
    checkForUpdate: async function (notifyIfLatest) {
      if (!('serviceWorker' in navigator)) {
        if (notifyIfLatest && Lunch217.UI) {
          Lunch217.UI.toast('此瀏覽器不支援背景更新檢查', 'info');
        }
        return false;
      }
      try {
        const reg = _registration || (await navigator.serviceWorker.getRegistration());
        if (!reg) return false;
        _registration = reg;
        await reg.update();
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg.waiting);
          return true;
        }
        if (notifyIfLatest && Lunch217.UI) {
          Lunch217.UI.toast('目前已經是最新版本 (v' + (Lunch217.Version || '3.2.0') + ')', 'success');
        }
        return false;
      } catch (err) {
        console.warn('[Lunch217.PWA] checkForUpdate failed:', err);
        return false;
      }
    },

    /**
     * 一鍵清除本機快取並強制重新載入（畫面卡住時的救援按鈕）
     */
    forceClearCacheAndReload: async function () {
      const confirmed = Lunch217.Guard
        ? (await Lunch217.Guard.confirmAction({
            title: '清除本機快取並重新載入',
            message: '這會清除舊版網頁快取並重新讀取最新程式，不會刪除雲端訂單或您的座號設定。確定繼續嗎？',
            confirmText: '立即清除並重載',
            cancelText: '取消'
          })).confirmed
        : global.confirm('確定要清除本機快取並重新載入最新系統嗎？');

      if (!confirmed) return;

      try {
        if ('caches' in global) {
          const keys = await global.caches.keys();
          await Promise.all(keys.map(function (k) { return global.caches.delete(k); }));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(function (r) { return r.unregister(); }));
        }
      } catch (err) {
        console.warn('[Lunch217.PWA] cache clear partial error:', err);
      }

      const url = new URL(global.location.href);
      url.searchParams.set('_refresh', String(Date.now()));
      global.location.replace(url.toString());
    },

    /**
     * 開啟 PWA 安裝引導視窗（針對尚未加入主畫面的 iPhone / Android 使用者）
     */
    openInstallGuide: async function () {
      if (isStandaloneMode()) {
        if (Lunch217.UI) Lunch217.UI.toast('您已經是從主畫面 App 模式開啟囉！', 'success');
        return;
      }

      // 若 Android Chrome 支援原生一鍵安裝彈窗，優先觸發
      if (_deferredInstallPrompt) {
        try {
          _deferredInstallPrompt.prompt();
          const choice = await _deferredInstallPrompt.userChoice;
          _deferredInstallPrompt = null;
          if (choice && choice.outcome === 'accepted' && Lunch217.UI) {
            Lunch217.UI.toast('正在加入主畫面...', 'success');
          }
          return;
        } catch (_) {}
      }

      const stepsHtml = isIOS()
        ? '<ol style="margin:8px 0 0;padding-left:20px;line-height:1.7;color:#334155;font-size:14px;">' +
            '<li>請使用 <strong>Safari 瀏覽器</strong>開啟本站。</li>' +
            '<li>點擊畫面下方工具列的「<strong>分享</strong>」圖示（方框加向上箭頭）。</li>' +
            '<li>往下滑選擇「<strong>加入主畫面</strong>」，再點右上角「<strong>新增</strong>」即可完成！</li>' +
          '</ol>'
        : '<ol style="margin:8px 0 0;padding-left:20px;line-height:1.7;color:#334155;font-size:14px;">' +
            '<li>點擊瀏覽器右上角的「<strong>⋮ 選單</strong>」圖示。</li>' +
            '<li>選擇「<strong>安裝應用程式</strong>」或「<strong>加到主畫面</strong>」。</li>' +
            '<li>點擊確認後，桌面就會出現 217 午餐訂購系統捷徑！</li>' +
          '</ol>';

      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:10055;background:rgba(15,23,42,0.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;';
      overlay.innerHTML =
        '<div style="width:100%;max-width:400px;background:#fff;color:#0f172a;border-radius:16px;padding:20px;box-shadow:0 20px 45px rgba(0,0,0,0.24);">' +
          '<h3 style="margin:0 0 6px;font-size:17px;font-weight:700;">將系統加入手機／平板主畫面</h3>' +
          '<p style="margin:0 0 10px;font-size:13px;color:#64748b;">像 App 一樣全螢幕快速點餐，並支援即時更新通知。</p>' +
          stepsHtml +
          '<div style="margin-top:16px;text-align:right;">' +
            '<button type="button" class="l217-install-close" style="padding:9px 18px;border-radius:10px;border:none;background:#0f172a;color:#fff;font-weight:600;cursor:pointer;">我知道了</button>' +
          '</div>' +
        '</div>';

      function close() {
        if (Lunch217.UI) Lunch217.UI.lockBodyScroll(false);
        overlay.remove();
      }
      overlay.querySelector('.l217-install-close').addEventListener('click', close);
      if (Lunch217.UI) {
        Lunch217.UI.bindModalDismiss(overlay, close);
        Lunch217.UI.lockBodyScroll(true);
      }
      document.body.appendChild(overlay);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      Lunch217.PWA.init();
    });
  } else {
    Lunch217.PWA.init();
  }
})(window);
