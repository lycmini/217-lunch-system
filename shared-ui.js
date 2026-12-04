// ==========================================================================
// 217 午餐訂購系統 v3.0.0 - 共用核心、資安防護與 PWA 引擎 (shared-ui.js)
// ==========================================================================

export const APP_VERSION = "v3.0.0";

export const FIREBASE_CONFIG = {
    apiKey: "AIzaSyAQ3nCfS7eNB_hRQ2AQVBFARPn2YeJXl3c",
    authDomain: "lunch-system-cc413.firebaseapp.com",
    projectId: "lunch-system-cc413",
    storageBucket: "lunch-system-cc413.firebasestorage.app",
    messagingSenderId: "620598610406",
    appId: "1:620598610406:web:bd5e7db2b568c48d1d2e27"
};

export const STUDENT_IDS = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 99
];

// ==========================================================================
// 1. 資安與輸入防護工具（防 XSS、輸入修剪、防連點）
// ==========================================================================

export function escapeHTML(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export function sanitizeInput(value, maxLen = 200) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .trim()
        .slice(0, maxLen);
}

export function ceilPrice(value) {
    const n = parseFloat(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.ceil(n);
}

export function formatStudentLabel(id) {
    if (id === "Admin") return "Admin";
    return parseInt(id, 10) === 99 ? "teacher" : `${parseInt(id, 10)} 號`;
}

export function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function getTomorrowStr() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatTimeNow() {
    return new Date().toLocaleString("zh-TW", { hour12: false });
}

// 防止連點與斷網誤送
export async function withLoadingLock(btn, asyncFn, loadingText = "處理中...", requireOnline = true) {
    if (requireOnline && !navigator.onLine) {
        showToast("目前處於離線狀態，請待網路恢復後再試", "error");
        return;
    }
    if (btn && btn.disabled) return;

    const originalHtml = btn ? btn.innerHTML : "";
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="material-symbols-outlined">sync</span> ${escapeHTML(loadingText)}`;
    }
    try {
        return await asyncFn();
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalHtml;
        }
    }
}

// ==========================================================================
// 2. 登入防暴力猜測冷卻機制（5 次失敗鎖定 60 秒）
// ==========================================================================

export class LoginGuard {
    constructor(scope = "frontend", maxAttempts = 5, lockSeconds = 60) {
        this.storageKey = `loginGuard_217_${scope}`;
        this.maxAttempts = maxAttempts;
        this.lockSeconds = lockSeconds;
        this._timer = null;
    }

    _read() {
        try {
            const raw = localStorage.getItem(this.storageKey);
            return raw ? JSON.parse(raw) : { fails: 0, lockUntil: 0 };
        } catch {
            return { fails: 0, lockUntil: 0 };
        }
    }

    _write(state) {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(state));
        } catch {
            // 忽略私密瀏覽限制
        }
    }

    getRemainingSeconds() {
        const state = this._read();
        const diff = Math.ceil((state.lockUntil - Date.now()) / 1000);
        return diff > 0 ? diff : 0;
    }

    isLocked() {
        return this.getRemainingSeconds() > 0;
    }

    recordFailure() {
        const state = this._read();
        state.fails = (state.fails || 0) + 1;
        let lockedNow = false;
        if (state.fails >= this.maxAttempts) {
            state.lockUntil = Date.now() + this.lockSeconds * 1000;
            state.fails = 0;
            lockedNow = true;
        }
        this._write(state);
        return {
            lockedNow,
            remainingAttempts: Math.max(0, this.maxAttempts - state.fails),
            lockSeconds: this.lockSeconds
        };
    }

    reset() {
        this._write({ fails: 0, lockUntil: 0 });
    }

    bindUI(lockBoxEl, submitBtnEl) {
        if (!lockBoxEl || !submitBtnEl) return;
        const update = () => {
            const sec = this.getRemainingSeconds();
            if (sec > 0) {
                lockBoxEl.classList.add("active");
                lockBoxEl.innerHTML = `🔒 嘗試次數過多，系統已暫時鎖定登入<br>請於 <strong>${sec}</strong> 秒後再試`;
                submitBtnEl.disabled = true;
            } else {
                lockBoxEl.classList.remove("active");
                lockBoxEl.innerHTML = "";
                submitBtnEl.disabled = false;
                if (this._timer) {
                    clearInterval(this._timer);
                    this._timer = null;
                }
            }
        };
        update();
        if (this.getRemainingSeconds() > 0 && !this._timer) {
            this._timer = setInterval(update, 1000);
        }
    }
}

// ==========================================================================
// 3. 極簡 Toast 提示與背景主題管理器
// ==========================================================================

export function showToast(message, type = "info", duration = 2600) {
    let container = document.getElementById("toastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        document.body.appendChild(container);
    }
    const item = document.createElement("div");
    item.className = `toast-item ${type}`;
    const icon = type === "success" ? "check_circle" : type === "error" ? "error" : type === "warning" ? "warning" : "info";
    item.innerHTML = `<span class="material-symbols-outlined" style="font-size:18px;margin:0;">${icon}</span><span>${escapeHTML(message)}</span>`;
    container.appendChild(item);

    setTimeout(() => {
        item.style.opacity = "0";
        item.style.transform = "translateY(6px)";
        item.style.transition = "opacity 0.2s, transform 0.2s";
        setTimeout(() => item.remove(), 220);
    }, duration);
}

export function initBackgroundTheme(defaultTheme = "bg-theme-4") {
    const saved = localStorage.getItem("bgTheme_217") || defaultTheme;
    document.body.className = saved;
    ensureBgSelectorModal();
}

export function changeBg(themeClass) {
    document.body.className = themeClass;
    localStorage.setItem("bgTheme_217", themeClass);
    showToast("已套用背景主題", "success", 1600);
}

export function showBgSelector() {
    ensureBgSelectorModal();
    const modal = document.getElementById("bgSelectorModal");
    if (modal) modal.classList.add("active");
}

export function closeBgSelector() {
    const modal = document.getElementById("bgSelectorModal");
    if (modal) modal.classList.remove("active");
}

function ensureBgSelectorModal() {
    if (document.getElementById("bgSelectorModal")) return;
    const modal = document.createElement("div");
    modal.id = "bgSelectorModal";
    modal.className = "modal-backdrop";
    modal.innerHTML = `
        <div class="modal-card" style="max-width:400px;">
            <h2><span class="material-symbols-outlined">palette</span> 個性化背景選擇</h2>
            <div class="bg-swatch-grid">
                <div class="bg-swatch" onclick="changeBg('bg-theme-1')" title="雲霧淡紫" style="background:linear-gradient(135deg,#e3eeff 0%,#f3e7ff 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-2')" title="極簡純灰" style="background:linear-gradient(135deg,#fbfbfc 0%,#eceef1 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-3')" title="晴空微藍" style="background:linear-gradient(135deg,#e5d0fc 0%,#a5cffc 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-4')" title="冷霧銀灰" style="background:linear-gradient(135deg,#f6f8fb 0%,#d3dce8 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-5')" title="青草微綠" style="background:linear-gradient(135deg,#edf7ee 0%,#d2ebd4 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-6')" title="暖陽米橘" style="background:linear-gradient(135deg,#fff6ea 0%,#ffe4c2 100%);"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-7')" title="極簡小網格" style="background-color:#f8f9fa;background-image:linear-gradient(#e6e6eb 1px,transparent 1px),linear-gradient(90deg,#e6e6eb 1px,transparent 1px);background-size:14px 14px;"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-8')" title="文青點陣" style="background-color:#fff;background-image:radial-gradient(#d2d2d7 1.4px,transparent 1.4px);background-size:14px 14px;"></div>
                <div class="bg-swatch" onclick="changeBg('bg-theme-9')" title="藍曬格線" style="background-color:#f2f5f9;background-image:linear-gradient(#d5e4f5 1px,transparent 1px),linear-gradient(90deg,#d5e4f5 1px,transparent 1px);background-size:18px 18px;"></div>
            </div>
            <button class="btn btn-secondary btn-full" style="margin-top:22px;" onclick="closeBgSelector()">完成並關閉</button>
        </div>
    `;
    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeBgSelector();
    });
    document.body.appendChild(modal);
}

// ==========================================================================
// 4. PWA 完備對應措施（Service Worker、離線偵測、iOS PNG 圖示、安裝引導）
// ==========================================================================

let deferredInstallPrompt = null;

function generateAppleTouchIcon(appType) {
    try {
        const canvas = document.createElement("canvas");
        canvas.width = 180;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        ctx.fillStyle = "#111113";
        ctx.fillRect(0, 0, 180, 180);

        ctx.strokeStyle = "rgba(255,255,255,0.16)";
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, 160, 160);

        ctx.fillStyle = "#ffffff";
        ctx.font = "800 58px Inter, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("217", 90, 78);

        ctx.fillStyle = appType === "admin" ? "#ffd43b" : "#a5d8ff";
        ctx.font = "700 24px 'Noto Sans TC', sans-serif";
        ctx.fillText(appType === "admin" ? "後台管理" : "午餐點餐", 90, 132);

        const pngUrl = canvas.toDataURL("image/png");
        let link = document.querySelector("link[rel='apple-touch-icon']");
        if (!link) {
            link = document.createElement("link");
            link.rel = "apple-touch-icon";
            document.head.appendChild(link);
        }
        link.href = pngUrl;
    } catch {
        // 忽略不支援 canvas 的環境
    }
}

function setupOfflineBanner() {
    let banner = document.getElementById("offlineBanner");
    if (!banner) {
        banner = document.createElement("div");
        banner.id = "offlineBanner";
        banner.innerHTML = `<span class="material-symbols-outlined" style="font-size:18px;margin:0;">wifi_off</span> 目前處於離線狀態，恢復連線後將自動同步最新資料`;
        document.body.prepend(banner);
    }
    const syncOnlineStatus = () => {
        if (navigator.onLine) {
            banner.classList.remove("active");
        } else {
            banner.classList.add("active");
        }
    };
    window.addEventListener("online", () => {
        syncOnlineStatus();
        showToast("網路已恢復連線", "success");
    });
    window.addEventListener("offline", syncOnlineStatus);
    syncOnlineStatus();
}

function isRunningStandalone() {
    return (
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true
    );
}

function setupPwaInstallGuide(appType) {
    if (isRunningStandalone()) return;
    const dismissKey = `pwaDismissed_217_${appType}`;
    const dismissedAt = parseInt(localStorage.getItem(dismissKey) || "0", 10);
    // 若使用者關閉提示，7 天內不再打擾
    if (Date.now() - dismissedAt < 7 * 24 * 60 * 60 * 1000) return;

    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    const label = appType === "admin" ? "217午餐後台" : "217午餐點餐";

    const renderBanner = (mode) => {
        const banner = document.getElementById("pwaInstallBanner");
        if (!banner) return;
        if (mode === "ios") {
            banner.innerHTML = `
                <div>
                    <strong>📱 將「${label}」加入主畫面</strong><br>
                    <span style="opacity:0.85;">點選 Safari 下方分享按鈕 <strong>⎋</strong> → 選擇「<strong>加入主畫面</strong>」即可像 App 使用</span>
                </div>
                <div class="pwa-banner-actions">
                    <button class="pwa-close-btn" onclick="dismissPwaBanner('${appType}')" aria-label="關閉"><span class="material-symbols-outlined" style="margin:0;">close</span></button>
                </div>
            `;
            banner.classList.add("active");
        } else if (mode === "android") {
            banner.innerHTML = `
                <div>
                    <strong>📱 安裝「${label}」桌面 App</strong><br>
                    <span style="opacity:0.85;">一鍵加入手機桌面，全螢幕開啟免找網址</span>
                </div>
                <div class="pwa-banner-actions">
                    <button class="pwa-install-btn" onclick="installPwaNow()">安裝</button>
                    <button class="pwa-close-btn" onclick="dismissPwaBanner('${appType}')" aria-label="關閉"><span class="material-symbols-outlined" style="margin:0;">close</span></button>
                </div>
            `;
            banner.classList.add("active");
        }
    };

    if (isIOS) {
        renderBanner("ios");
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        renderBanner("android");
    });

    window.addEventListener("appinstalled", () => {
        const banner = document.getElementById("pwaInstallBanner");
        if (banner) banner.classList.remove("active");
        deferredInstallPrompt = null;
        showToast(`「${label}」已成功安裝到桌面！`, "success");
    });
}

export function initPWA(appType = "order") {
    generateAppleTouchIcon(appType);
    setupOfflineBanner();
    setupPwaInstallGuide(appType);

    if ("serviceWorker" in navigator) {
        window.addEventListener("load", async () => {
            try {
                const reg = await navigator.serviceWorker.register("./sw.js");
                reg.addEventListener("updatefound", () => {
                    const newWorker = reg.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener("statechange", () => {
                        if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                            newWorker.postMessage({ type: "SKIP_WAITING" });
                            showToast("偵測到新版系統，已為您背景同步！", "info", 3200);
                        }
                    });
                });
            } catch (err) {
                console.warn("Service Worker 註冊略過：", err);
            }
        });
    }
}

export function triggerAppSync() {
    if (!navigator.onLine) {
        showToast("目前無網路連線，無法同步", "error");
        return;
    }
    showToast("正在同步最新資料...", "info", 1200);
    setTimeout(() => location.reload(), 250);
}

// 掛載給 HTML inline onclick 使用
window.changeBg = changeBg;
window.showBgSelector = showBgSelector;
window.closeBgSelector = closeBgSelector;
window.triggerAppSync = triggerAppSync;

window.dismissPwaBanner = function (appType) {
    localStorage.setItem(`pwaDismissed_217_${appType}`, String(Date.now()));
    const banner = document.getElementById("pwaInstallBanner");
    if (banner) banner.classList.remove("active");
};

window.installPwaNow = async function () {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    const banner = document.getElementById("pwaInstallBanner");
    if (banner) banner.classList.remove("active");
};
