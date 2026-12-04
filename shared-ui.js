// ==========================================================================
// 217 午餐訂購系統 v3.1.0 - 共用核心、資安防護、風格主題、通知與圖表引擎
// ==========================================================================

export const APP_VERSION = "v3.1.0";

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

export const STYLE_THEMES = [
    { id: "minimal", name: "極簡精品", desc: "經典墨黑留白（預設）" },
    { id: "warm", name: "暖陽手作", desc: "溫潤米白與焦糖陶土" },
    { id: "mint", name: "青檸清爽", desc: "淺薄荷綠與沉穩深森" },
    { id: "midnight", name: "深夜靜謐", desc: "深灰藍低反光護眼暗色" }
];

// 16 色高辨識精品色票（圓餅圖多餐廳不撞色）
export const CHART_PALETTE = [
    "#2563eb", "#d97706", "#0d9488", "#e11d48",
    "#7c3aed", "#0284c7", "#ca8a04", "#16a34a",
    "#ea580c", "#4f46e5", "#0891b2", "#c026d3",
    "#65a30d", "#b45309", "#475569", "#db2777"
];

// ==========================================================================
// 1. 資安、輸入防護與日期工具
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

export function addDays(dateStr, delta) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return getTodayStr();
    d.setDate(d.getDate() + parseInt(delta, 10));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatWeekdayZh(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return "";
    return ["週日", "週一", "週二", "週三", "週四", "週五", "週六"][d.getDay()] || "";
}

export function isWeekdayDate(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return false;
    const day = d.getDay();
    return day >= 1 && day <= 5;
}

export function getNowHHMM(dateObj = new Date()) {
    return `${String(dateObj.getHours()).padStart(2, "0")}:${String(dateObj.getMinutes()).padStart(2, "0")}`;
}

export function hhmmToMinutes(hhmm) {
    if (typeof hhmm !== "string" || !/^\d{2}:\d{2}$/.test(hhmm)) return -1;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
}

export function formatTimeNow() {
    return new Date().toLocaleString("zh-TW", { hour12: false });
}

export async function copyTextToClipboard(text) {
    const str = String(text || "");
    if (!str) return false;
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(str);
            return true;
        }
    } catch {}
    try {
        const ta = document.createElement("textarea");
        ta.value = str;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return Boolean(ok);
    } catch {
        return false;
    }
}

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
        } catch {}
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
                lockBoxEl.innerHTML = `嘗試次數過多，系統已暫時鎖定登入<br>請於 <strong>${sec}</strong> 秒後再試`;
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
// 3. Toast、風格主題與背景管理器
// ==========================================================================

export function showToast(message, type = "info", duration = 2500) {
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

export function getStyleTheme() {
    const saved = localStorage.getItem("styleTheme_217") || "minimal";
    return STYLE_THEMES.some((t) => t.id === saved) ? saved : "minimal";
}

export function changeStyleTheme(themeId, silent = false) {
    const valid = STYLE_THEMES.some((t) => t.id === themeId) ? themeId : "minimal";
    document.documentElement.setAttribute("data-style-theme", valid);
    localStorage.setItem("styleTheme_217", valid);
    syncStyleThemeModalUI();
    if (!silent) {
        const meta = STYLE_THEMES.find((t) => t.id === valid);
        showToast(`已切換為「${meta ? meta.name : valid}」風格`, "success", 1600);
    }
}

export function initBackgroundTheme(defaultTheme = "bg-theme-4") {
    const savedBg = localStorage.getItem("bgTheme_217") || defaultTheme;
    document.body.className = savedBg;
    changeStyleTheme(getStyleTheme(), true);
    ensureBgSelectorModal();
}

export function changeBg(themeClass) {
    document.body.className = themeClass;
    localStorage.setItem("bgTheme_217", themeClass);
    showToast("已套用背景紋理", "success", 1500);
}

export function showBgSelector() {
    ensureBgSelectorModal();
    syncStyleThemeModalUI();
    const modal = document.getElementById("bgSelectorModal");
    if (modal) modal.classList.add("active");
}

export function closeBgSelector() {
    const modal = document.getElementById("bgSelectorModal");
    if (modal) modal.classList.remove("active");
}

function syncStyleThemeModalUI() {
    const cur = getStyleTheme();
    document.querySelectorAll("[data-style-pick]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-style-pick") === cur);
    });
}

