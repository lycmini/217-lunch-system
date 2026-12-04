// ==========================================================================
// 217 午餐訂購系統 v3.1.0 - 後台核心邏輯模組 (admin-app.js)
// ==========================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
    getFirestore, collection, doc, updateDoc, onSnapshot,
    query, where, getDocs, deleteDoc, setDoc, getDoc
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

import {
    APP_VERSION, FIREBASE_CONFIG, STUDENT_IDS,
    escapeHTML, sanitizeInput, ceilPrice, formatStudentLabel,
    getTodayStr, addDays, formatWeekdayZh, isWeekdayDate, formatTimeNow,
    copyTextToClipboard, withLoadingLock, LoginGuard, showToast,
    initBackgroundTheme, initPWA, computeDaysOrderedRankings, formatUnpaidReminderText
} from "./shared-ui.js";

const app = initializeApp(FIREBASE_CONFIG);
const db = getFirestore(app);
const adminLoginGuard = new LoginGuard("admin", 5, 60);
const todayStr = getTodayStr();

// 全域狀態
let currentUnsubscribe = null;
let proposalsUnsubscribe = null;
window.cloudRestaurantDB = {};
window.allRestaurants = [];
window.scheduledMenusMap = {};
window.editingRest = null;
window.currentFilteredReviews = [];
window.currentActiveOrders = [];
window.currentAdjMap = {};
window.currentReportData = { restaurant: "未知餐廳", groups: {}, globalNotes: [], totalAmount: 0, totalQty: 0 };
window.boardViewMode = localStorage.getItem("boardViewMode_217") || "card";
window.summaryViewMode = localStorage.getItem("summaryViewMode_217") || "compact";
window.boardBillingFilter = "all";
window.boardSearchQuery = "";
window.allProposals = [];
window.proposalFilter = "pending";
let reviewingProposal = null;

// 備案模擬點餐與最終確認名單狀態
let planBCart = {};
let planBConfirmList = [];
let planBPreparedPayload = null;

// 快照還原暫存
let pendingSnapshotData = null;

// ==========================================================================
// 1. 初始化與登入防護
// ==========================================================================

initBackgroundTheme("bg-theme-1");
initPWA("admin");

window.logAdminAction = async function (actionName, detailsStr) {
    try {
        const now = new Date();
        await setDoc(doc(db, "prod_activities", `${now.getTime()}_admin`), {
            source: "backend",
            studentId: "Admin",
            action: sanitizeInput(actionName, 60),
            details: sanitizeInput(detailsStr, 400),
            date: getTodayStr(),
            timestamp: now.getTime(),
            timeString: formatTimeNow()
        });
    } catch (e) {
        console.error("Log failed:", e);
    }
};

window.addEventListener("DOMContentLoaded", async () => {
    ["adminDate", "statsDateFilter", "scheduleDate", "editHistoryDate", "logDateFilter", "exportStartDate", "exportEndDate"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = todayStr;
    });

    setBoardView(window.boardViewMode);
    setSummaryViewMode(window.summaryViewMode, true);

    const passInput = document.getElementById("loginPassword");
    if (passInput) {
        passInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") window.doLogin();
        });
    }

    if (!localStorage.getItem("adminLoggedIn_217")) {
        document.getElementById("loginPage").style.display = "flex";
        document.getElementById("mainApp").style.display = "none";
        adminLoginGuard.bindUI(
            document.getElementById("adminLockoutBox"),
            document.getElementById("adminLoginBtn")
        );
    } else {
        document.getElementById("loginPage").style.display = "none";
        document.getElementById("mainApp").style.display = "block";

        populateStudentSelectors();
        await loadCloudMenus();
        await loadScheduledMenus();
        setWeeklyTargetOffset(7);
        listenToOrders(todayStr);
        loadSettings();
        listenToAnnouncements();
        listenToMenuProposals();
    }
});

function populateStudentSelectors() {
    let recordFilterHtml = '<option value="all">顯示全班 (所有號碼)</option>';
    let adjFilterHtml = '<option value="">請選擇座號...</option>';
    let adjHistStudentHtml = '<option value="all">全部座號</option>';
    let logFilterHtml = '<option value="all">所有人 (含管理員)</option><option value="Admin">Admin (後台管理員)</option>';

    STUDENT_IDS.forEach((i) => {
        const label = i === 99 ? "teacher (99號)" : `${i} 號`;
        recordFilterHtml += `<option value="${i}">查詢 ${label}</option>`;
        adjFilterHtml += `<option value="${i}">${label}</option>`;
        adjHistStudentHtml += `<option value="${i}">查詢 ${label}</option>`;
        logFilterHtml += `<option value="${i}">查詢 ${label}</option>`;
    });

    document.getElementById("recordStudentFilter").innerHTML = recordFilterHtml;
    document.getElementById("adjStudentId").innerHTML = adjFilterHtml;
    document.getElementById("adjHistStudentFilter").innerHTML = adjHistStudentHtml;
    document.getElementById("logStudentFilter").innerHTML = logFilterHtml;
}

window.doLogin = async function () {
    const lockBox = document.getElementById("adminLockoutBox");
    const btn = document.getElementById("adminLoginBtn");

    if (adminLoginGuard.isLocked()) {
        adminLoginGuard.bindUI(lockBox, btn);
        return;
    }

    const acc = sanitizeInput(document.getElementById("loginAccount").value, 32);
    const pass = sanitizeInput(document.getElementById("loginPassword").value, 32);

    if ((acc === "217admin" && pass === "lunchadmin") || (acc === "teacher" && pass === "teacher")) {
        adminLoginGuard.reset();
        localStorage.setItem("adminLoggedIn_217", "true");
        await logAdminAction("登入系統", `管理員 (${acc}) 登入成功`);
        location.reload();
    } else {
        const res = adminLoginGuard.recordFailure();
        await logAdminAction("登入失敗警示", `後台登入嘗試失敗（輸入帳號：${acc || "空白"}）`);
        if (res.lockedNow) {
            adminLoginGuard.bindUI(lockBox, btn);
            showToast(`連續錯誤過多，已鎖定 ${res.lockSeconds} 秒`, "error");
        } else {
            showToast(`帳號或密碼錯誤（剩餘 ${res.remainingAttempts} 次機會）`, "error");
        }
    }
};

window.logout = async function () {
    if (!confirm("確定要登出管理員嗎？")) return;
    await logAdminAction("登出系統", "管理員登出");
    localStorage.removeItem("adminLoggedIn_217");
    location.reload();
};

// ==========================================================================
// 2. 導覽、主控台分頁切換與系統設定
// ==========================================================================