function ensureBgSelectorModal() {
    if (document.getElementById("bgSelectorModal")) return;
    const modal = document.createElement("div");
    modal.id = "bgSelectorModal";
    modal.className = "modal-backdrop";
    const styleCards = STYLE_THEMES.map((t) => `
        <button type="button" class="style-theme-card" data-style-pick="${t.id}" onclick="changeStyleTheme('${t.id}')">
            <div style="font-weight:700; font-size:13.5px;">${escapeHTML(t.name)}</div>
            <div style="font-size:11.5px; color:var(--ink-muted); margin-top:2px;">${escapeHTML(t.desc)}</div>
        </button>
    `).join("");

    modal.innerHTML = `
        <div class="modal-card" style="max-width:440px;">
            <h2><span class="material-symbols-outlined">palette</span> 介面風格與個性化背景</h2>
            <div style="font-size:13px; font-weight:700; color:var(--ink-soft); margin-bottom:8px;">一、介面風格主題</div>
            <div class="style-theme-grid">${styleCards}</div>
            <div style="font-size:13px; font-weight:700; color:var(--ink-soft); margin-bottom:4px;">二、背景底色與紋理</div>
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
            <button class="btn btn-secondary btn-full" style="margin-top:20px;" onclick="closeBgSelector()">完成並關閉</button>
        </div>
    `;
    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeBgSelector();
    });
    document.body.appendChild(modal);
    syncStyleThemeModalUI();
}

// ==========================================================================
// 4. 數據分析共用演算法（定了幾天排行、四區間花費趨勢、催繳文字）
// ==========================================================================

// 精準統計「定了幾天」（同天重複不灌水，且嚴格過濾誤混入餐點欄的餐廳名稱）
export function computeDaysOrderedRankings(orders = [], knownRestaurantNames = []) {
    const restNameSet = new Set(
        (knownRestaurantNames || []).map((n) => String(n || "").trim()).filter(Boolean)
    );
    const restDaysMap = new Map();
    const dishDaysMap = new Map();
    const dishQtyMap = new Map();

    (orders || []).forEach((o) => {
        if (!o || o.isCancelled || o.isAdjustment) return;
        const dateStr = String(o.date || "").slice(0, 10);
        const restName = String(o.restaurant || "").trim();
        if (!dateStr) return;

        if (restName) {
            restNameSet.add(restName);
            if (!restDaysMap.has(restName)) restDaysMap.set(restName, new Set());
            restDaysMap.get(restName).add(dateStr);
        }

        const mealStr = String(o.meal || "");
        mealStr.split(", ").forEach((rawPart) => {
            const part = rawPart.trim();
            if (!part) return;
            let name = part;
            let qty = 1;
            const match = part.match(/^(.*)\s+x(\d+)$/i);
            if (match) {
                name = match[1].trim();
                qty = parseInt(match[2], 10) || 1;
            }
            // 排除備案前綴 [餐廳名] 或純餐廳名稱
            name = name.replace(/^\[[^\]]+\]\s*/, "").trim();
            if (!name || restNameSet.has(name) || name === restName) return;

            if (!dishDaysMap.has(name)) dishDaysMap.set(name, new Set());
            dishDaysMap.get(name).add(dateStr);
            dishQtyMap.set(name, (dishQtyMap.get(name) || 0) + qty);
        });
    });

    const restaurants = Array.from(restDaysMap.entries())
        .map(([name, set]) => ({ name, days: set.size }))
        .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, "zh-TW"));

    const dishes = Array.from(dishDaysMap.entries())
        .map(([name, set]) => ({ name, days: set.size, totalQty: dishQtyMap.get(name) || set.size }))
        .sort((a, b) => b.days - a.days || b.totalQty - a.totalQty || a.name.localeCompare(b.name, "zh-TW"));

    return { restaurants, dishes };
}

// 花費趨勢多區間統計（1w / 1m / 6m / 1y）
export function buildSpendingTrendData(validOrders = [], rangeKey = "1m") {
    const today = new Date();
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const labels = [];
    const values = [];

    if (rangeKey === "1w" || rangeKey === "1m") {
        const days = rangeKey === "1w" ? 7 : 30;
        const map = new Map();
        validOrders.forEach((o) => {
            const k = String(o.date || "").slice(0, 10);
            if (k) map.set(k, (map.get(k) || 0) + ceilPrice(o.price));
        });
        for (let i = days - 1; i >= 0; i--) {
            const d = new Date(base);
            d.setDate(base.getDate() - i);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
            values.push(map.get(key) || 0);
        }
    } else {
        const months = rangeKey === "6m" ? 6 : 12;
        const map = new Map();
        validOrders.forEach((o) => {
            const k = String(o.date || "").slice(0, 7);
            if (k) map.set(k, (map.get(k) || 0) + ceilPrice(o.price));
        });
        for (let i = months - 1; i >= 0; i--) {
            const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            labels.push(`${d.getMonth() + 1}月`);
            values.push(map.get(key) || 0);
        }
    }

    const totalSpent = values.reduce((s, v) => s + v, 0);
    const activeBuckets = values.filter((v) => v > 0).length;
    const avgSpent = activeBuckets > 0 ? Math.round(totalSpent / activeBuckets) : 0;
    return { labels, values, totalSpent, avgSpent };
}

export function formatUnpaidReminderText({ restaurant = "", dateStr = getTodayStr(), unpaidList = [] }) {
    if (!unpaidList.length) return "";
    const parts = unpaidList.map((u) => {
        const lbl = formatStudentLabel(u.studentId);
        if (u.paid > 0 && u.diff > 0) return `${lbl}（差額 $${u.diff}）`;
        return `${lbl} $${u.diff}`;
    });
    const header = restaurant
        ? `【217 午餐催繳｜${restaurant} ${dateStr}】`
        : `【217 午餐催繳｜${dateStr}】`;
    return `${header}\n尚未繳清（共 ${unpaidList.length} 位）：\n${parts.join("、")}\n請儘快找負責人繳費，謝謝！`;
}

// ==========================================================================
// 5. 未訂餐通知引擎（06:00 ~ 11:00 自訂，預設 10:05）
// ==========================================================================

const NOTIFY_PREF_KEY = "notifyPref_217_v31";
const NOTIFY_LOG_KEY = "notifyLog_217_v31";

export function clampNotifyTime(hhmm) {
    if (typeof hhmm !== "string" || !/^\d{2}:\d{2}$/.test(hhmm)) return "10:05";
    const [hStr, mStr] = hhmm.split(":");
    let h = parseInt(hStr, 10);
    let m = parseInt(mStr, 10);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return "10:05";
    m = Math.max(0, Math.min(59, m));
    if (h < 6) return "06:00";
    if (h > 11 || (h === 11 && m > 0)) return "11:00";
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function getNotifyPreference() {
    try {
        const raw = JSON.parse(localStorage.getItem(NOTIFY_PREF_KEY) || "{}");
        return {
            enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
            time: clampNotifyTime(raw.time || "10:05")
        };
    } catch {
        return { enabled: true, time: "10:05" };
    }
}

export function saveNotifyPreference(partial = {}) {
    const prev = getNotifyPreference();
    const next = {
        enabled: partial.enabled !== undefined ? Boolean(partial.enabled) : prev.enabled,
        time: clampNotifyTime(partial.time !== undefined ? partial.time : prev.time)
    };
    localStorage.setItem(NOTIFY_PREF_KEY, JSON.stringify(next));
    return next;
}

export function hasNotifiedToday(dateStr = getTodayStr()) {
    return (localStorage.getItem(NOTIFY_LOG_KEY) || "") === dateStr;
}

export function markNotifiedToday(dateStr = getTodayStr()) {
    localStorage.setItem(NOTIFY_LOG_KEY, dateStr);
}

export async function requestNotificationPermission() {
    if (!("Notification" in window)) return { supported: false, permission: "unsupported" };
    if (Notification.permission === "granted") return { supported: true, permission: "granted" };
    const perm = await Notification.requestPermission();
    return { supported: true, permission: perm };
}

export async function sendLocalLunchNotification({ title, body, tag = "lunch217-reminder", targetUrl = "./order.html" }) {
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    try {
        if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && typeof reg.showNotification === "function") {
                await reg.showNotification(title, {
                    body,
                    tag,
                    renotify: true,
                    data: { url: targetUrl }
                });
                return true;
            }
        }
        const n = new Notification(title, { body, tag });
        n.onclick = () => {
            window.focus();
            if (targetUrl) window.location.href = targetUrl;
        };
        return true;
    } catch {
        return false;
    }
}