window.toggleMenu = function () {
    document.getElementById("sidebar").classList.toggle("active");
    document.getElementById("overlay").classList.toggle("active");
};

window.switchPage = function (pageId) {
    document.querySelectorAll(".admin-page").forEach((p) => p.classList.remove("active"));
    const target = document.getElementById(pageId);
    if (target) target.classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (pageId === "page-ledger") window.loadLedger();
    if (pageId === "page-activity") window.loadActivityLog();
    if (pageId === "page-reviews") window.loadReviews();
    if (pageId === "page-feedbacks") window.loadFeedbacks();
    if (pageId === "page-proposals") window.loadProposals();
};

window.switchDashTab = function (tabName) {
    ["orders", "stats", "schedule", "crisis"].forEach((t) => {
        const btn = document.getElementById(`tabBtn-${t}`);
        const panel = document.getElementById(`dashPanel-${t}`);
        if (btn) btn.classList.toggle("active", t === tabName);
        if (panel) panel.classList.toggle("active", t === tabName);
    });
};

window.openDashboardTab = function (tabName) {
    switchPage("page-dashboard");
    switchDashTab(tabName);
};

window.switchScheduleSubtab = function (sub) {
    ["single", "weekly", "overview"].forEach((s) => {
        const btn = document.getElementById(`schedSubBtn-${s}`);
        const el = document.getElementById(`schedSub-${s}`);
        if (btn) btn.classList.toggle("active", s === sub);
        if (el) el.style.display = s === sub ? "block" : "none";
    });
    if (sub === "weekly") renderWeeklySchedulePlanner();
    if (sub === "overview") loadScheduledMenus();
};

window.syncDashboardDate = function (dateStr) {
    if (!dateStr) return;
    document.getElementById("adminDate").value = dateStr;
    document.getElementById("statsDateFilter").value = dateStr;
    document.getElementById("scheduleDate").value = dateStr;
    syncSingleScheduleNotifyDefault();
    listenToOrders(dateStr);
};

window.setBoardView = function (mode) {
    window.boardViewMode = mode;
    localStorage.setItem("boardViewMode_217", mode);
    document.getElementById("btnViewCard").classList.toggle("active", mode === "card");
    document.getElementById("btnViewTable").classList.toggle("active", mode === "table");
    document.getElementById("orderBoardGrid").style.display = mode === "card" ? "grid" : "none";
    document.getElementById("orderBoardTableContainer").style.display = mode === "table" ? "block" : "none";
};

window.setSummaryViewMode = function (mode, skipRender = false) {
    window.summaryViewMode = mode;
    localStorage.setItem("summaryViewMode_217", mode);
    document.getElementById("btnSummaryCompact")?.classList.toggle("active", mode === "compact");
    document.getElementById("btnSummaryDetail")?.classList.toggle("active", mode === "detail");
    if (!skipRender) {
        renderConsolidatedSummaryUI(
            window.currentReportData.groups,
            window.currentReportData.globalNotes,
            window.currentReportData.totalAmount
        );
    }
};

window.setBillingFilter = function (filterKey) {
    window.boardBillingFilter = filterKey;
    document.querySelectorAll("#billingFilterPills .pill").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-bf") === filterKey);
    });
    renderOrderBoardUI();
};

window.setBoardSearch = function (val) {
    window.boardSearchQuery = String(val || "");
    const inp = document.getElementById("boardSearchInput");
    if (inp && inp.value !== window.boardSearchQuery) inp.value = window.boardSearchQuery;
    const clr = document.getElementById("btnClearBoardSearch");
    if (clr) clr.style.display = window.boardSearchQuery.trim() ? "inline-flex" : "none";
    renderOrderBoardUI();
};

async function loadSettings() {
    try {
        const configSnap = await getDoc(doc(db, "system", "settings"));
        if (configSnap.exists()) {
            const data = configSnap.data();
            document.getElementById("sysStartTime").value = data.orderStartTime || "06:00";
            document.getElementById("sysEndTime").value = data.orderEndTime || "11:00";
            if (data.planBLocked) {
                document.getElementById("activeBroadcastSection").style.display = "block";
                document.getElementById("unlockFrontendBtn").style.display = "inline-flex";
            }
        }
    } catch (e) {
        console.error("設定讀取失敗:", e);
    }
}

window.saveTimeSettings = async function () {
    if (!navigator.onLine) return showToast("離線狀態無法儲存設定", "error");
    const st = document.getElementById("sysStartTime").value;
    const et = document.getElementById("sysEndTime").value;
    await setDoc(doc(db, "system", "settings"), { orderStartTime: st, orderEndTime: et }, { merge: true });
    await logAdminAction("更新開放時間", `設定為 ${st} ~ ${et}`);
    showToast("開放時間更新成功！", "success");
};

window.forceLogoutAllUsers = async function () {
    if (!confirm("⚠️ 嚴重警告：確定要強制登出所有前台（學生端）的裝置嗎？")) return;
    try {
        await setDoc(doc(db, "system", "settings"), { forceLogoutTimestamp: Date.now() }, { merge: true });
        await logAdminAction("強制全班登出", "執行強制登出所有前台裝置指令");
        showToast("已成功發送強制登出指令！", "success");
    } catch (e) {
        showToast("執行失敗", "error");
    }
};

window.loadCloudMenus = async function () {
    try {
        const snap = await getDocs(collection(db, "restaurants"));
        window.cloudRestaurantDB = {};
        window.allRestaurants = [];
        snap.forEach((d) => {
            window.cloudRestaurantDB[d.id] = d.data();
            window.allRestaurants.push(d.id);
        });
        window.allRestaurants.sort((a, b) => a.localeCompare(b, "zh-TW"));

        let restOpts = '<option value="" disabled selected>請選擇餐廳...</option>';
        window.allRestaurants.forEach((r) => {
            restOpts += `<option value="${escapeHTML(r)}">${escapeHTML(r)}</option>`;
        });
        document.getElementById("scheduleRestaurant").innerHTML = restOpts;
        document.getElementById("planBRestaurant").innerHTML = restOpts;

        let editorOpts = '<option value="" disabled selected>請選擇要編輯的餐廳...</option>';
        editorOpts += '<option value="new" style="font-weight:bold;color:#c92a2a;">+ 新增全新餐廳</option>';
        window.allRestaurants.forEach((r) => {
            editorOpts += `<option value="${escapeHTML(r)}">${escapeHTML(r)}</option>`;
        });
        document.getElementById("editRestSelect").innerHTML = editorOpts;

        let reviewFilterOpts = '<option value="all">全部餐廳</option>';
        window.allRestaurants.forEach((r) => {
            reviewFilterOpts += `<option value="${escapeHTML(r)}">${escapeHTML(r)}</option>`;
        });
        document.getElementById("reviewRestFilter").innerHTML = reviewFilterOpts;
    } catch (e) {
        console.error("載入雲端菜單失敗:", e);
        showToast("載入雲端菜單失敗，請確認網路與資料庫規則", "error");
    }
};