export async function evaluateAndFireLunchReminder({
    dateStr = getTodayStr(),
    restaurantName = "",
    adminAllowNotify = false,
    isOrderingOpen = true,
    cutoffTime = "11:00",
    hasValidOrderToday = false
}) {
    const pref = getNotifyPreference();
    if (!pref.enabled || !adminAllowNotify || !isOrderingOpen || hasValidOrderToday || !restaurantName) {
        return { fired: false, reason: "condition_not_met" };
    }
    if (hasNotifiedToday(dateStr)) return { fired: false, reason: "already_notified" };

    const nowMin = hhmmToMinutes(getNowHHMM());
    const targetMin = hhmmToMinutes(pref.time);
    const cutoffMin = hhmmToMinutes(cutoffTime);
    const maxMin = Math.min(660, cutoffMin > 0 ? cutoffMin : 660);
    if (nowMin < 360 || nowMin > maxMin || nowMin < targetMin) {
        return { fired: false, reason: "outside_window" };
    }

    const sent = await sendLocalLunchNotification({
        title: "217 午餐提醒（還沒訂餐喔！）",
        body: `今日餐廳：【${restaurantName}】｜記得在 ${cutoffTime} 前完成點餐！`,
        tag: `lunch217-${dateStr}`,
        targetUrl: "./order.html"
    });
    if (sent) markNotifiedToday(dateStr);
    return { fired: sent, reason: sent ? "sent" : "permission_denied" };
}

// ==========================================================================
// 6. PWA 完備對應措施（柔和質感 217 圖示、Service Worker、離線偵測與安裝引導）
// ==========================================================================

let deferredInstallPrompt = null;

function generateSoftAppIcons(appType) {
    try {
        const isAdmin = appType === "admin";
        const canvas = document.createElement("canvas");
        canvas.width = 180;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        // 柔和低飽和漸層底色
        const grad = ctx.createLinearGradient(0, 0, 180, 180);
        if (isAdmin) {
            grad.addColorStop(0, "#2b2724");
            grad.addColorStop(1, "#181614");
        } else {
            grad.addColorStop(0, "#272c38");
            grad.addColorStop(1, "#171a22");
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 180, 180);

        // 細緻微光內框線
        ctx.strokeStyle = isAdmin ? "rgba(230, 209, 168, 0.24)" : "rgba(244, 241, 234, 0.14)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(14, 14, 152, 152);

        // 柔和襯線「217」字標
        ctx.fillStyle = isAdmin ? "#f6f2ea" : "#f4f1ea";
        ctx.font = isAdmin
            ? "400 48px Georgia, 'Times New Roman', serif"
            : "400 52px Georgia, 'Times New Roman', serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("217", 90, isAdmin ? 82 : 93);

        if (isAdmin) {
            // 極細分隔線 + 淡香檳金「後 台」
            ctx.strokeStyle = "rgba(230, 209, 168, 0.42)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(76, 107);
            ctx.lineTo(104, 107);
            ctx.stroke();

            ctx.fillStyle = "#e6d1a8";
            ctx.font = "500 14px 'Noto Sans TC', 'PingFang TC', sans-serif";
            ctx.fillText("後  台", 90, 127);
        }

        const pngUrl = canvas.toDataURL("image/png");
        let appleLink = document.querySelector("link[rel='apple-touch-icon']");
        if (!appleLink) {
            appleLink = document.createElement("link");
            appleLink.rel = "apple-touch-icon";
            document.head.appendChild(appleLink);
        }
        appleLink.href = pngUrl;

        let favLink = document.querySelector("link[rel='icon']");
        if (!favLink) {
            favLink = document.createElement("link");
            favLink.rel = "icon";
            document.head.appendChild(favLink);
        }
        favLink.href = pngUrl;
    } catch {}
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
        if (navigator.onLine) banner.classList.remove("active");
        else banner.classList.add("active");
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
                    <strong>將「${label}」加入主畫面</strong><br>
                    <span style="opacity:0.85;">點選 Safari 分享按鈕 → 選擇「<strong>加入主畫面</strong>」即可像 App 使用並接收提醒</span>
                </div>
                <div class="pwa-banner-actions">
                    <button class="pwa-close-btn" onclick="dismissPwaBanner('${appType}')" aria-label="關閉"><span class="material-symbols-outlined" style="margin:0;">close</span></button>
                </div>
            `;
            banner.classList.add("active");
        } else if (mode === "android") {
            banner.innerHTML = `
                <div>
                    <strong>安裝「${label}」桌面 App</strong><br>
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

    if (isIOS) renderBanner("ios");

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
    generateSoftAppIcons(appType);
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
                            showToast("偵測到新版系統，已背景更新完成！", "info", 3000);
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
window.changeStyleTheme = changeStyleTheme;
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