// ==========================================================================
// 3. 排程管理（單日、每週課表循環、單日未訂餐通知開關）
// ==========================================================================

function resolveAllowNotify(dateStr, rawObj) {
    if (rawObj && rawObj.allowNotify !== undefined) return Boolean(rawObj.allowNotify);
    return isWeekdayDate(dateStr);
}

window.syncSingleScheduleNotifyDefault = function () {
    const dt = document.getElementById("scheduleDate")?.value || todayStr;
    const existing = window.scheduledMenusMap[dt];
    const chk = document.getElementById("scheduleAllowNotify");
    const sel = document.getElementById("scheduleRestaurant");
    if (chk) chk.checked = resolveAllowNotify(dt, existing);
    if (sel && existing && existing.restaurant) sel.value = existing.restaurant;
};

function updateDashboardScheduleHeader(dateStr) {
    const badge = document.getElementById("dashRestaurantBadge");
    const notifyBtn = document.getElementById("dashNotifyQuickBtn");
    const info = window.scheduledMenusMap[dateStr];

    if (badge) {
        if (info && info.restaurant) {
            badge.className = "status-pill info";
            badge.innerText = `${info.restaurant} (${formatWeekdayZh(dateStr)})`;
        } else {
            badge.className = "status-pill partial";
            badge.innerText = `尚未排定餐廳 (${formatWeekdayZh(dateStr)})`;
        }
    }

    if (notifyBtn) {
        if (info && info.restaurant) {
            const on = resolveAllowNotify(dateStr, info);
            notifyBtn.style.display = "inline-flex";
            notifyBtn.className = `notify-toggle-chip ${on ? "on" : ""}`;
            notifyBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size:15px;margin:0;">${on ? "notifications_active" : "notifications_off"}</span> ${on ? "當日提醒已開" : "當日提醒關閉"}`;
        } else {
            notifyBtn.style.display = "none";
        }
    }
}

window.toggleCurrentDateNotify = async function () {
    const dateStr = document.getElementById("adminDate").value;
    await toggleScheduledNotify(dateStr);
};

window.toggleScheduledNotify = async function (dateStr) {
    const info = window.scheduledMenusMap[dateStr];
    if (!info || !info.restaurant) return;
    const nextVal = !resolveAllowNotify(dateStr, info);
    try {
        await setDoc(doc(db, "dailyMenus", dateStr), { restaurant: info.restaurant, allowNotify: nextVal }, { merge: true });
        window.scheduledMenusMap[dateStr] = { ...info, allowNotify: nextVal };
        await logAdminAction("切換單日通知開關", `${dateStr} (${info.restaurant}) 未訂餐提醒設為 ${nextVal ? "開啟" : "關閉"}`);
        showToast(`${dateStr} 未訂餐提醒已${nextVal ? "開啟" : "關閉"}`, "success", 1800);
        updateDashboardScheduleHeader(document.getElementById("adminDate").value);
        renderScheduledMenusListUI();
    } catch (e) {
        showToast("更新通知開關失敗", "error");
    }
};

window.saveDailyMenu = async function () {
    const btn = document.getElementById("btnSaveDailyMenu");
    await withLoadingLock(btn, async () => {
        const targetDate = document.getElementById("scheduleDate").value;
        const rest = document.getElementById("scheduleRestaurant").value;
        const allowNotify = document.getElementById("scheduleAllowNotify").checked;
        if (!targetDate || !rest) {
            showToast("請完整選擇日期與餐廳！", "warning");
            return;
        }

        const now = new Date();
        const ct = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        const st = document.getElementById("sysStartTime").value;
        const et = document.getElementById("sysEndTime").value;

        const q = query(collection(db, "orders"), where("date", "==", targetDate));
        const snap = await getDocs(q);
        const validOrders = [];
        snap.forEach((docSnap) => {
            if (!docSnap.data().isCancelled && !docSnap.data().isAdjustment) validOrders.push(docSnap);
        });

        if (targetDate === todayStr && ct >= st && ct <= et && validOrders.length > 0) {
            if (!confirm(`⚠️ 嚴重警告 ⚠️\n\n現在正處於點餐開放時段 (${st}~${et})！\n若現在更換餐廳為「${rest}」，系統將自動：\n1. 作廢今天所有已送出的訂單\n2. 已預繳費同學自動轉入退費帳本\n3. 廣播通知全班重新點餐\n\n確定要強制更換嗎？`)) {
                return;
            }
            await setDoc(doc(db, "dailyMenus", targetDate), { restaurant: rest, allowNotify });
            let count = 0;
            for (const docSnap of validOrders) {
                const o = docSnap.data();
                const newNote = `🚨 [系統強制] 店家更換，訂單作廢 | ${o.note || ""}`;
                await updateDoc(doc(db, "orders", docSnap.id), { isCancelled: true, note: newNote });
                count++;
            }
            await setDoc(doc(db, "system", "announcement"), {
                date: targetDate,
                time: `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`,
                message: `⚠️ 負責人已緊急將今日餐廳更換為【${rest}】！您原本的訂單已全數作廢，請盡速重新下單！(已預先繳費者系統將自動轉入退費帳本)`,
                isPlanB: false
            });
            await logAdminAction("強制換店與作廢", `將今日餐廳換為 ${rest}，作廢了 ${count} 筆訂單`);
            showToast(`已更換為 ${rest} 並作廢 ${count} 筆舊單`, "success");
        } else {
            await setDoc(doc(db, "dailyMenus", targetDate), { restaurant: rest, allowNotify });
            await logAdminAction("新增/修改排程", `將 ${targetDate} 設為 ${rest}（提醒：${allowNotify ? "開" : "關"}）`);
            showToast(`排程設定成功：${targetDate} - ${rest}`, "success");
        }
        await loadScheduledMenus();
    });
};

function getMondayOfDate(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    const day = d.getDay();
    const diff = day === 0 ? -6 : (1 - day);
    d.setDate(d.getDate() + diff);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

window.setWeeklyTargetOffset = function (offsetDays) {
    const thisMon = getMondayOfDate(todayStr);
    const targetMon = addDays(thisMon, offsetDays);
    const inp = document.getElementById("weeklyStartMonday");
    if (inp) inp.value = targetMon;
    renderWeeklySchedulePlanner();
};

window.renderWeeklySchedulePlanner = function () {
    const container = document.getElementById("weeklyScheduleRows");
    const inp = document.getElementById("weeklyStartMonday");
    if (!container || !inp) return;

    const rawStart = inp.value || addDays(getMondayOfDate(todayStr), 7);
    const startMon = getMondayOfDate(rawStart);
    if (inp.value !== startMon) inp.value = startMon;

    let html = "";
    for (let i = 0; i < 5; i++) {
        const dt = addDays(startMon, i);
        const existing = window.scheduledMenusMap[dt];
        const allowNotify = resolveAllowNotify(dt, existing);
        const statusHint = existing && existing.restaurant
            ? `目前已排：${escapeHTML(existing.restaurant)}`
            : "目前空白";

        const opts = ['<option value="">（保留空白／不排餐）</option>'].concat(
            window.allRestaurants.map((r) => `<option value="${escapeHTML(r)}" ${existing?.restaurant === r ? "selected" : ""}>${escapeHTML(r)}</option>`)
        ).join("");

        html += `
            <div class="schedule-week-row">
                <div style="min-width:155px;">
                    <div class="num" style="font-weight:700; font-size:14px;">${escapeHTML(dt)} <span style="color:var(--ink-muted); font-weight:600;">${formatWeekdayZh(dt)}</span></div>
                    <div style="font-size:12px; color:${existing ? "var(--accent)" : "var(--ink-muted)"};">${statusHint}</div>
                </div>
                <select id="weeklyRest_${i}" style="margin:0; flex:1 1 190px; padding:8px 10px; font-size:13.5px;">${opts}</select>
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:600; cursor:pointer; white-space:nowrap;">
                    <input type="checkbox" id="weeklyNotify_${i}" ${allowNotify ? "checked" : ""} style="width:17px; height:17px; margin:0; accent-color:var(--ink);">
                    發送未訂餐通知
                </label>
            </div>
        `;
    }
    container.innerHTML = html;
};

window.copyPreviousWeekSchedule = function () {
    const startMon = getMondayOfDate(document.getElementById("weeklyStartMonday").value || todayStr);
    const prevMon = addDays(startMon, -7);
    const mode = document.getElementById("weeklyConflictMode").value;
    let filled = 0;

    for (let i = 0; i < 5; i++) {
        const prevDt = addDays(prevMon, i);
        const dstDt = addDays(startMon, i);
        const prevInfo = window.scheduledMenusMap[prevDt];
        if (!prevInfo || !prevInfo.restaurant) continue;
        if (mode === "skip" && window.scheduledMenusMap[dstDt]?.restaurant) continue;

        const sel = document.getElementById(`weeklyRest_${i}`);
        const chk = document.getElementById(`weeklyNotify_${i}`);
        if (sel) sel.value = prevInfo.restaurant;
        if (chk) chk.checked = resolveAllowNotify(prevDt, prevInfo);
        filled++;
    }

    if (filled > 0) {
        showToast(`已從上一週帶入 ${filled} 天排程，請按下方按鈕套用儲存`, "success");
    } else {
        showToast("上一週無可複製排程，或目標日皆已有排程（可改選覆蓋模式）", "warning", 3200);
    }
};

window.applyWeeklySchedule = async function () {
    const btn = document.getElementById("btnApplyWeeklySchedule");
    await withLoadingLock(btn, async () => {
        const startMon = getMondayOfDate(document.getElementById("weeklyStartMonday").value || todayStr);
        const mode = document.getElementById("weeklyConflictMode").value;
        let savedCount = 0;
        let skippedCount = 0;

        for (let i = 0; i < 5; i++) {
            const dt = addDays(startMon, i);
            const rest = document.getElementById(`weeklyRest_${i}`)?.value || "";
            const allowNotify = Boolean(document.getElementById(`weeklyNotify_${i}`)?.checked);
            if (!rest) continue;
            if (mode === "skip" && window.scheduledMenusMap[dt]?.restaurant) {
                skippedCount++;
                continue;
            }
            await setDoc(doc(db, "dailyMenus", dt), { restaurant: rest, allowNotify });
            savedCount++;
        }

        if (savedCount === 0) {
            return showToast(skippedCount > 0 ? "目標日皆已有排程，未進行覆蓋" : "請至少為一天選擇餐廳", "warning");
        }
        await logAdminAction("批次每週排程", `套用 ${startMon} 起共 ${savedCount} 天排程（略過衝突 ${skippedCount} 天）`);
        showToast(`已成功套用 ${savedCount} 天排程！${skippedCount ? `（略過 ${skippedCount} 天既有排程）` : ""}`, "success");
        await loadScheduledMenus();
        renderWeeklySchedulePlanner();
    }, "套用每週排程中...");
};

window.loadScheduledMenus = async function () {
    try {
        const snap = await getDocs(collection(db, "dailyMenus"));
        const map = {};
        snap.forEach((d) => {
            map[d.id] = { id: d.id, ...d.data() };
        });
        window.scheduledMenusMap = map;
        syncSingleScheduleNotifyDefault();
        updateDashboardScheduleHeader(document.getElementById("adminDate")?.value || todayStr);
        renderScheduledMenusListUI();
    } catch (e) {
        const listEl = document.getElementById("scheduledMenusList");
        if (listEl) listEl.innerHTML = "讀取失敗";
    }
};

function renderScheduledMenusListUI() {
    const listEl = document.getElementById("scheduledMenusList");
    const alertEl = document.getElementById("missingWeekdaysAlert");
    if (!listEl) return;

    // 偵測未來 5 個上課日是否有空白
    if (alertEl) {
        const missing = [];
        let cursor = todayStr;
        for (let i = 0; i < 12 && missing.length < 5; i++) {
            if (isWeekdayDate(cursor) && !window.scheduledMenusMap[cursor]?.restaurant) {
                missing.push(`${cursor} (${formatWeekdayZh(cursor)})`);
            }
            cursor = addDays(cursor, 1);
        }
        if (missing.length > 0) {
            alertEl.style.display = "block";
            alertEl.innerHTML = `尚有未排定餐廳的上課日：${missing.join("、")}`;
        } else {
            alertEl.style.display = "none";
        }
    }

    const arr = Object.values(window.scheduledMenusMap).sort((a, b) => b.id.localeCompare(a.id));
    if (arr.length === 0) {
        listEl.innerHTML = '<div style="color:var(--ink-muted); padding:10px 0;">目前無任何已排程日期</div>';
        return;
    }

    listEl.innerHTML = arr.map((item) => {
        const on = resolveAllowNotify(item.id, item);
        return `
            <div class="schedule-week-row">
                <div>
                    <strong class="num">${escapeHTML(item.id)}</strong>
                    <span style="font-size:12px; color:var(--ink-muted); margin-left:4px;">${formatWeekdayZh(item.id)}</span>
                    <span style="font-weight:700; margin-left:8px;">${escapeHTML(item.restaurant || "")}</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" class="notify-toggle-chip ${on ? "on" : ""}" onclick="toggleScheduledNotify('${escapeHTML(item.id)}')">
                        <span class="material-symbols-outlined" style="font-size:15px;margin:0;">${on ? "notifications_active" : "notifications_off"}</span>
                        ${on ? "提醒已開" : "提醒關閉"}
                    </button>
                    <button type="button" class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border);" onclick="deleteScheduledMenu('${escapeHTML(item.id)}')">刪除</button>
                </div>
            </div>
        `;
    }).join("");
}

window.deleteScheduledMenu = async function (dateId) {
    if (!confirm(`確定要刪除 ${dateId} 的餐廳排程嗎？`)) return;
    try {
        await deleteDoc(doc(db, "dailyMenus", dateId));
        await logAdminAction("刪除排程", `刪除了 ${dateId} 的餐廳排程`);
        showToast("已刪除排程", "success");
        await loadScheduledMenus();
    } catch (e) {
        showToast("刪除排程失敗", "error");
    }
};

window.listenToAnnouncements = function () {
    onSnapshot(doc(db, "system", "announcement"), async (docSnap) => {
        const broadcastSec = document.getElementById("activeBroadcastSection");
        if (docSnap.exists() && docSnap.data().date === todayStr) {
            broadcastSec.style.display = "block";
            document.getElementById("activeBroadcastMsg").innerText = docSnap.data().message || "";
            const setSnap = await getDoc(doc(db, "system", "settings"));
            if (setSnap.exists() && setSnap.data().planBLocked) {
                document.getElementById("unlockFrontendBtn").style.display = "inline-flex";
            }
        } else {
            broadcastSec.style.display = "none";
        }
    });
};

window.clearAnnouncement = async function () {
    await deleteDoc(doc(db, "system", "announcement"));
    await setDoc(doc(db, "system", "settings"), { planBLocked: false }, { merge: true });
    document.getElementById("unlockFrontendBtn").style.display = "none";
    await logAdminAction("撤除廣播", "撤除了廣播並解鎖前台");
    showToast("廣播已撤除，前台已解鎖！", "success");
};

window.unlockPlanB = async function () {
    if (!confirm("確定要解除備案狀態，並重新開放前台點餐嗎？\n(注意：已經被轉換的訂單不會自動還原)")) return;
    try {
        await deleteDoc(doc(db, "system", "announcement"));
        await setDoc(doc(db, "system", "settings"), { planBLocked: false }, { merge: true });
        document.getElementById("unlockFrontendBtn").style.display = "none";
        await logAdminAction("解除備案與解鎖", "移除了備案廣播並解鎖前台");
        showToast("已解除備案狀態，前台已解鎖！", "success");
    } catch (e) {
        showToast("解鎖失敗", "error");
    }
};

// ==========================================================================
// 4. 訂單即時看板（帳務篩選＋四欄差額拆解＋催繳複製）與雙模式點餐總表
// ==========================================================================

function renderNotifications(c, p) {
    const nc = document.getElementById("notificationCenter");
    if (c.length === 0 && p.length === 0) {
        nc.style.display = "none";
        return;
    }
    nc.style.display = "block";
    let ch = c.length > 0 ? '<strong style="display:flex;align-items:center;"><span class="material-symbols-outlined">cancel</span> 取消訂單（請確認）：</strong>' : "";
    c.forEach((o) => {
        const label = formatStudentLabel(o.studentId);
        const docId = escapeHTML(o.docId || `${o.date}_${o.studentId}`);
        ch += `<div class="notif-badge"><strong>${escapeHTML(label)}</strong> <button onclick="dismissCancel('${docId}')">清除通知</button></div>`;
    });
    document.getElementById("cancelNotifs").innerHTML = ch;

    let ph = p.length > 0 ? '<strong style="display:flex;align-items:center;"><span class="material-symbols-outlined">payments</span> 繳費通知：</strong>' : "";
    p.forEach((o) => {
        const label = formatStudentLabel(o.studentId);
        const docId = escapeHTML(o.docId || `${o.date}_${o.studentId}`);
        const adjSum = window.currentAdjMap[o.docId] || 0;
        ph += `<div class="notif-badge"><strong>${escapeHTML(label)}</strong> <button onclick="updatePaidAmount('${docId}', ${o.price}, ${o.price}, ${adjSum})">結清 $${o.price}</button></div>`;
    });
    document.getElementById("paidNotifs").innerHTML = ph;
}

window.dismissCancel = async function (docId) {
    await deleteDoc(doc(db, "orders", docId));
    await logAdminAction("清除取消通知", `確認並清除了單號 ${docId} 的作廢通知`);
    showToast("已清除取消通知", "info");
};

function computeOrderBillingMeta(order) {
    const safePrice = ceilPrice(order.price);
    const origPrice = order.previousPrice !== undefined ? ceilPrice(order.previousPrice) : safePrice;
    const basePaid = order.paidAmount !== undefined ? ceilPrice(order.paidAmount) : (order.isPaid ? safePrice : 0);
    const adjSum = window.currentAdjMap[order.docId] || 0;
    const paidAmt = basePaid + adjSum;
    const diff = safePrice - paidAmt; // >0 待收, <0 應退

    let category = "settled";
    let rowClass = "paid";
    let statusHtml = '<span class="status-pill paid">已付清</span>';
    let diffConclusion = "已平衡／免補退";

    if (paidAmt > safePrice) {
        category = "refund";
        rowClass = "overpaid";
        statusHtml = `<span class="status-pill overpaid">溢繳待退 $${paidAmt - safePrice}</span>`;
        diffConclusion = `需退還學生 $${paidAmt - safePrice}`;
    } else if (paidAmt < safePrice && paidAmt > 0) {
        category = "unpaid";
        rowClass = "partial";
        statusHtml = `<span class="status-pill partial">差 $${diff}</span>`;
        diffConclusion = `需向學生補收 $${diff}`;
    } else if (paidAmt === 0 && safePrice > 0) {
        category = "unpaid";
        rowClass = "unpaid";
        statusHtml = '<span class="status-pill unpaid">未付</span>';
        diffConclusion = `尚未繳費 $${diff}`;
    }

    const showDiffCard = Boolean(order.isModified || origPrice !== safePrice || adjSum !== 0 || diff !== 0);
    return { safePrice, origPrice, basePaid, adjSum, paidAmt, diff, category, rowClass, statusHtml, diffConclusion, showDiffCard };
}

window.copyUnpaidReminderList = async function () {
    const unpaidList = window.currentActiveOrders
        .map((o) => ({ o, m: computeOrderBillingMeta(o) }))
        .filter((x) => x.m.diff > 0)
        .sort((a, b) => parseInt(a.o.studentId, 10) - parseInt(b.o.studentId, 10))
        .map((x) => ({ studentId: x.o.studentId, paid: x.m.paidAmt, diff: x.m.diff }));

    if (unpaidList.length === 0) {
        return showToast("目前全部同學皆已繳清，無需催繳！", "success");
    }

    const text = formatUnpaidReminderText({
        restaurant: window.currentReportData.restaurant !== "未知餐廳" ? window.currentReportData.restaurant : "",
        dateStr: document.getElementById("adminDate").value,
        unpaidList
    });
    const ok = await copyTextToClipboard(text);
    if (ok) showToast(`已複製催繳名單（共 ${unpaidList.length} 位），可直接貼到班群`, "success");
    else prompt("請手動複製催繳名單：", text);
};

window.renderOrderBoardUI = function () {
    const sortMode = document.getElementById("boardSortSelect").value;
    const allEnriched = window.currentActiveOrders.map((o) => ({ order: o, meta: computeOrderBillingMeta(o) }));

    // 更新四種篩選膠囊數量
    const countUnpaid = allEnriched.filter((x) => x.meta.category === "unpaid").length;
    const countRefund = allEnriched.filter((x) => x.meta.category === "refund").length;
    const countSettled = allEnriched.filter((x) => x.meta.category === "settled").length;
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
    setTxt("bfCountAll", allEnriched.length);
    setTxt("bfCountUnpaid", countUnpaid);
    setTxt("bfCountRefund", countRefund);
    setTxt("bfCountSettled", countSettled);

    const q = window.boardSearchQuery.trim().toLowerCase();
    const filtered = allEnriched.filter(({ order, meta }) => {
        if (window.boardBillingFilter !== "all" && meta.category !== window.boardBillingFilter) return false;
        if (q) {
            const hay = `${formatStudentLabel(order.studentId)} ${order.studentId} ${order.meal || ""} ${order.note || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (sortMode === "time") {
        filtered.sort((a, b) => (b.order.timestamp || 0) - (a.order.timestamp || 0));
    } else {
        filtered.sort((a, b) => parseInt(a.order.studentId, 10) - parseInt(b.order.studentId, 10));
    }

    // 即時帳務小摘要
    const sumCollect = filtered.reduce((s, x) => s + (x.meta.diff > 0 ? x.meta.diff : 0), 0);
    const sumRefund = filtered.reduce((s, x) => s + (x.meta.diff < 0 ? Math.abs(x.meta.diff) : 0), 0);
    const stripNums = document.getElementById("billingStripNumbers");
    if (stripNums) {
        stripNums.innerHTML = `顯示 ${filtered.length} 人 ｜ 待收 <span style="color:var(--danger);">$${sumCollect}</span> ｜ 應退 <span style="color:var(--warning);">$${sumRefund}</span>`;
    }

    let cardHtml = "";
    let tableHtml = "<table><thead><tr><th>座號</th><th>時間</th><th>餐點內容</th><th>總額</th><th>狀態 / 操作</th></tr></thead><tbody>";

    filtered.forEach(({ order, meta }) => {
        const { safePrice, origPrice, adjSum, paidAmt, diff, rowClass, statusHtml, diffConclusion, showDiffCard } = meta;

        const inlineBadge = (order.notifiedPaid && paidAmt < safePrice)
            ? '<span class="status-pill info">說他交了</span>'
            : "";

        const studentLabel = escapeHTML(formatStudentLabel(order.studentId));
        const mealContent = escapeHTML(order.meal || "").replace(/, /g, "<br>");
        const timeStr = escapeHTML(order.timeString ? order.timeString.split(" ")[1] || "" : "");
        const cleanNote = (order.note || "").replace(/ \| 🚨.*/, "").trim();
        const noteCard = cleanNote && cleanNote !== "無"
            ? `<div style="font-size:13px; color:#b01c52; font-weight:600; margin-top:8px; padding:7px 10px; background:#fdf2f6; border-radius:8px; border-left:3px solid #c2185b;">備註：${escapeHTML(cleanNote)}</div>`
            : "";
        const noteTable = cleanNote && cleanNote !== "無"
            ? `<div style="font-size:12.5px; color:#b01c52; font-weight:600; margin-top:4px; max-width:260px; white-space:normal;">備註：${escapeHTML(cleanNote)}</div>`
            : "";

        const adjBadge = adjSum !== 0
            ? `<div style="margin-top:6px;"><span class="status-pill info">含退補 ${adjSum > 0 ? "+" + adjSum : adjSum}</span></div>`
            : "";

        // 四欄差額明細（改單、退補或有差額時自動展開一目了然）
        const diffBreakdownHtml = showDiffCard ? `
            <div class="diff-breakdown-grid">
                <div><div class="diff-cell-label">原訂單</div><div class="diff-cell-val num">$${origPrice}</div></div>
                <div><div class="diff-cell-label">目前已繳</div><div class="diff-cell-val num">$${paidAmt}</div></div>
                <div><div class="diff-cell-label">新應付</div><div class="diff-cell-val num">$${safePrice}</div></div>
                <div><div class="diff-cell-label">差額方向</div><div class="diff-cell-val" style="color:${diff > 0 ? "var(--danger)" : (diff < 0 ? "var(--warning)" : "var(--success)")};">${escapeHTML(diffConclusion)}</div></div>
            </div>` : "";

        const docIdAttr = escapeHTML(order.docId);
        const quickPayBtn = paidAmt < safePrice
            ? `<button class="btn-quick-pay" onclick="updatePaidAmount('${docIdAttr}', ${safePrice}, ${safePrice}, ${adjSum})">付清</button>`
            : (paidAmt > safePrice
                ? `<button class="btn-quick-pay" onclick="updatePaidAmount('${docIdAttr}', ${safePrice}, ${safePrice}, ${adjSum})">已退清</button>`
                : `<button class="btn-quick-reset" onclick="updatePaidAmount('${docIdAttr}', 0, ${safePrice}, ${adjSum})">歸零</button>`);

        cardHtml += `
            <div class="order-card ${rowClass}">
                <div class="oc-header">
                    <div class="oc-student">${studentLabel}</div>
                    <div class="oc-price">$${safePrice}<br><span class="oc-time">${timeStr}</span></div>
                </div>
                <div class="oc-body">${mealContent}${noteCard}${adjBadge}${diffBreakdownHtml}</div>
                <div class="oc-footer">
                    <div class="oc-pay-row">
                        <div class="oc-pay-input">
                            已收 $<input type="number" value="${paidAmt}" onchange="updatePaidAmount('${docIdAttr}', this.value, ${safePrice}, ${adjSum})" style="width:68px; padding:6px; margin:0; text-align:center; font-size:14px;">
                        </div>
                        <div style="display:flex; gap:6px;">
                            ${quickPayBtn}
                            <button class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border); background:var(--danger-bg);" title="強制作廢此訂單" onclick="adminCancelOrder('${docIdAttr}', ${order.studentId}, ${paidAmt})"><span class="material-symbols-outlined" style="font-size:15px;margin:0;">delete</span></button>
                        </div>
                    </div>
                    <div class="oc-status-row">${statusHtml}${inlineBadge}</div>
                </div>
            </div>
        `;

        tableHtml += `
            <tr class="${rowClass}">
                <td><strong>${studentLabel}</strong></td>
                <td style="color:var(--ink-muted); font-size:13px;">${timeStr}</td>
                <td style="text-align:left;"><div style="font-weight:600;">${mealContent}</div>${noteTable}${adjBadge}</td>
                <td style="font-weight:700;">$${safePrice}</td>
                <td>
                    <div style="display:flex; align-items:center; gap:6px; justify-content:center; flex-wrap:wrap;">
                        <input type="number" value="${paidAmt}" onchange="updatePaidAmount('${docIdAttr}', this.value, ${safePrice}, ${adjSum})" style="width:64px; padding:6px; margin:0; text-align:center; font-size:13.5px;">
                        ${quickPayBtn}
                        ${statusHtml}
                        ${inlineBadge}
                        <button class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border); background:var(--danger-bg);" onclick="adminCancelOrder('${docIdAttr}', ${order.studentId}, ${paidAmt})">作廢</button>
                    </div>
                </td>
            </tr>
        `;
    });

    tableHtml += "</tbody></table>";
    const emptyMsg = window.currentActiveOrders.length === 0
        ? "這天沒有訂單紀錄。"
        : "目前篩選或搜尋條件下沒有符合的訂單。";
    document.getElementById("orderBoardGrid").innerHTML = cardHtml || `<div style="padding:24px; text-align:center; color:var(--ink-muted); width:100%;">${emptyMsg}</div>`;
    document.getElementById("orderBoardTableContainer").innerHTML = filtered.length ? tableHtml : `<div style="padding:24px; text-align:center; color:var(--ink-muted); width:100%;">${emptyMsg}</div>`;
};

function buildConsolidatedSummary(activeOrders) {
    const groups = {};
    const globalNotes = [];
    let totalQty = 0;

    activeOrders.forEach((order) => {
        const noteStr = order.note && order.note !== "無" ? order.note : "";
        const noteParts = noteStr ? noteStr.split(" | ").map((s) => s.trim()) : [];

        const gNotePart = noteParts.find((p) => p.startsWith("全單備註:"));
        if (gNotePart) {
            const txt = gNotePart.replace(/^全單備註:\s*/, "").trim();
            if (txt) globalNotes.push(`${formatStudentLabel(order.studentId)}：${txt}`);
        }

        const mealParts = (order.meal || "").split(", ").map((s) => s.trim()).filter(Boolean);
        mealParts.forEach((m) => {
            let mainName = m;
            let qty = 1;
            const match = m.match(/^(.*)\s+x(\d+)$/);
            if (match) {
                mainName = match[1].trim();
                qty = parseInt(match[2], 10) || 1;
            }

            if (!groups[mainName]) {
                groups[mainName] = { totalQty: 0, variants: {} };
            }

            for (let i = 1; i <= qty; i++) {
                const searchKey = `${mainName}(第${i}份):`;
                const foundOpt = noteParts.find((p) => p.startsWith(searchKey));
                let variantLabel = "原味 / 無特殊客製";
                if (foundOpt) {
                    const optText = foundOpt.substring(searchKey.length).trim();
                    if (optText) variantLabel = optText;
                }
                groups[mainName].totalQty += 1;
                totalQty += 1;
                groups[mainName].variants[variantLabel] = (groups[mainName].variants[variantLabel] || 0) + 1;
            }
        });
    });

    return { groups, globalNotes, totalQty };
}

function renderConsolidatedSummaryUI(groups, globalNotes, totalAmount = 0) {
    const container = document.getElementById("statItemCounts");
    const globalBox = document.getElementById("statGlobalNotes");
    const keys = Object.keys(groups || {});
    const totalQty = keys.reduce((s, k) => s + (groups[k].totalQty || 0), 0);

    const qtyEl = document.getElementById("statTotalQty");
    const amtEl = document.getElementById("statFooterAmount");
    const quickQtyEl = document.getElementById("dashQuickQty");
    if (qtyEl) qtyEl.innerText = totalQty;
    if (amtEl) amtEl.innerText = totalAmount;
    if (quickQtyEl) quickQtyEl.innerText = totalQty;

    if (keys.length === 0) {
        container.innerHTML = '<div style="color:var(--ink-muted); padding:10px 0;">尚無點餐資料</div>';
        globalBox.innerHTML = "";
        return;
    }

    keys.sort((a, b) => groups[b].totalQty - groups[a].totalQty);

    if (window.summaryViewMode === "compact") {
        // ⚡ 一目了然緊湊總覽（多欄高密度卡片，免長距離滑動）
        let html = '<div class="compact-summary-grid">';
        keys.forEach((mainName) => {
            const g = groups[mainName];
            const variantEntries = Object.entries(g.variants).sort((a, b) => b[1] - a[1]);
            const onlyDefault = variantEntries.length === 1 && variantEntries[0][0] === "原味 / 無特殊客製";
            const variantsLine = onlyDefault
                ? '<span style="color:var(--ink-muted);">皆為標準做法</span>'
                : variantEntries.map(([vName, vQty]) => `${escapeHTML(vName)} ×<strong>${vQty}</strong>`).join(" ｜ ");

            html += `
                <div class="compact-summary-card">
                    <div class="compact-summary-head">
                        <span>${escapeHTML(mainName)}</span>
                        <span class="summary-qty-badge num">× ${g.totalQty}</span>
                    </div>
                    <div class="compact-summary-variants">${variantsLine}</div>
                </div>
            `;
        });
        html += "</div>";
        container.innerHTML = html;
    } else {
        // 📑 原本詳細列表模式
        let html = "";
        keys.forEach((mainName) => {
            const g = groups[mainName];
            const variantEntries = Object.entries(g.variants);
            const onlyDefault = variantEntries.length === 1 && variantEntries[0][0] === "原味 / 無特殊客製";

            html += `<div class="summary-group">`;
            html += `<div class="summary-main"><span>${escapeHTML(mainName)}</span><span class="summary-qty-badge num">× ${g.totalQty} 份</span></div>`;
            if (!onlyDefault) {
                html += `<ul class="summary-sublist">`;
                variantEntries.sort((a, b) => b[1] - a[1]).forEach(([vName, vQty]) => {
                    html += `<li><span>↳ ${escapeHTML(vName)}</span><span class="sub-qty num">× ${vQty}</span></li>`;
                });
                html += `</ul>`;
            }
            html += `</div>`;
        });
        container.innerHTML = html;
    }

    if (globalNotes && globalNotes.length > 0) {
        let gHtml = `<div style="background:var(--warning-bg); border:1px solid var(--warning-border); border-radius:10px; padding:10px 14px; font-size:13.5px;">`;
        gHtml += `<div style="font-weight:700; color:var(--warning); margin-bottom:4px;">全單特殊備註提醒：</div>`;
        globalNotes.forEach((n) => {
            gHtml += `<div style="color:var(--ink-soft);">• ${escapeHTML(n)}</div>`;
        });
        gHtml += `</div>`;
        globalBox.innerHTML = gHtml;
    } else {
        globalBox.innerHTML = "";
    }
}

window.copyForSchoolForm = async function () {
    const data = window.currentReportData;
    const keys = data && data.groups ? Object.keys(data.groups) : [];
    if (keys.length === 0) {
        return showToast("目前沒有點餐資料可供複製", "warning");
    }

    let text = "【217 午餐訂購總表】\n";
    text += `日期：${document.getElementById("adminDate").value}\n`;
    text += `餐廳：${data.restaurant}\n`;
    text += "------------------------\n";

    let totalQty = 0;
    keys.sort((a, b) => data.groups[b].totalQty - data.groups[a].totalQty);
    keys.forEach((mainName) => {
        const g = data.groups[mainName];
        totalQty += g.totalQty;
        text += `▪ ${mainName} × ${g.totalQty} 份\n`;
        const variants = Object.entries(g.variants);
        const onlyDefault = variants.length === 1 && variants[0][0] === "原味 / 無特殊客製";
        if (!onlyDefault) {
            variants.sort((a, b) => b[1] - a[1]).forEach(([vName, vQty]) => {
                text += `   └ ${vName} × ${vQty}\n`;
            });
        }
    });

    if (data.globalNotes && data.globalNotes.length > 0) {
        text += "------------------------\n";
        text += "特殊備註：\n";
        data.globalNotes.forEach((n) => {
            text += `  • ${n}\n`;
        });
    }

    text += "------------------------\n";
    text += `總計：共 ${totalQty} 份 ｜ 總金額：$${data.totalAmount}`;

    const ok = await copyTextToClipboard(text);
    if (ok) showToast(`已複製點餐總表（共 ${totalQty} 份）！`, "success");
    else prompt("您的瀏覽器不支援自動複製，請手動複製以下文字：", text);
};

window.listenToOrders = async function (dateStr) {
    if (currentUnsubscribe) currentUnsubscribe();
    document.getElementById("statsDateFilter").value = dateStr;
    updateDashboardScheduleHeader(dateStr);

    let restName = window.scheduledMenusMap[dateStr]?.restaurant || "未知餐廳";
    if (restName === "未知餐廳") {
        try {
            const menuSnap = await getDoc(doc(db, "dailyMenus", dateStr));
            if (menuSnap.exists()) {
                restName = menuSnap.data().restaurant;
                window.scheduledMenusMap[dateStr] = { id: dateStr, ...menuSnap.data() };
                updateDashboardScheduleHeader(dateStr);
            }
        } catch (e) {}
    }

    const q = query(collection(db, "orders"), where("date", "==", dateStr));
    currentUnsubscribe = onSnapshot(q, async (snapshot) => {
        const activeOrders = [];
        const canceledAlerts = [];
        const paidAlerts = [];
        let totalAmount = 0;
        let collectedAmount = 0;

        const adjMap = {};
        try {
            const adjQ = query(
                collection(db, "orders"),
                where("targetOrderId", ">=", `${dateStr}_`),
                where("targetOrderId", "<=", `${dateStr}_\uf8ff`)
            );
            const adjSnap = await getDocs(adjQ);
            adjSnap.forEach((d) => {
                const adj = d.data();
                if (adj.isAdjustment) {
                    const val = adj.adjType === "補收" ? ceilPrice(adj.price) : -ceilPrice(adj.price);
                    adjMap[adj.targetOrderId] = (adjMap[adj.targetOrderId] || 0) + val;
                }
            });
        } catch (e) {}

        window.currentAdjMap = adjMap;

        snapshot.forEach((docSnap) => {
            const order = docSnap.data();
            order.docId = docSnap.id;
            if (order.isCancelled) {
                canceledAlerts.push(order);
            } else if (order.isAdjustment) {
                if (order.adjType === "補收") collectedAmount += ceilPrice(order.price);
                else if (order.adjType === "退款") collectedAmount -= ceilPrice(order.price);
            } else {
                activeOrders.push(order);
                const safePrice = ceilPrice(order.price);
                const basePaid = order.paidAmount !== undefined ? ceilPrice(order.paidAmount) : (order.isPaid ? safePrice : 0);
                const adjSum = adjMap[order.docId] || 0;
                const totalPaidAmt = basePaid + adjSum;

                if (order.notifiedPaid && totalPaidAmt < safePrice) paidAlerts.push(order);
                totalAmount += safePrice;
                collectedAmount += totalPaidAmt;
            }
        });

        const { groups, globalNotes, totalQty } = buildConsolidatedSummary(activeOrders);
        window.currentReportData = { restaurant: restName, groups, globalNotes, totalAmount, totalQty };
        window.currentActiveOrders = activeOrders;

        const unpaidNet = Math.max(0, totalAmount - collectedAmount);
        document.getElementById("totalCount").innerText = activeOrders.length;
        document.getElementById("dashQuickCount").innerText = activeOrders.length;
        document.getElementById("dashQuickUnpaid").innerText = unpaidNet;
        document.getElementById("statTotalAmount").innerText = totalAmount;
        document.getElementById("statCollected").innerText = collectedAmount;
        document.getElementById("statUnpaidAmount").innerText = totalAmount - collectedAmount;

        renderConsolidatedSummaryUI(groups, globalNotes, totalAmount);
        renderNotifications(canceledAlerts, paidAlerts);
        renderOrderBoardUI();
    });
};

window.updatePaidAmount = async function (docId, val, price, adjSum = 0) {
    const targetTotal = ceilPrice(val);
    const newBasePaid = targetTotal - adjSum;
    const isPaid = targetTotal >= price;
    try {
        await updateDoc(doc(db, "orders", docId), { paidAmount
