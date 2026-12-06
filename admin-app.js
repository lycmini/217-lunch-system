// ==========================================================================
// 217 午餐訂購系統 v3.1.0 - 後台核心邏輯模組 (admin-app.js)
// 完整保留 v3.0.0 全功能並升級：模組化分頁、雙模式總表＋底部共幾份、
// 每週課表循環與單日通知開關、帳務篩選＋四欄差額＋催繳名單、推薦菜單接收站與定了幾天排行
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

// 相容舊版 scrollToSection 呼叫
window.scrollToSection = function (sectionId) {
    const map = {
        adminDateSection: "schedule",
        orderBoardSection: "orders",
        statsSection: "stats",
        planBSection: "crisis"
    };
    if (map[sectionId]) {
        openDashboardTab(map[sectionId]);
    } else {
        switchPage("page-dashboard");
    }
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
        await updateDoc(doc(db, "orders", docId), { paidAmount: newBasePaid, isPaid, notifiedPaid: false });
    } catch (e) {
        showToast("更新金額失敗", "error");
    }
};

window.adminCancelOrder = async function (docId, studentId, paidAmt) {
    const label = formatStudentLabel(studentId);
    const msg = paidAmt > 0
        ? `⚠️ 確定要強制作廢 ${label} 的這筆訂單嗎？\n系統偵測該生已繳 $${paidAmt}，作廢後會自動產生一筆 $${paidAmt} 元的退款紀錄。`
        : `⚠️ 確定要強制作廢 ${label} 的這筆訂單嗎？`;
    if (!confirm(msg)) return;

    try {
        const now = new Date();
        const orderRef = doc(db, "orders", docId);
        const oSnap = await getDoc(orderRef);
        if (!oSnap.exists()) return;

        const existingData = oSnap.data();
        await updateDoc(orderRef, {
            isCancelled: true,
            note: `🚨 [後台強制取消] | ${existingData.note || ""}`
        });

        if (paidAmt > 0) {
            await setDoc(doc(db, "orders", `${todayStr}_adj_${studentId}_${now.getTime()}`), {
                studentId: parseInt(studentId, 10),
                date: todayStr,
                restaurant: "款項調整中心",
                meal: "[事後退款]",
                price: paidAmt,
                paidAmount: paidAmt,
                isPaid: true,
                isCancelled: false,
                note: `金額: $${paidAmt} | 原因: 後台強制取消自動退款`,
                timestamp: now.getTime(),
                timeString: formatTimeNow(),
                isAdjustment: true,
                adjType: "退款",
                targetOrderId: docId
            });
        }

        await logAdminAction("後台強制取消訂單", `作廢了 ${label} 的訂單 (${existingData.meal})${paidAmt > 0 ? `，並退款 $${paidAmt}` : ""}`);
        showToast("訂單已作廢" + (paidAmt > 0 ? `，並自動記錄 $${paidAmt} 退款` : ""), "success");
    } catch (e) {
        showToast("作廢失敗", "error");
    }
};

window.clearTodayOrders = async function () {
    const targetDate = document.getElementById("adminDate").value;
    if (!targetDate) return;
    if (!confirm(`⚠️ 警告：確定要完全清除【${targetDate}】當日的所有訂單嗎？此操作無法復原！`)) return;
    if (!confirm(`再次確認：真的要刪除【${targetDate}】的所有訂單嗎？`)) return;
    try {
        const snap = await getDocs(query(collection(db, "orders"), where("date", "==", targetDate)));
        let count = 0;
        for (const docSnap of snap.docs) {
            if (!docSnap.data().isAdjustment) {
                await deleteDoc(doc(db, "orders", docSnap.id));
                count++;
            }
        }
        await logAdminAction("清除單日訂單", `清除了 ${targetDate} 的 ${count} 筆訂單`);
        showToast(`已清除 ${targetDate} 共 ${count} 筆訂單`, "success");
    } catch (e) {
        showToast("清除失敗", "error");
    }
};

// ==========================================================================
// 5. 推薦菜單接收站（學生提案審核、微調與一鍵上架至雲端菜單庫）
// ==========================================================================

function listenToMenuProposals() {
    if (proposalsUnsubscribe) proposalsUnsubscribe();
    proposalsUnsubscribe = onSnapshot(collection(db, "menuProposals"), (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ docId: d.id, ...d.data() }));
        list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        window.allProposals = list;

        const pendingCount = list.filter((p) => p.status === "pending").length;
        const badge = document.getElementById("proposalPendingBadge");
        const chip = document.getElementById("dashQuickProposalChip");
        if (badge) {
            badge.innerText = pendingCount;
            badge.style.display = pendingCount > 0 ? "inline-flex" : "none";
        }
        if (chip) {
            chip.innerText = `${pendingCount} 筆推薦菜單待審`;
            chip.style.display = pendingCount > 0 ? "inline-flex" : "none";
        }
        renderProposalsListUI();
    });
}

window.loadProposals = async function () {
    try {
        const snap = await getDocs(collection(db, "menuProposals"));
        const list = [];
        snap.forEach((d) => list.push({ docId: d.id, ...d.data() }));
        list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        window.allProposals = list;
        renderProposalsListUI();
    } catch (e) {
        showToast("讀取推薦提案失敗", "error");
    }
};

window.setProposalFilter = function (f) {
    window.proposalFilter = f;
    document.querySelectorAll("#proposalFilterPills .pill").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-pf") === f);
    });
    renderProposalsListUI();
};

function renderProposalsListUI() {
    const container = document.getElementById("proposalsListContainer");
    if (!container) return;

    const all = window.allProposals || [];
    const counts = {
        pending: all.filter((p) => p.status === "pending").length,
        approved: all.filter((p) => p.status === "approved").length,
        rejected: all.filter((p) => p.status === "rejected").length
    };
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
    setTxt("pfCountPending", counts.pending);
    setTxt("pfCountApproved", counts.approved);
    setTxt("pfCountRejected", counts.rejected);
    setTxt("pfCountAll", all.length);

    const list = all.filter((p) => window.proposalFilter === "all" || p.status === window.proposalFilter);
    if (list.length === 0) {
        container.innerHTML = '<div style="padding:26px; text-align:center; color:var(--ink-muted); border:1px dashed var(--border-strong); border-radius:12px;">目前沒有符合此狀態的推薦菜單提案</div>';
        return;
    }

    container.innerHTML = list.map((p) => {
        const stPill = p.status === "approved"
            ? '<span class="status-pill paid">已採納上架</span>'
            : (p.status === "rejected" ? '<span class="status-pill unpaid">已退回</span>' : '<span class="status-pill partial">待審核</span>');
        const typeLabel = p.type === "edit" ? "建議修改現有菜單" : "推薦新增餐廳";
        const itemCount = Array.isArray(p.items) ? p.items.length : 0;

        return `
            <div class="proposal-card">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                    <div>
                        <span class="status-pill info">${typeLabel}</span>
                        <strong style="font-size:16px; margin-left:6px;">${escapeHTML(p.restaurantName || "未命名餐廳")}</strong>
                    </div>
                    ${stPill}
                </div>
                <div style="font-size:13px; color:var(--ink-soft); line-height:1.6;">
                    提案同學：<strong>${escapeHTML(formatStudentLabel(p.studentId))}</strong> ｜ 品項數：<strong>${itemCount}</strong> 項 ｜ 提交時間：${escapeHTML(p.timeString || "")}
                </div>
                ${p.note ? `<div style="font-size:13px; color:var(--ink); margin-top:6px; padding:8px 10px; background:var(--surface-subtle); border-radius:8px;">提案說明：${escapeHTML(p.note)}</div>` : ""}
                ${p.adminReply ? `<div style="font-size:12.5px; color:var(--ink-muted); margin-top:6px;">負責人回覆：${escapeHTML(p.adminReply)}</div>` : ""}
                <div style="display:flex; gap:8px; margin-top:12px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary" style="margin:0; padding:8px 14px; font-size:13px;" onclick="openProposalReviewModal('${escapeHTML(p.docId)}')">
                        ${p.status === "pending" ? "檢視／微調並審核" : "檢視提案明細"}
                    </button>
                    <button type="button" class="btn btn-danger" style="margin:0; padding:8px 12px; font-size:13px;" onclick="deleteProposal('${escapeHTML(p.docId)}')">刪除紀錄</button>
                </div>
            </div>
        `;
    }).join("");
}

window.openProposalReviewModal = function (docId) {
    const p = window.allProposals.find((x) => x.docId === docId);
    if (!p) return;
    reviewingProposal = JSON.parse(JSON.stringify(p));
    const isPending = p.status === "pending";

    document.getElementById("proposalReviewMeta").innerHTML = `
        <div><strong>提案類型：</strong>${p.type === "edit" ? `建議修改現有餐廳（原餐廳：${escapeHTML(p.targetRestaurant || p.restaurantName)}）` : "推薦新增餐廳"}</div>
        <div><strong>提案者：</strong>${escapeHTML(formatStudentLabel(p.studentId))} ｜ <strong>時間：</strong>${escapeHTML(p.timeString || "")}</div>
        ${p.note ? `<div><strong>說明：</strong>${escapeHTML(p.note)}</div>` : ""}
    `;
    const nameEl = document.getElementById("propReviewRestName");
    const replyEl = document.getElementById("propReviewAdminReply");
    nameEl.value = p.restaurantName || "";
    nameEl.disabled = !isPending;
    replyEl.value = p.adminReply || "";
    replyEl.disabled = !isPending;
    document.getElementById("btnAddPropReviewRow").style.display = isPending ? "inline-flex" : "none";

    renderProposalReviewRowsUI(isPending);

    document.getElementById("proposalReviewActions").innerHTML = isPending
        ? `
            <button type="button" class="btn btn-primary" id="btnApproveProposal" style="flex:2; margin:0;" onclick="approveProposal()">核准並發布至雲端菜單</button>
            <button type="button" class="btn btn-danger" style="flex:1; margin:0;" onclick="rejectProposal()">退回提案</button>
            <button type="button" class="btn btn-secondary" style="flex:1; margin:0;" onclick="closeProposalReviewModal()">關閉</button>
        `
        : `<button type="button" class="btn btn-secondary btn-full" style="margin:0;" onclick="closeProposalReviewModal()">關閉視窗</button>`;

    document.getElementById("proposalReviewModal").classList.add("active");
};

window.closeProposalReviewModal = function () {
    document.getElementById("proposalReviewModal").classList.remove("active");
    reviewingProposal = null;
};

function renderProposalReviewRowsUI(editable = true) {
    const wrap = document.getElementById("proposalReviewRows");
    const items = reviewingProposal?.items || [];
    if (items.length === 0) {
        wrap.innerHTML = '<div style="color:var(--ink-muted); font-size:13px; padding:10px 0;">無品項資料</div>';
        return;
    }
    const dis = editable ? "" : "disabled";
    wrap.innerHTML = items.map((it, idx) => `
        <div class="schedule-week-row" style="gap:6px; padding:8px 10px;" data-pr-idx="${idx}">
            <input type="text" data-pf="category" value="${escapeHTML(it.category || "主食類")}" placeholder="分類" style="margin:0; flex:1 1 85px; padding:7px 9px; font-size:13px;" ${dis}>
            <input type="text" data-pf="name" value="${escapeHTML(it.name || "")}" placeholder="品項名稱" style="margin:0; flex:2 1 130px; padding:7px 9px; font-size:13px; font-weight:600;" ${dis}>
            <input type="number" data-pf="price" value="${ceilPrice(it.price)}" min="0" placeholder="價格" style="margin:0; width:76px; padding:7px; font-size:13px; text-align:center;" ${dis}>
            <input type="text" data-pf="options" value="${escapeHTML(it.options || "")}" placeholder="客製化(頓號分隔)" style="margin:0; flex:2 1 130px; padding:7px 9px; font-size:13px;" ${dis}>
            ${editable ? `<button type="button" class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border);" onclick="removeProposalReviewRow(${idx})">✕</button>` : ""}
        </div>
    `).join("");
}

function captureProposalRowsFromDOM() {
    if (!reviewingProposal) return;
    const rows = document.querySelectorAll("#proposalReviewRows [data-pr-idx]");
    reviewingProposal.items = Array.from(rows).map((row) => ({
        category: sanitizeInput(row.querySelector('[data-pf="category"]').value, 50) || "主食類",
        name: sanitizeInput(row.querySelector('[data-pf="name"]').value, 60),
        price: parseFloat(row.querySelector('[data-pf="price"]').value),
        options: sanitizeInput(row.querySelector('[data-pf="options"]').value, 160)
    }));
}

window.addProposalReviewRow = function () {
    captureProposalRowsFromDOM();
    if (!reviewingProposal.items) reviewingProposal.items = [];
    reviewingProposal.items.push({ category: "主食類", name: "", price: 0, options: "" });
    renderProposalReviewRowsUI(true);
};

window.removeProposalReviewRow = function (idx) {
    captureProposalRowsFromDOM();
    reviewingProposal.items.splice(idx, 1);
    renderProposalReviewRowsUI(true);
};

function compileRestaurantPayload(rName, modules, menu) {
    const modDict = {};
    (modules || []).forEach((m) => { modDict[m.id] = m; });
    const modUsageMap = {};

    menu.forEach((cat) => {
        cat.items = (cat.items || []).filter((it) => it.name && it.name.trim() !== "");
        cat.items.forEach((item) => {
            const excluded = item.excludedModIds || [];
            const effectiveCatMods = (cat.modIds || []).filter((id) => !excluded.includes(id));
            const combinedModIds = [...new Set([...effectiveCatMods, ...(item.modIds || [])])];

            let compiledHTML = "";
            combinedModIds.forEach((mId, gIdx) => {
                const g = modDict[mId];
                if (!g || !g.options || g.options.length === 0) return;
                if (!modUsageMap[mId]) modUsageMap[mId] = new Set();
                modUsageMap[mId].add(item.name);

                const isRadio = g.type === "radio_opt" || g.type === "radio_req" || g.type === "radio";
                const typeStr = isRadio ? "radio" : "checkbox";
                const groupName = isRadio ? ` name="opt_${escapeHTML(item.name)}_{idx}_${gIdx}"` : "";

                compiledHTML += `<div>\n`;
                compiledHTML += `    <div class="opt-section-title">🔹 ${escapeHTML(g.title)}</div>\n`;
                compiledHTML += `    <div class="chip-group">\n`;
                if (g.type === "radio_opt" || g.type === "radio") {
                    compiledHTML += `        <label class="custom-chip"><input type="radio"${groupName} value="預設(無)" data-price="0" checked>預設(無)</label>\n`;
                }
                g.options.forEach((opt, oIdx) => {
                    if (!opt.name) return;
                    const safeOpt = escapeHTML(opt.name);
                    const pr = ceilPrice(opt.price);
                    const labelTxt = pr > 0 ? `${safeOpt} +$${pr}` : safeOpt;
                    const excludeCls = opt.name.includes("不要") || opt.name.includes("無") ? " exclude" : "";
                    const reqCheck = g.type === "radio_req" && oIdx === 0 ? " checked" : "";
                    compiledHTML += `        <label class="custom-chip${excludeCls}"><input type="${typeStr}"${groupName} value="${safeOpt}" data-price="${pr}"${reqCheck}>${labelTxt}</label>\n`;
                });
                compiledHTML += `    </div>\n</div>\n`;
            });
            item.optionsHtml = compiledHTML;
            item.isUnavailable = Boolean(item.isUnavailable);
        });
    });

    let fallbackRestOptions = "";
    (modules || []).forEach((g, gIdx) => {
        if (!g.options || g.options.length === 0) return;
        const matchedItems = modUsageMap[g.id] ? Array.from(modUsageMap[g.id]) : [];
        if (matchedItems.length === 0) return;
        const isRadio = g.type === "radio_opt" || g.type === "radio_req" || g.type === "radio";
        const typeStr = isRadio ? "radio" : "checkbox";
        const groupName = isRadio ? ` name="opt_global_${gIdx}_{idx}"` : "";

        fallbackRestOptions += `<div data-match="${escapeHTML(matchedItems.join(","))}">\n`;
        fallbackRestOptions += `    <div class="opt-section-title">🔹 ${escapeHTML(g.title)}</div>\n`;
        fallbackRestOptions += `    <div class="chip-group">\n`;
        if (g.type === "radio_opt" || g.type === "radio") {
            fallbackRestOptions += `        <label class="custom-chip"><input type="radio"${groupName} value="預設(無)" data-price="0" checked>預設(無)</label>\n`;
        }
        g.options.forEach((opt, oIdx) => {
            if (!opt.name) return;
            const safeOpt = escapeHTML(opt.name);
            const pr = ceilPrice(opt.price);
            const labelTxt = pr > 0 ? `${safeOpt} +$${pr}` : safeOpt;
            const excludeCls = opt.name.includes("不要") || opt.name.includes("無") ? " exclude" : "";
            const reqCheck = g.type === "radio_req" && oIdx === 0 ? " checked" : "";
            fallbackRestOptions += `        <label class="custom-chip${excludeCls}"><input type="${typeStr}"${groupName} value="${safeOpt}" data-price="${pr}"${reqCheck}>${labelTxt}</label>\n`;
        });
        fallbackRestOptions += `    </div>\n</div>\n`;
    });

    return { name: rName, menu, options: fallbackRestOptions, v27_modules: modules };
}

window.approveProposal = async function () {
    const btn = document.getElementById("btnApproveProposal");
    captureProposalRowsFromDOM();
    const rName = sanitizeInput(document.getElementById("propReviewRestName").value, 80);
    const reply = sanitizeInput(document.getElementById("propReviewAdminReply").value, 160) || "已審核通過並上架至雲端菜單庫！";

    if (!rName) return showToast("餐廳名稱不可為空", "warning");
    if (!reviewingProposal.items || reviewingProposal.items.length === 0) return showToast("請至少保留一筆有效品項", "warning");

    for (let i = 0; i < reviewingProposal.items.length; i++) {
        const it = reviewingProposal.items[i];
        if (!it.name) return showToast(`第 ${i + 1} 列品項名稱不可空白`, "warning");
        if (!Number.isFinite(it.price) || it.price < 0) return showToast(`「${it.name}」價格不可為負數或空白`, "warning");
    }

    await withLoadingLock(btn, async () => {
        const modules = [];
        const optSigToModId = {};
        const catMap = new Map();

        reviewingProposal.items.forEach((row) => {
            const catName = row.category || "主食類";
            if (!catMap.has(catName)) catMap.set(catName, { category: catName, modIds: [], items: [] });
            const itemModIds = [];
            if (row.options && row.options.trim()) {
                const parsedOpts = row.options.split(/[、,，/]/).map((s) => s.trim()).filter(Boolean).map((raw) => {
                    const m = raw.match(/^(.+?)\s*\+\s*\$?(\d+)$/);
                    return m ? { name: m[1].trim(), price: ceilPrice(m[2]) } : { name: raw, price: 0 };
                });
                if (parsedOpts.length > 0) {
                    const sig = JSON.stringify(parsedOpts);
                    if (!optSigToModId[sig]) {
                        const mId = `mod_prop_${Date.now()}_${modules.length}`;
                        optSigToModId[sig] = mId;
                        modules.push({ id: mId, title: "客製化選項", type: "checkbox", options: parsedOpts });
                    }
                    itemModIds.push(optSigToModId[sig]);
                }
            }
            catMap.get(catName).items.push({
                name: row.name,
                price: ceilPrice(row.price),
                modIds: itemModIds,
                excludedModIds: [],
                isUnavailable: false
            });
        });

        const payload = compileRestaurantPayload(rName, modules, Array.from(catMap.values()));
        await setDoc(doc(db, "restaurants", rName), payload);
        await updateDoc(doc(db, "menuProposals", reviewingProposal.docId), {
            status: "approved",
            adminReply: reply,
            reviewedAt: Date.now()
        });

        await logAdminAction("核准推薦菜單", `已核准 ${formatStudentLabel(reviewingProposal.studentId)} 的提案並發布餐廳：${rName}`);
        closeProposalReviewModal();
        await loadCloudMenus();
        showToast(`已核准「${rName}」並正式上架至雲端菜單庫！`, "success", 3200);
    }, "核准並上架中...");
};

window.rejectProposal = async function () {
    if (!reviewingProposal) return;
    const reply = sanitizeInput(document.getElementById("propReviewAdminReply").value, 160) || "暫不採用此菜單提案";
    try {
        await updateDoc(doc(db, "menuProposals", reviewingProposal.docId), {
            status: "rejected",
            adminReply: reply,
            reviewedAt: Date.now()
        });
        await logAdminAction("退回推薦菜單", `退回了 ${formatStudentLabel(reviewingProposal.studentId)} 的提案（${reviewingProposal.restaurantName}）`);
        closeProposalReviewModal();
        showToast("已退回該筆推薦菜單提案", "info");
    } catch (e) {
        showToast("退回失敗", "error");
    }
};

window.deleteProposal = async function (docId) {
    if (!confirm("確定要刪除此筆推薦提案紀錄嗎？")) return;
    try {
        await deleteDoc(doc(db, "menuProposals", docId));
        showToast("已刪除提案紀錄", "success");
    } catch (e) {
        showToast("刪除失敗", "error");
    }
};

// ==========================================================================
// 6. 危機處理：後台模擬前台點餐 ＋ 最終確認名單
// ==========================================================================

function getItemOptionsHtmlForPlanB(restData, itemName) {
    let itemOptsHtml = "";
    let hasItemSpecific = false;
    (restData.menu || []).forEach((cat) => {
        (cat.items || []).forEach((it) => {
            if (it.name === itemName && it.optionsHtml !== undefined) {
                hasItemSpecific = true;
                itemOptsHtml = it.optionsHtml || "";
            }
        });
    });
    if (!hasItemSpecific && restData.options) {
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = restData.options;
        tempDiv.querySelectorAll("[data-match]").forEach((block) => {
            const keywords = block.getAttribute("data-match").split(",");
            if (!keywords.some((kw) => itemName.includes(kw.trim()))) block.remove();
        });
        itemOptsHtml = tempDiv.innerHTML;
    }
    return itemOptsHtml;
}

window.renderPlanBMenu = function () {
    const restName = document.getElementById("planBRestaurant").value;
    const ws = document.getElementById("planBMenuWorkspace");
    if (!restName || !window.cloudRestaurantDB[restName]) {
        ws.style.display = "none";
        return;
    }

    planBCart = {};
    ws.style.display = "block";
    const rd = window.cloudRestaurantDB[restName];
    let html = "";

    (rd.menu || []).forEach((cat) => {
        html += `<div style="font-size:14px; font-weight:800; color:var(--ink); margin:12px 0 8px 0; border-bottom:1px solid var(--border); padding-bottom:4px;">${escapeHTML(cat.category)}</div>`;
        (cat.items || []).forEach((it) => {
            const encodedName = encodeURIComponent(it.name);
            const unavailTag = it.isUnavailable ? ' <span style="font-size:11px; color:var(--danger);">(平時暫不開放)</span>' : "";
            html += `
                <div class="menu-item" style="padding:10px 12px; margin-bottom:8px;">
                    <div>
                        <div class="item-name" style="font-size:14.5px;">${escapeHTML(it.name)}${unavailTag}</div>
                        <div class="item-price" style="font-size:13px;">$${ceilPrice(it.price)}</div>
                    </div>
                    <div class="qty-controls">
                        <button type="button" class="qty-btn" onclick="updatePlanBCart('${encodedName}', ${ceilPrice(it.price)}, -1)"><span class="material-symbols-outlined" style="margin:0;font-size:18px;">remove</span></button>
                        <span class="qty-display" data-pb-qty="${encodedName}">0</span>
                        <button type="button" class="qty-btn plus" onclick="updatePlanBCart('${encodedName}', ${ceilPrice(it.price)}, 1)"><span class="material-symbols-outlined" style="margin:0;font-size:18px;">add</span></button>
                    </div>
                </div>
            `;
        });
    });

    document.getElementById("planBMenuList").innerHTML = html || '<div style="color:var(--ink-muted);">此餐廳尚無菜單</div>';
    document.getElementById("planBGlobalNote").value = "";
    renderPlanBCustomizations();
};

window.updatePlanBCart = function (encodedName, price, delta) {
    const name = decodeURIComponent(encodedName);
    if (!planBCart[name]) planBCart[name] = { p: price, q: 0 };
    planBCart[name].q = Math.max(0, planBCart[name].q + delta);
    document.querySelectorAll(`[data-pb-qty="${encodedName}"]`).forEach((el) => {
        el.innerText = planBCart[name].q;
    });
    renderPlanBCustomizations();
};

function renderPlanBCustomizations() {
    const restName = document.getElementById("planBRestaurant").value;
    const rd = window.cloudRestaurantDB[restName] || { menu: [], options: "" };
    const custWrap = document.getElementById("planBCustWrapper");
    const custBox = document.getElementById("planBCustContainer");

    let ch = "";
    let hasAny = false;

    Object.entries(planBCart).forEach(([name, info]) => {
        if (info.q <= 0) return;
        hasAny = true;
        const rawOptHtml = getItemOptionsHtmlForPlanB(rd, name);
        for (let i = 0; i < info.q; i++) {
            const safeNameAttr = escapeHTML(name);
            const optHtml = rawOptHtml
                .replace(/<input type="checkbox"/g, `<input type="checkbox" onchange="recalcPlanBTotal()" data-pb-meal="${safeNameAttr}" data-pb-idx="${i}"`)
                .replace(/<input type="radio"/g, `<input type="radio" onchange="recalcPlanBTotal()" data-pb-meal="${safeNameAttr}" data-pb-idx="${i}"`)
                .replace(/\{idx\}/g, `pb_${i}`);

            ch += `<div style="background:var(--surface-solid); border:1px solid var(--border); border-radius:10px; padding:12px; margin-bottom:10px;">`;
            ch += `<div style="font-weight:700; font-size:14px; margin-bottom:6px;">${escapeHTML(name)} <span style="color:var(--ink-muted); font-size:12.5px;">(第 ${i + 1} 份)</span></div>`;
            ch += optHtml.trim() ? optHtml : '<div style="font-size:12.5px; color:var(--ink-muted);">此品項無客製化選項</div>';
            ch += `</div>`;
        }
    });

    custWrap.style.display = hasAny ? "block" : "none";
    custBox.innerHTML = ch;
    recalcPlanBTotal();
}

window.recalcPlanBTotal = function () {
    let basePrice = 0;
    const mealArr = [];
    Object.entries(planBCart).forEach(([name, info]) => {
        if (info.q > 0) {
            basePrice += info.p * info.q;
            mealArr.push(`${name} x${info.q}`);
        }
    });

    let extraPrice = 0;
    const custMap = {};
    document.querySelectorAll('#planBCustContainer input[type="checkbox"]:checked, #planBCustContainer input[type="radio"]:checked').forEach((inp) => {
        if (!inp.value.includes("預設")) {
            extraPrice += ceilPrice(inp.getAttribute("data-price") || 0);
            const key = `${inp.getAttribute("data-pb-meal")}(第${parseInt(inp.getAttribute("data-pb-idx"), 10) + 1}份)`;
            if (!custMap[key]) custMap[key] = [];
            custMap[key].push(inp.value);
        }
    });

    const unitPrice = ceilPrice(basePrice + extraPrice);
    const notes = [];
    Object.entries(custMap).forEach(([k, arr]) => notes.push(`${k}: ${arr.join(", ")}`));
    const gNote = sanitizeInput(document.getElementById("planBGlobalNote").value, 120);
    if (gNote) notes.push(`全單備註: ${gNote}`);

    document.getElementById("planBPriceDisplay").innerText = unitPrice;
    document.getElementById("planBSelectedSummary").innerText = mealArr.length
        ? `${mealArr.join("、")}${notes.length ? `（${notes.join(" / ")}）` : ""}`
        : "尚未選擇餐點";

    return {
        restaurant: document.getElementById("planBRestaurant").value,
        meal: mealArr.join(", "),
        note: notes.join(" | "),
        price: unitPrice
    };
};

window.openPlanBConfirmModal = async function () {
    const payload = window.recalcPlanBTotal();
    if (!payload.restaurant || !payload.meal || payload.price <= 0) {
        return showToast("請先在上方選擇至少一項備案餐點！", "warning");
    }

    planBPreparedPayload = payload;
    const todayOrdersMap = {};
    const adjMap = {};

    try {
        const [oSnap, adjSnap] = await Promise.all([
            getDocs(query(collection(db, "orders"), where("date", "==", todayStr))),
            getDocs(query(
                collection(db, "orders"),
                where("targetOrderId", ">=", `${todayStr}_`),
                where("targetOrderId", "<=", `${todayStr}_\uf8ff`)
            ))
        ]);

        adjSnap.forEach((d) => {
            const a = d.data();
            if (a.isAdjustment) {
                const v = a.adjType === "補收" ? ceilPrice(a.price) : -ceilPrice(a.price);
                adjMap[a.targetOrderId] = (adjMap[a.targetOrderId] || 0) + v;
            }
        });

        oSnap.forEach((d) => {
            const o = d.data();
            if (!o.isCancelled && !o.isAdjustment) {
                todayOrdersMap[parseInt(o.studentId, 10)] = { ...o, docId: d.id };
            }
        });
    } catch (e) {
        return showToast("讀取今日名單失敗，請確認網路連線", "error");
    }

    planBConfirmList = STUDENT_IDS.map((sid) => {
        const orig = todayOrdersMap[sid];
        if (orig) {
            const basePaid = orig.paidAmount !== undefined ? ceilPrice(orig.paidAmount) : (orig.isPaid ? ceilPrice(orig.price) : 0);
            const alreadyPaid = basePaid + (adjMap[orig.docId] || 0);
            return {
                studentId: sid,
                hadOrder: true,
                included: true,
                docId: orig.docId,
                origMeal: orig.meal || "",
                origPrice: ceilPrice(orig.price),
                origBasePaid: basePaid,
                alreadyPaid,
                origNote: orig.note || ""
            };
        }
        return {
            studentId: sid,
            hadOrder: false,
            included: false,
            docId: `${todayStr}_${sid}`,
            origMeal: "",
            origPrice: 0,
            origBasePaid: 0,
            alreadyPaid: 0,
            origNote: ""
        };
    });

    document.getElementById("planBConfirmSummary").innerHTML = `
        <div><strong>備案店家：</strong>${escapeHTML(payload.restaurant)}</div>
        <div><strong>統一餐點：</strong>${escapeHTML(payload.meal)}</div>
        ${payload.note ? `<div><strong>統一客製：</strong>${escapeHTML(payload.note)}</div>` : ""}
        <div style="margin-top:4px;"><strong>每人統一單價：</strong><span class="num" style="color:var(--danger);font-size:18px;font-weight:800;">$${payload.price}</span></div>
    `;

    renderPlanBConfirmListUI();
    document.getElementById("planBConfirmModal").classList.add("active");
};

window.closePlanBConfirmModal = function () {
    document.getElementById("planBConfirmModal").classList.remove("active");
};

window.togglePlanBStudent = function (studentId) {
    const entry = planBConfirmList.find((x) => x.studentId === studentId);
    if (!entry) return;
    entry.included = !entry.included;
    renderPlanBConfirmListUI();
};

function renderPlanBConfirmListUI() {
    const newPrice = planBPreparedPayload.price;
    let includedCount = 0;
    let optedOutCount = 0;
    let newlyJoinedCount = 0;
    let totalCollectDiff = 0;
    let totalRefundDiff = 0;

    let origHtml = "";
    let nonOrigHtml = "";

    planBConfirmList.forEach((row) => {
        if (row.included) includedCount++;
        if (row.hadOrder && !row.included) optedOutCount++;
        if (!row.hadOrder && row.included) newlyJoinedCount++;

        const label = escapeHTML(formatStudentLabel(row.studentId));
        let rowCls = "planb-confirm-row";
        let diffBadge = "";
        let subInfo = "";

        if (row.hadOrder && row.included) {
            rowCls += " included";
            const diff = newPrice - row.alreadyPaid;
            if (diff > 0) totalCollectDiff += diff;
            if (diff < 0) totalRefundDiff += Math.abs(diff);
            subInfo = `原訂：${escapeHTML(row.origMeal)}（原價 $${row.origPrice}，已繳 $${row.alreadyPaid}）`;
            if (diff > 0) diffBadge = `<span class="status-pill partial">需補繳 $${diff}</span>`;
            else if (diff < 0) diffBadge = `<span class="status-pill overpaid">應退款 $${Math.abs(diff)}</span>`;
            else diffBadge = '<span class="status-pill paid">免補退 $0</span>';
        } else if (row.hadOrder && !row.included) {
            rowCls += " opted-out";
            totalRefundDiff += row.alreadyPaid;
            subInfo = `原訂：${escapeHTML(row.origMeal)}（原已繳 $${row.alreadyPaid}）`;
            diffBadge = row.alreadyPaid > 0
                ? `<span class="status-pill unpaid">口頭退出作廢（轉應退 $${row.alreadyPaid}）</span>`
                : '<span class="status-pill unpaid">口頭退出作廢（$0）</span>';
        } else if (!row.hadOrder && row.included) {
            rowCls += " included";
            totalCollectDiff += newPrice;
            subInfo = "原未訂餐 → 現場臨時加入改訂";
            diffBadge = `<span class="status-pill info">臨時加入・應繳 $${newPrice}</span>`;
        } else {
            subInfo = "未訂餐";
            diffBadge = '<span style="font-size:12.5px;color:var(--ink-muted);">不參加</span>';
        }

        const itemHtml = `
            <label class="${rowCls}" style="cursor:pointer;">
                <div style="display:flex; align-items:center; gap:10px; flex:1;">
                    <input type="checkbox" ${row.included ? "checked" : ""} onchange="togglePlanBStudent(${row.studentId})" style="width:20px; height:20px; margin:0; accent-color:var(--ink); flex-shrink:0;">
                    <div>
                        <div style="font-weight:800; font-size:15px;">${label}</div>
                        <div style="font-size:12.5px; color:var(--ink-soft);">${subInfo}</div>
                    </div>
                </div>
                <div>${diffBadge}</div>
            </label>
        `;

        if (row.hadOrder) origHtml += itemHtml;
        else nonOrigHtml += itemHtml;
    });

    document.getElementById("planBConfirmStats").innerHTML = `
        <span class="status-pill info">確認改訂：${includedCount} 人（總額 $${includedCount * newPrice}）</span>
        <span class="status-pill partial">全班待補收：$${totalCollectDiff}</span>
        <span class="status-pill overpaid">全班待退還：$${totalRefundDiff}</span>
        <span class="status-pill unpaid">現場退出：${optedOutCount} 人</span>
        <span class="status-pill paid">臨時加入：${newlyJoinedCount} 人</span>
    `;
    document.getElementById("planBOrigList").innerHTML = origHtml || '<div style="font-size:13px; color:var(--ink-muted); padding:6px 0;">今日原本無人訂餐</div>';
    document.getElementById("planBNonOrigList").innerHTML = nonOrigHtml;
}

window.executePlanBFinal = async function () {
    const btn = document.getElementById("btnExecutePlanBFinal");
    const payload = planBPreparedPayload;
    const includedList = planBConfirmList.filter((r) => r.included);

    if (includedList.length === 0) {
        return showToast("名單中沒有任何參加改訂的人員！", "warning");
    }

    if (!confirm(`⚠️ 最後確認 ⚠️\n\n即將把確認名單套用至今日訂單（共 ${includedList.length} 人改訂 [${payload.restaurant}] ${payload.meal}），並鎖定前台常規點餐與發布廣播！\n\n確定立即執行？`)) {
        return;
    }

    await withLoadingLock(btn, async () => {
        const now = new Date();
        const ts = now.getTime();
        const timeStr = formatTimeNow();
        let convertedCount = 0;
        let optOutCount = 0;
        let optInCount = 0;

        for (const row of planBConfirmList) {
            if (row.hadOrder && row.included) {
                const diff = payload.price - row.alreadyPaid;
                const diffTag = diff > 0 ? `需補繳 $${diff}` : (diff < 0 ? `應退款 $${Math.abs(diff)}` : "已結清 $0");
                const noteParts = [`🚨 備案改訂(${diffTag})`];
                if (payload.note) noteParts.push(payload.note);
                await updateDoc(doc(db, "orders", row.docId), {
                    restaurant: payload.restaurant,
                    meal: payload.meal,
                    price: payload.price,
                    previousPrice: row.origPrice,
                    previousMeal: row.origMeal,
                    note: noteParts.join(" | "),
                    isPaid: row.alreadyPaid >= payload.price,
                    isModified: true
                });
                convertedCount++;
            } else if (row.hadOrder && !row.included) {
                await updateDoc(doc(db, "orders", row.docId), {
                    isCancelled: true,
                    note: `🚨 [備案現場口頭退出] | ${row.origNote}`
                });
                optOutCount++;
            } else if (!row.hadOrder && row.included) {
                const noteParts = [`🚨 備案現場加入(應繳 $${payload.price})`];
                if (payload.note) noteParts.push(payload.note);
                await setDoc(doc(db, "orders", row.docId), {
                    studentId: row.studentId,
                    date: todayStr,
                    restaurant: payload.restaurant,
                    meal: payload.meal,
                    price: payload.price,
                    note: noteParts.join(" | "),
                    paidAmount: 0,
                    isPaid: false,
                    notifiedPaid: false,
                    isCancelled: false,
                    isModified: false,
                    timestamp: ts,
                    timeString: timeStr
                });
                optInCount++;
            }
        }

        await setDoc(doc(db, "system", "announcement"), {
            date: todayStr,
            time: `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`,
            message: `🚨 【緊急通知】今日午餐啟動備案！全班改訂【${payload.restaurant} - ${payload.meal}】（$${payload.price}）。已完成最終確認名單統計，請於下方核對補退款狀態！`,
            isPlanB: true,
            planBRestaurant: payload.restaurant,
            planBMeal: payload.meal,
            planBPrice: payload.price
        });

        await setDoc(doc(db, "system", "settings"), { planBLocked: true }, { merge: true });
        document.getElementById("unlockFrontendBtn").style.display = "inline-flex";

        await logAdminAction(
            "啟動備案機制",
            `[${payload.restaurant}] ${payload.meal} ($${payload.price})｜轉換 ${convertedCount} 人、退出 ${optOutCount} 人、臨時加入 ${optInCount} 人`
        );

        closePlanBConfirmModal();
        showToast(`備案啟動完成！轉換 ${convertedCount} 人・退出 ${optOutCount} 人・加入 ${optInCount} 人`, "success", 4000);
    }, "套用備案名單中...");
};

// ==========================================================================
// 7. 班級付款總情形、學生紀錄與事後退補中心
// ==========================================================================

window.loadLedger = async function () {
    document.getElementById("ledgerTableBody").innerHTML = '<tr><td colspan="5">計算中...</td></tr>';
    try {
        const snap = await getDocs(collection(db, "orders"));
        const ledger = {};
        STUDENT_IDS.forEach((i) => { ledger[i] = { debt: 0, paid: 0 }; });

        snap.forEach((d) => {
            const o = d.data();
            const sIdx = parseInt(o.studentId, 10);
            if (!ledger[sIdx]) ledger[sIdx] = { debt: 0, paid: 0 };
            const safePrice = o.isCancelled ? 0 : ceilPrice(o.price);
            const paidAmt = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? safePrice : 0);

            if (o.isAdjustment) {
                if (o.adjType === "退款") ledger[sIdx].paid -= ceilPrice(o.price);
                else ledger[sIdx].paid += ceilPrice(o.price);
            } else {
                ledger[sIdx].debt += safePrice;
                ledger[sIdx].paid += paidAmt;
            }
        });

        let html = "";
        let sumDebt = 0;
        let sumPaid = 0;

        STUDENT_IDS.forEach((id) => {
            const s = ledger[id];
            const balance = s.debt - s.paid;
            sumDebt += s.debt;
            sumPaid += s.paid;

            const finalStatus = balance > 0
                ? `<span class="status-pill partial">催繳 $${balance}</span>`
                : (balance < 0 ? `<span class="status-pill overpaid">應退款 $${Math.abs(balance)}</span>` : '<span class="status-pill paid">結清</span>');

            const label = escapeHTML(formatStudentLabel(id));
            html += `<tr>
                <td><button class="btn-school" onclick="switchPage('page-student-records'); loadStudentRecords('${id}')"><strong>${label}</strong></button></td>
                <td>$${s.debt}</td>
                <td style="font-weight:700;">$${s.paid}</td>
                <td>${finalStatus}</td>
                <td><button class="btn-school" onclick="prepareAdjustment(${id})">事後退補</button></td>
            </tr>`;
        });

        const totalBalance = sumDebt - sumPaid;
        const totalStatus = totalBalance > 0
            ? `<span style="color:#ffd43b;font-weight:700;">總催繳 $${totalBalance}</span>`
            : (totalBalance < 0 ? `<span style="color:#ffc9c9;font-weight:700;">總應退 $${Math.abs(totalBalance)}</span>` : '<span style="color:#b7e4c7;font-weight:700;">完美結清</span>');

        html += `<tr style="background:var(--header-bg); color:var(--header-ink);">
            <td><strong>全班合計</strong></td>
            <td style="font-weight:700;">$${sumDebt}</td>
            <td style="font-weight:700;">$${sumPaid}</td>
            <td colspan="2" style="text-align:left; padding-left:16px;">${totalStatus}</td>
        </tr>`;

        document.getElementById("ledgerTableBody").innerHTML = html;
    } catch (e) {
        document.getElementById("ledgerTableBody").innerHTML = '<tr><td colspan="5" style="color:var(--danger);">載入失敗</td></tr>';
    }
};

window.clearAllOrdersAndLedger = async function () {
    if (!confirm("⚠️ 嚴重警告：這將會刪除【所有日期】的訂單紀錄，並將班級帳務完全歸零！確定繼續嗎？")) return;
    if (!confirm("再次確認：資料刪除後無法復原（建議先至「資料匯出與快照備份」下載備份），真的要清除嗎？")) return;
    try {
        const snapshot = await getDocs(collection(db, "orders"));
        let count = 0;
        for (const docSnap of snapshot.docs) {
            await deleteDoc(doc(db, "orders", docSnap.id));
            count++;
        }
        await logAdminAction("⚠️ 危險操作", `刪除了系統中所有 ${count} 筆歷史訂單與帳務紀錄`);
        showToast(`已刪除 ${count} 筆紀錄，帳務已歸零`, "success");
        loadLedger();
    } catch (e) {
        showToast("清除失敗", "error");
    }
};

window.prepareAdjustment = function (studentId) {
    document.getElementById("adjStudentId").value = studentId;
    switchPage("page-adjustment");
    loadUnsettledOrders();
};

window.loadUnsettledOrders = async function () {
    const studentId = document.getElementById("adjStudentId").value;
    const targetSelect = document.getElementById("adjTargetOrder");
    if (!studentId) {
        targetSelect.innerHTML = '<option value="">請先選擇上方座號...</option>';
        return;
    }
    targetSelect.innerHTML = '<option value="">掃描歷史紀錄中...</option>';
    try {
        const snap = await getDocs(query(collection(db, "orders"), where("studentId", "==", parseInt(studentId, 10))));
        const normals = [];
        const adjs = [];
        snap.forEach((docSnap) => {
            const o = docSnap.data();
            o.docId = docSnap.id;
            if (o.isAdjustment) adjs.push(o);
            else normals.push(o);
        });

        const adjMap = {};
        adjs.forEach((a) => {
            if (a.targetOrderId && a.targetOrderId !== "manual") {
                const val = a.adjType === "補收" ? ceilPrice(a.price) : -ceilPrice(a.price);
                adjMap[a.targetOrderId] = (adjMap[a.targetOrderId] || 0) + val;
            }
        });

        let html = '<option value="">-- 請選擇有落差的歷史紀錄 (或選最下方手動) --</option>';
        let hasUnsettled = false;
        normals.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).forEach((o) => {
            const targetPrice = o.isCancelled ? 0 : ceilPrice(o.price);
            const paid = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? targetPrice : 0);
            const diff = paid - targetPrice + (adjMap[o.docId] || 0);
            if (diff !== 0) {
                hasUnsettled = true;
                const type = diff < 0 ? "補收" : "退款";
                const amt = Math.abs(diff);
                const mealStr = o.isCancelled ? "[作廢]" : `[${o.restaurant || ""}] ${(o.meal || "").substring(0, 12)}`;
                const noteStr = `結清 ${o.date} ${mealStr} 的${type}款項`;
                html += `<option value="${escapeHTML(o.docId)}" data-type="${type}" data-amt="${amt}" data-note="${escapeHTML(noteStr)}">${escapeHTML(o.date)} | ${escapeHTML(mealStr)} | 應${type} $${amt}</option>`;
            }
        });

        if (!hasUnsettled) html += '<option value="" disabled>此座號目前帳務完美結清！無歷史落差</option>';
        html += '<option value="manual">手動純現金調整（無對應特定紀錄）</option>';
        targetSelect.innerHTML = html;

        document.getElementById("adjType").value = "補收";
        document.getElementById("adjAmount").value = "";
        document.getElementById("adjNote").value = "";
    } catch (e) {
        targetSelect.innerHTML = '<option value="">讀取失敗</option>';
    }
};

window.handleTargetOrderChange = function () {
    const sel = document.getElementById("adjTargetOrder");
    const opt = sel.options[sel.selectedIndex];
    if (opt && opt.value && opt.value !== "manual") {
        document.getElementById("adjType").value = opt.getAttribute("data-type");
        document.getElementById("adjAmount").value = opt.getAttribute("data-amt");
        document.getElementById("adjNote").value = opt.getAttribute("data-note");
    } else if (opt && opt.value === "manual") {
        document.getElementById("adjAmount").value = "";
        document.getElementById("adjNote").value = "";
    }
};

window.submitAdjustment = async function () {
    const btn = document.getElementById("btnSubmitAdj");
    await withLoadingLock(btn, async () => {
        const studentId = parseInt(document.getElementById("adjStudentId").value, 10);
        const targetOrderId = document.getElementById("adjTargetOrder").value;
        const type = document.getElementById("adjType").value;
        const amount = ceilPrice(document.getElementById("adjAmount").value);
        const note = sanitizeInput(document.getElementById("adjNote").value, 160) || "無";

        if (!studentId || amount <= 0) return showToast("請選擇座號並輸入有效金額！", "warning");
        if (!targetOrderId) return showToast("請選擇上方歷史紀錄或手動調整！", "warning");

        const now = new Date();
        await setDoc(doc(db, "orders", `${todayStr}_adj_${studentId}_${now.getTime()}`), {
            studentId,
            date: todayStr,
            restaurant: "款項調整中心",
            meal: type === "補收" ? "[事後補收]" : "[事後退款]",
            price: amount,
            paidAmount: amount,
            isPaid: true,
            isCancelled: false,
            note: `金額: $${amount} | 原因: ${note}`,
            timestamp: now.getTime(),
            timeString: formatTimeNow(),
            isAdjustment: true,
            adjType: type,
            targetOrderId
        });

        await logAdminAction("事後退補", `對 ${formatStudentLabel(studentId)} 執行 ${type} $${amount}，備註: ${note}`);
        showToast(`已為 ${formatStudentLabel(studentId)} 執行 ${type} $${amount}`, "success");
        loadUnsettledOrders();
        switchPage("page-ledger");
    });
};

window.loadAdjHistory = async function () {
    document.getElementById("adjHistTableBody").innerHTML = '<tr><td colspan="6">讀取中...</td></tr>';
    const studentF = document.getElementById("adjHistStudentFilter").value;
    const dateF = document.getElementById("adjHistDateFilter").value;
    try {
        const snap = await getDocs(collection(db, "orders"));
        let adjs = [];
        snap.forEach((d) => {
            const o = d.data();
            if (o.isAdjustment) {
                o.docId = d.id;
                adjs.push(o);
            }
        });

        if (studentF !== "all") adjs = adjs.filter((o) => o.studentId === parseInt(studentF, 10));
        if (dateF) adjs = adjs.filter((o) => o.date === dateF);
        adjs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

        if (adjs.length === 0) {
            document.getElementById("adjHistTableBody").innerHTML = '<tr><td colspan="6" style="color:var(--ink-muted);">無退補紀錄</td></tr>';
            return;
        }

        let html = "";
        adjs.forEach((a) => {
            const pillCls = a.adjType === "補收" ? "unpaid" : "paid";
            html += `<tr>
                <td style="font-size:13px; color:var(--ink-soft);">${escapeHTML(a.timeString)}</td>
                <td><strong>${escapeHTML(formatStudentLabel(a.studentId))}</strong></td>
                <td><span class="status-pill ${pillCls}">${escapeHTML(a.adjType)}</span></td>
                <td style="font-weight:700;">$${ceilPrice(a.price)}</td>
                <td style="text-align:left;">${escapeHTML(a.note)}</td>
                <td><button class="btn-quick-reset" style="color:var(--danger);border-color:var(--danger-border);" onclick="deleteAdj('${escapeHTML(a.docId)}')">刪除</button></td>
            </tr>`;
        });
        document.getElementById("adjHistTableBody").innerHTML = html;
    } catch (e) {
        document.getElementById("adjHistTableBody").innerHTML = '<tr><td colspan="6" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

window.deleteAdj = async function (docId) {
    if (!confirm("⚠️ 確定要刪除這筆退補紀錄嗎？刪除後學生的總餘額會隨之變動！")) return;
    try {
        await deleteDoc(doc(db, "orders", docId));
        await logAdminAction("刪除退補紀錄", `刪除了單號: ${docId}`);
        showToast("已刪除退補紀錄", "success");
        loadAdjHistory();
    } catch (e) {
        showToast("刪除失敗", "error");
    }
};

window.loadStudentRecords = async function (specificId) {
    if (specificId) document.getElementById("recordStudentFilter").value = String(specificId);
    document.getElementById("recordTableBody").innerHTML = '<tr><td colspan="5">讀取中...</td></tr>';
    const studentIdStr = document.getElementById("recordStudentFilter").value;
    const dateStr = document.getElementById("recordDateFilter").value;
    try {
        const snap = await getDocs(collection(db, "orders"));
        let orders = [];
        snap.forEach((d) => orders.push(d.data()));
        if (studentIdStr !== "all") orders = orders.filter((o) => o.studentId === parseInt(studentIdStr, 10));
        if (dateStr) orders = orders.filter((o) => o.date === dateStr);
        orders.sort((a, b) => (a.studentId !== b.studentId ? a.studentId - b.studentId : (b.date || "").localeCompare(a.date || "")));

        if (orders.length === 0) {
            document.getElementById("recordTableBody").innerHTML = '<tr><td colspan="5" style="color:var(--ink-muted);">查無符合條件的紀錄</td></tr>';
            return;
        }

        let html = "";
        orders.forEach((o) => {
            const safePrice = ceilPrice(o.price);
            const paidAmt = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? safePrice : 0);
            let status = "";
            if (o.isCancelled) status = '<span style="color:var(--ink-muted);">已作廢</span>';
            else if (o.isAdjustment) status = `<span class="status-pill info">${o.adjType === "退款" ? "已退還現金" : "已收到補款"}</span>`;
            else if (paidAmt > safePrice) status = `<span class="status-pill overpaid">溢繳 $${paidAmt - safePrice}</span>`;
            else if (paidAmt === safePrice) status = '<span class="status-pill paid">已結清</span>';
            else if (paidAmt > 0) status = `<span class="status-pill partial">差 $${safePrice - paidAmt}</span>`;
            else status = '<span class="status-pill unpaid">未繳費</span>';

            const mealHtml = o.isAdjustment
                ? `<span style="color:var(--accent);font-weight:700;">${escapeHTML(o.meal)}</span>`
                : `<span style="font-size:12px;color:var(--ink-muted);">[${escapeHTML(o.restaurant || "未知")}]</span><br>${escapeHTML(o.meal || "").replace(/, /g, "<br>")}`;

            html += `<tr>
                <td><strong>${escapeHTML(formatStudentLabel(o.studentId))}</strong></td>
                <td>${escapeHTML(o.date)}</td>
                <td style="text-align:left;">${mealHtml}</td>
                <td>$${safePrice}</td>
                <td>${status}</td>
            </tr>`;
        });
        document.getElementById("recordTableBody").innerHTML = html;
    } catch (e) {
        document.getElementById("recordTableBody").innerHTML = '<tr><td colspan="5" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

// ==========================================================================
// 8. 資料匯出 (.csv / .txt) 與系統完整快照備份／還原 (.json)
// ==========================================================================

window.setExportRangePreset = function (preset) {
    const startEl = document.getElementById("exportStartDate");
    const endEl = document.getElementById("exportEndDate");
    if (preset === "today") {
        startEl.value = todayStr;
        endEl.value = todayStr;
    } else if (preset === "month") {
        startEl.value = `${todayStr.substring(0, 7)}-01`;
        endEl.value = todayStr;
    } else {
        startEl.value = "";
        endEl.value = "";
    }
};

function csvEscape(val) {
    const str = String(val === null || val === undefined ? "" : val).replace(/\r?\n/g, " ");
    return `"${str.replace(/"/g, '""')}"`;
}

function triggerFileDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

async function fetchOrdersInRange() {
    const startD = document.getElementById("exportStartDate").value;
    const endD = document.getElementById("exportEndDate").value;
    const snap = await getDocs(collection(db, "orders"));
    let list = [];
    snap.forEach((d) => list.push({ docId: d.id, ...d.data() }));
    if (startD) list = list.filter((o) => (o.date || "") >= startD);
    if (endD) list = list.filter((o) => (o.date || "") <= endD);
    list.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.studentId || 0) - (b.studentId || 0));
    return { list, startD, endD };
}

window.exportOrdersCSV = async function () {
    try {
        const { list, startD, endD } = await fetchOrdersInRange();
        if (list.length === 0) return showToast("所選區間內沒有任何訂單紀錄", "warning");

        const headers = ["日期", "時間", "座號", "餐廳", "餐點內容", "備註", "應付金額", "已付金額", "狀態", "類型"];
        const rows = [headers.map(csvEscape).join(",")];

        list.forEach((o) => {
            const safePrice = ceilPrice(o.price);
            const paidAmt = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? safePrice : 0);
            const typeStr = o.isAdjustment ? `退補(${o.adjType})` : "一般訂單";
            const statusStr = o.isCancelled ? "已作廢" : (o.isAdjustment ? "已入帳" : (paidAmt >= safePrice ? "已結清" : `欠 $${safePrice - paidAmt}`));
            rows.push([
                o.date || "", o.timeString || "", formatStudentLabel(o.studentId),
                o.restaurant || "", o.meal || "", o.note || "",
                safePrice, paidAmt, statusStr, typeStr
            ].map(csvEscape).join(","));
        });

        const rangeTag = startD || endD ? `${startD || "起"}_${endD || "迄"}` : "all";
        triggerFileDownload(`217_orders_${rangeTag}.csv`, "\uFEFF" + rows.join("\r\n"), "text/csv;charset=utf-8;");
        await logAdminAction("匯出訂單 CSV", `匯出了 ${list.length} 筆紀錄 (${rangeTag})`);
        showToast(`已下載訂單明細 CSV（共 ${list.length} 筆）`, "success");
    } catch (e) {
        showToast("匯出失敗", "error");
    }
};

window.exportLedgerCSV = async function () {
    try {
        const snap = await getDocs(collection(db, "orders"));
        const ledger = {};
        STUDENT_IDS.forEach((i) => { ledger[i] = { debt: 0, paid: 0 }; });
        snap.forEach((d) => {
            const o = d.data();
            const sIdx = parseInt(o.studentId, 10);
            if (!ledger[sIdx]) ledger[sIdx] = { debt: 0, paid: 0 };
            const safePrice = o.isCancelled ? 0 : ceilPrice(o.price);
            const paidAmt = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? safePrice : 0);
            if (o.isAdjustment) {
                if (o.adjType === "退款") ledger[sIdx].paid -= ceilPrice(o.price);
                else ledger[sIdx].paid += ceilPrice(o.price);
            } else {
                ledger[sIdx].debt += safePrice;
                ledger[sIdx].paid += paidAmt;
            }
        });

        const rows = [["座號", "應付總額", "已繳總額", "結算差額(正催繳/負應退)", "狀態"].map(csvEscape).join(",")];
        STUDENT_IDS.forEach((id) => {
            const s = ledger[id];
            const bal = s.debt - s.paid;
            const st = bal > 0 ? `催繳 $${bal}` : (bal < 0 ? `應退 $${Math.abs(bal)}` : "已結清");
            rows.push([formatStudentLabel(id), s.debt, s.paid, bal, st].map(csvEscape).join(","));
        });

        triggerFileDownload(`217_ledger_${todayStr}.csv`, "\uFEFF" + rows.join("\r\n"), "text/csv;charset=utf-8;");
        await logAdminAction("匯出帳務總表 CSV", "下載了全班付款餘額總表");
        showToast("已下載班級付款餘額總表 CSV", "success");
    } catch (e) {
        showToast("匯出失敗", "error");
    }
};

async function buildOrdersTxtContent() {
    const { list, startD, endD } = await fetchOrdersInRange();
    if (list.length === 0) return null;

    let txt = `【217 午餐訂購系統 - 訂單純文字備份】\n`;
    txt += `匯出時間：${formatTimeNow()}\n`;
    txt += `日期範圍：${startD || "不限"} ~ ${endD || "不限"}\n`;
    txt += `========================================\n`;

    let curDate = "";
    list.forEach((o) => {
        if (o.date !== curDate) {
            curDate = o.date;
            txt += `\n${curDate}\n----------------------------------------\n`;
        }
        const tag = o.isCancelled ? "[作廢]" : (o.isAdjustment ? `[${o.adjType}]` : "");
        const paid = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? ceilPrice(o.price) : 0);
        txt += `${formatStudentLabel(o.studentId)} ${tag}｜[${o.restaurant || ""}] ${o.meal}｜$${ceilPrice(o.price)} (已付 $${paid})${o.note && o.note !== "無" ? `｜備註：${o.note}` : ""}\n`;
    });
    return { txt, count: list.length, rangeTag: startD || endD ? `${startD || "起"}_${endD || "迄"}` : "all" };
}

window.exportOrdersTXT = async function () {
    const res = await buildOrdersTxtContent();
    if (!res) return showToast("所選區間內沒有紀錄", "warning");
    triggerFileDownload(`217_orders_${res.rangeTag}.txt`, res.txt, "text/plain;charset=utf-8;");
    showToast(`已下載純文字備份（共 ${res.count} 筆）`, "success");
};

window.copyOrdersTXT = async function () {
    const res = await buildOrdersTxtContent();
    if (!res) return showToast("所選區間內沒有紀錄", "warning");
    const ok = await copyTextToClipboard(res.txt);
    showToast(ok ? `已複製 ${res.count} 筆純文字紀錄到剪貼簿` : "複製失敗", ok ? "success" : "error");
};

window.downloadFullSnapshot = async function () {
    const btn = document.getElementById("btnDownloadSnapshot");
    await withLoadingLock(btn, async () => {
        const colNames = ["restaurants", "dailyMenus", "orders", "menuProposals", "system", "reviews", "feedbacks"];
        const collections = {};
        let totalDocs = 0;

        for (const name of colNames) {
            const snap = await getDocs(collection(db, name));
            collections[name] = {};
            snap.forEach((d) => {
                collections[name][d.id] = d.data();
                totalDocs++;
            });
        }

        const snapshot = {
            meta: { app: "217-lunch-system", version: APP_VERSION, exportedAt: new Date().toISOString(), totalDocs },
            collections
        };

        triggerFileDownload(`217_lunch_snapshot_${todayStr}.json`, JSON.stringify(snapshot, null, 2), "application/json;charset=utf-8;");
        await logAdminAction("下載系統快照", `完整備份了 ${totalDocs} 筆雲端文件`);
        showToast(`完整系統快照下載成功（共 ${totalDocs} 筆資料）`, "success");
    }, "打包雲端資料中...");
};

window.handleSnapshotFileSelect = function (event) {
    const file = event.target.files[0];
    const infoEl = document.getElementById("snapshotPreviewInfo");
    const restoreBtn = document.getElementById("btnRestoreSnapshot");
    pendingSnapshotData = null;

    if (!file) {
        infoEl.style.display = "none";
        restoreBtn.style.display = "none";
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            if (!parsed || !parsed.collections) throw new Error("格式無效");
            pendingSnapshotData = parsed;
            const summary = Object.entries(parsed.collections)
                .map(([k, v]) => `${k}: ${Object.keys(v || {}).length} 筆`)
                .join("｜");
            infoEl.innerHTML = `已讀取快照（備份時間：${escapeHTML(parsed.meta?.exportedAt || "未知")}）<br>${escapeHTML(summary)}`;
            infoEl.style.display = "block";
            restoreBtn.style.display = "inline-flex";
        } catch (err) {
            infoEl.innerHTML = '<span style="color:var(--danger);">檔案格式錯誤，請選擇由本系統匯出的 .json 快照檔</span>';
            infoEl.style.display = "block";
            restoreBtn.style.display = "none";
        }
    };
    reader.readAsText(file);
};

window.executeSnapshotRestore = async function () {
    if (!pendingSnapshotData) return;
    if (!confirm("⚠️ 嚴重警告：還原快照會將檔案內的資料寫入並覆蓋同編號的雲端資料，確定要執行嗎？")) return;
    if (!confirm("再次確認：確定開始還原資料庫？")) return;

    const btn = document.getElementById("btnRestoreSnapshot");
    await withLoadingLock(btn, async () => {
        let count = 0;
        const allowedCols = ["restaurants", "dailyMenus", "orders", "menuProposals", "system", "reviews", "feedbacks"];
        for (const colName of allowedCols) {
            const docsObj = pendingSnapshotData.collections[colName];
            if (!docsObj) continue;
            for (const [docId, docData] of Object.entries(docsObj)) {
                await setDoc(doc(db, colName, docId), docData);
                count++;
            }
        }
        await logAdminAction("還原系統快照", `從 JSON 快照還原了 ${count} 筆雲端文件`);
        showToast(`還原完成！共寫回 ${count} 筆資料，即將重新整理`, "success", 3000);
        setTimeout(() => location.reload(), 1500);
    }, "還原資料中...");
};

// ==========================================================================
// 9. 雲端菜單管理庫（模組勾選 ＋ 單品排除 ＋ 暫不開放 ＋ 智慧匯入 ＋ 儲存防呆）
// ==========================================================================

function parseLegacyOptionsHtmlToModules(htmlStr) {
    const extracted = [];
    if (!htmlStr || !htmlStr.trim()) return extracted;
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = htmlStr;
    tempDiv.querySelectorAll(".opt-section-title").forEach((titleEl, idx) => {
        const rawTitle = titleEl.innerText.replace(/^🔹\s*/, "").trim();
        const parentBlock = titleEl.parentElement;
        const keywords = parentBlock && parentBlock.hasAttribute("data-match") ? parentBlock.getAttribute("data-match") : "";
        const chipGroup = titleEl.nextElementSibling;
        if (chipGroup && chipGroup.classList.contains("chip-group")) {
            let type = "checkbox";
            let hasDefaultZero = false;
            const opts = [];
            chipGroup.querySelectorAll("input").forEach((inp) => {
                if (inp.type === "radio") type = "radio_req";
                const val = inp.value || "";
                const pr = ceilPrice(inp.getAttribute("data-price") || 0);
                if (val.includes("預設")) hasDefaultZero = true;
                else if (val) opts.push({ name: val, price: pr });
            });
            if (type === "radio_req" && hasDefaultZero) type = "radio_opt";
            if (opts.length > 0) {
                extracted.push({
                    id: `mod_legacy_html_${idx}_${Date.now()}`,
                    title: rawTitle || `客製選項 ${idx + 1}`,
                    type,
                    keywords,
                    options: opts
                });
            }
        }
    });
    return extracted;
}

window.openMenuEditor = function (restName) {
    const ws = document.getElementById("menuEditorWorkspace");
    if (!restName) {
        ws.style.display = "none";
        return;
    }
    ws.style.display = "block";

    if (restName === "new") {
        window.editingRest = {
            originalName: "",
            name: "",
            modules: [],
            menu: [{ category: "主食類", modIds: [], items: [{ name: "", price: 0, modIds: [], excludedModIds: [], isUnavailable: false }] }]
        };
        document.getElementById("menuRestName").value = "";
    } else {
        const r = JSON.parse(JSON.stringify(window.cloudRestaurantDB[restName] || { menu: [] }));
        const modules = r.v27_modules || [];
        const menu = r.menu || [];

        menu.forEach((cat) => {
            if (!cat.modIds) cat.modIds = [];
            (cat.items || []).forEach((it) => {
                if (!it.modIds) it.modIds = [];
                if (!it.excludedModIds) it.excludedModIds = [];
                if (it.isUnavailable === undefined) it.isUnavailable = false;
            });
        });

        if (modules.length === 0) {
            const modMap = {};
            if (Array.isArray(r.optionGroups) && r.optionGroups.length > 0) {
                r.optionGroups.forEach((g, idx) => {
                    const mId = `mod_og_${idx}`;
                    const kw = g.keywords || "";
                    modules.push({ id: mId, title: g.title || "選項", type: g.type === "radio" ? "radio_opt" : "checkbox", options: g.options || [] });
                    menu.forEach((cat) => {
                        if (!kw.trim()) {
                            if (!cat.modIds.includes(mId)) cat.modIds.push(mId);
                        } else {
                            const kws = kw.split(",").map((s) => s.trim()).filter(Boolean);
                            (cat.items || []).forEach((it) => {
                                if (kws.some((k) => it.name.includes(k)) && !it.modIds.includes(mId)) it.modIds.push(mId);
                            });
                        }
                    });
                });
            }
            menu.forEach((cat) => {
                (cat.items || []).forEach((it) => {
                    if (Array.isArray(it.rawGroups)) {
                        it.rawGroups.forEach((g) => {
                            const key = `${g.title}_${g.type}_${JSON.stringify(g.options)}`;
                            if (!modMap[key]) {
                                const mId = `mod_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
                                modMap[key] = mId;
                                modules.push({ id: mId, title: g.title || "選項", type: g.type === "radio" ? "radio_opt" : "checkbox", options: g.options || [] });
                            }
                            if (!it.modIds.includes(modMap[key])) it.modIds.push(modMap[key]);
                        });
                    }
                });
            });
        }

        if (modules.length === 0 && typeof r.options === "string" && r.options.trim()) {
            parseLegacyOptionsHtmlToModules(r.options).forEach((m) => {
                modules.push({ id: m.id, title: m.title, type: m.type, options: m.options });
                const kw = m.keywords || "";
                menu.forEach((cat) => {
                    if (!kw.trim()) {
                        if (!cat.modIds.includes(m.id)) cat.modIds.push(m.id);
                    } else {
                        const kws = kw.split(",").map((s) => s.trim()).filter(Boolean);
                        (cat.items || []).forEach((it) => {
                            if (kws.some((k) => it.name.includes(k)) && !it.modIds.includes(m.id)) it.modIds.push(m.id);
                        });
                    }
                });
            });
        }

        window.editingRest = { originalName: restName, name: restName, modules, menu };
        document.getElementById("menuRestName").value = restName;
    }
    renderV3MenuEditor();
};

function renderV3MenuEditor() {
    if (!window.editingRest) return;
    const r = window.editingRest;

    let modHtml = "";
    if (r.modules.length === 0) {
        modHtml = '<div style="text-align:center; padding:12px; color:var(--ink-muted); background:var(--surface-solid); border-radius:8px; border:1px dashed var(--border-strong); font-size:13px;">尚無客製化模組，請點擊上方範本或「+ 新增自訂模組」。</div>';
    } else {
        r.modules.forEach((m, mIdx) => {
            const pillsHtml = (m.options || []).map((o, oIdx) =>
                `<span class="opt-pill">${escapeHTML(o.name)}${o.price > 0 ? ` +$${o.price}` : ""} <span class="del-pill" onclick="removeModuleOption(${mIdx}, ${oIdx})" title="移除">×</span></span>`
            ).join("");

            modHtml += `
                <div class="mod-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                        <div style="display:flex; align-items:center; gap:8px; flex:1; flex-wrap:wrap;">
                            <span style="background:var(--accent); color:#fff; font-size:12px; font-weight:700; padding:3px 9px; border-radius:999px;">模組 ${mIdx + 1}</span>
                            <input type="text" value="${escapeHTML(m.title)}" onchange="updateModuleTitle(${mIdx}, this.value)" placeholder="模組名稱" style="margin:0; font-weight:700; width:165px; padding:7px 10px;">
                            <select onchange="updateModuleType(${mIdx}, this.value)" style="margin:0; width:auto; padding:7px 10px; font-size:13px;">
                                <option value="radio_opt" ${m.type === "radio_opt" || m.type === "radio" ? "selected" : ""}>單選 (可不選，附預設無)</option>
                                <option value="radio_req" ${m.type === "radio_req" ? "selected" : ""}>單選 (必選其一)</option>
                                <option value="checkbox" ${m.type === "checkbox" ? "selected" : ""}>複選 (可多選)</option>
                            </select>
                        </div>
                        <button class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border);" onclick="deleteModule(${mIdx})">刪除模組</button>
                    </div>
                    <div style="margin-bottom:10px;">${pillsHtml || '<span style="font-size:12px; color:var(--ink-muted);">尚未加入選項...</span>'}</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; background:var(--surface-subtle); padding:8px; border-radius:8px;">
                        <input type="text" id="newOptName_${mIdx}" placeholder="選項名稱 (如: 加大、不要蔥)" style="margin:0; width:160px; padding:6px 10px; font-size:13px;">
                        <span style="font-size:13px; font-weight:600; color:var(--ink-soft);">加價 +$</span>
                        <input type="number" id="newOptPrice_${mIdx}" value="0" min="0" style="margin:0; width:68px; padding:6px; font-size:13px; text-align:center;">
                        <button class="btn btn-primary" style="margin:0; padding:6px 12px; font-size:13px;" onclick="addModuleOption(${mIdx})">＋ 加入選項</button>
                    </div>
                </div>
            `;
        });
    }
    document.getElementById("modulesContainer").innerHTML = modHtml;

    let catHtml = "";
    r.menu.forEach((cat, cIdx) => {
        if (!cat.modIds) cat.modIds = [];
        const catModChips = r.modules.map((m) => {
            const isActive = cat.modIds.includes(m.id);
            return `<span class="mod-assign-chip ${isActive ? "active" : ""}" onclick="toggleCatModule(${cIdx}, '${escapeHTML(m.id)}')">${isActive ? "✓ " : "+ "}${escapeHTML(m.title)}</span>`;
        }).join("");

        let itemsHtml = "";
        (cat.items || []).forEach((item, iIdx) => {
            if (!item.modIds) item.modIds = [];
            if (!item.excludedModIds) item.excludedModIds = [];
            const isUnavail = Boolean(item.isUnavailable);

            const itemModChips = r.modules.map((m) => {
                const inCat = cat.modIds.includes(m.id);
                const isExcluded = item.excludedModIds.includes(m.id);
                const inItem = item.modIds.includes(m.id);
                if (inCat) {
                    if (isExcluded) {
                        return `<span class="mod-assign-chip excluded" title="已單獨排除，點擊恢復繼承" onclick="toggleItemExcludeModule(${cIdx}, ${iIdx}, '${escapeHTML(m.id)}')">✕ ${escapeHTML(m.title)}(已排除)</span>`;
                    }
                    return `<span class="mod-assign-chip inherited" title="繼承自整類套用，點擊可單獨排除" onclick="toggleItemExcludeModule(${cIdx}, ${iIdx}, '${escapeHTML(m.id)}')">✓ ${escapeHTML(m.title)}(全類)</span>`;
                }
                return `<span class="mod-assign-chip ${inItem ? "active" : ""}" onclick="toggleItemModule(${cIdx}, ${iIdx}, '${escapeHTML(m.id)}')">${inItem ? "✓ " : "+ "}${escapeHTML(m.title)}</span>`;
            }).join("");

            itemsHtml += `
                <div class="item-row" style="padding:10px; background:var(--surface-solid); border:1px solid ${isUnavail ? "var(--danger-border)" : "var(--border)"}; border-radius:10px; ${isUnavail ? "opacity:0.75;" : ""}">
                    <div style="display:flex; flex-direction:column; border-radius:6px; overflow:hidden; border:1px solid var(--border-strong);">
                        <div style="cursor:pointer; padding:2px 4px; border-bottom:1px solid var(--border); background:var(--surface-subtle);" onclick="moveItem(${cIdx}, ${iIdx}, -1)"><span class="material-symbols-outlined" style="font-size:15px;margin:0;display:block;">expand_less</span></div>
                        <div style="cursor:pointer; padding:2px 4px; background:var(--surface-subtle);" onclick="moveItem(${cIdx}, ${iIdx}, 1)"><span class="material-symbols-outlined" style="font-size:15px;margin:0;display:block;">expand_more</span></div>
                    </div>
                    <input type="text" value="${escapeHTML(item.name)}" onchange="updateItemName(${cIdx}, ${iIdx}, this.value)" placeholder="品項名稱" style="margin:0; flex:2; min-width:135px; font-weight:600; padding:8px;">
                    <div style="display:flex; align-items:center; gap:4px;">
                        <span style="font-weight:700; color:var(--ink-soft);">$</span>
                        <input type="number" value="${ceilPrice(item.price)}" min="0" onchange="updateItemPrice(${cIdx}, ${iIdx}, this.value)" style="margin:0; width:74px; font-weight:700; padding:8px; text-align:center;">
                    </div>
                    <div style="flex:3; min-width:180px; display:flex; flex-wrap:wrap; align-items:center;">
                        ${itemModChips || '<span style="font-size:12px; color:var(--ink-muted);">無客製模組</span>'}
                    </div>
                    <button type="button" class="avail-toggle-btn ${isUnavail ? "is-off" : ""}" onclick="toggleItemUnavailable(${cIdx}, ${iIdx})" title="切換此品項前台是否開放">
                        ${isUnavail ? "暫不開放" : "✓ 開放供應"}
                    </button>
                    <button type="button" class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border); padding:7px;" onclick="deleteMenuItem(${cIdx}, ${iIdx})"><span class="material-symbols-outlined" style="margin:0;font-size:18px;">delete</span></button>
                </div>
            `;
        });

        catHtml += `
            <div class="cat-editor-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:8px; flex:1; min-width:220px;">
                        <div style="display:flex; flex-direction:column; border-radius:6px; overflow:hidden; border:1px solid var(--border-strong);">
                            <div style="cursor:pointer; padding:2px 4px; border-bottom:1px solid var(--border); background:var(--surface-solid);" onclick="moveCat(${cIdx}, -1)"><span class="material-symbols-outlined" style="font-size:15px;margin:0;display:block;">expand_less</span></div>
                            <div style="cursor:pointer; padding:2px 4px; background:var(--surface-solid);" onclick="moveCat(${cIdx}, 1)"><span class="material-symbols-outlined" style="font-size:15px;margin:0;display:block;">expand_more</span></div>
                        </div>
                        <input type="text" value="${escapeHTML(cat.category)}" onchange="updateCatName(${cIdx}, this.value)" placeholder="分類名稱 (如: 麵類、週三限定)" style="margin:0; font-weight:800; font-size:15.5px; border:1.5px solid var(--ink); flex:1;">
                    </div>
                    <button class="btn-quick-reset" style="color:var(--danger); border-color:var(--danger-border); padding:8px 12px;" onclick="deleteMenuCategory(${cIdx})">刪除分類</button>
                </div>
                <div style="background:var(--accent-bg); padding:8px 12px; border-radius:8px; margin-bottom:12px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
                    <span style="font-size:12px; font-weight:700; color:var(--accent);">整類統一套用（下方單品可再點擊單獨排除）：</span>
                    ${catModChips || '<span style="font-size:12px; color:var(--ink-muted);">請先建立客製化模組</span>'}
                </div>
                <div>${itemsHtml}</div>
                <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
                    <button class="btn-school" onclick="addMenuItem(${cIdx})">+ 新增餐點</button>
                    <button class="btn-school" style="color:var(--accent); border-color:var(--accent-border);" onclick="quickAddItemsToCat(${cIdx})">批次貼上多筆品項</button>
                </div>
            </div>
        `;
    });

    document.getElementById("categoriesContainer").innerHTML = catHtml || '<div style="text-align:center; padding:24px; color:var(--ink-muted);">目前沒有任何分類，請新增分類或智慧匯入。</div>';
}

window.updateModuleTitle = (mIdx, val) => { window.editingRest.modules[mIdx].title = sanitizeInput(val, 40); renderV3MenuEditor(); };
window.updateModuleType = (mIdx, val) => { window.editingRest.modules[mIdx].type = val; };
window.updateCatName = (cIdx, val) => { window.editingRest.menu[cIdx].category = sanitizeInput(val, 50); };
window.updateItemName = (cIdx, iIdx, val) => { window.editingRest.menu[cIdx].items[iIdx].name = sanitizeInput(val, 60); };
window.updateItemPrice = (cIdx, iIdx, val) => {
    const num = parseFloat(val);
    if (!Number.isFinite(num) || num < 0) {
        showToast("價格不可為負數，已自動修正為 0", "warning");
        window.editingRest.menu[cIdx].items[iIdx].price = 0;
        renderV3MenuEditor();
        return;
    }
    window.editingRest.menu[cIdx].items[iIdx].price = ceilPrice(num);
};
window.addMenuItem = (cIdx) => { window.editingRest.menu[cIdx].items.push({ name: "", price: 0, modIds: [], excludedModIds: [], isUnavailable: false }); renderV3MenuEditor(); };
window.deleteMenuItem = (cIdx, iIdx) => { window.editingRest.menu[cIdx].items.splice(iIdx, 1); renderV3MenuEditor(); };
window.deleteMenuCategory = (cIdx) => { window.editingRest.menu.splice(cIdx, 1); renderV3MenuEditor(); };

window.toggleItemUnavailable = function (cIdx, iIdx) {
    const it = window.editingRest.menu[cIdx].items[iIdx];
    it.isUnavailable = !it.isUnavailable;
    showToast(`${it.name || "品項"}：${it.isUnavailable ? "已設為暫不開放" : "已恢復開放供應"}`, "info", 1500);
    renderV3MenuEditor();
};

window.toggleItemExcludeModule = function (cIdx, iIdx, modId) {
    const it = window.editingRest.menu[cIdx].items[iIdx];
    if (!it.excludedModIds) it.excludedModIds = [];
    const idx = it.excludedModIds.indexOf(modId);
    if (idx >= 0) it.excludedModIds.splice(idx, 1);
    else it.excludedModIds.push(modId);
    renderV3MenuEditor();
};

window.addCustomModule = function () {
    window.editingRest.modules.push({
        id: `mod_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        title: "自訂選項",
        type: "radio_opt",
        options: []
    });
    renderV3MenuEditor();
};

window.addPresetModule = function (presetType) {
    const presets = {
        rice: { title: "飯量調整", type: "radio_opt", options: [{ name: "加飯", price: 10 }, { name: "少飯", price: 0 }, { name: "不要飯", price: 0 }] },
        noodle: { title: "主食選擇", type: "radio_req", options: [{ name: "我要麵", price: 0 }, { name: "我要米粉", price: 0 }, { name: "我要冬粉", price: 0 }] },
        spicy: { title: "辣度選擇", type: "radio_opt", options: [{ name: "微辣", price: 0 }, { name: "小辣", price: 0 }, { name: "中辣", price: 0 }, { name: "大辣", price: 0 }] },
        picky: { title: "挑食不加區", type: "checkbox", options: [{ name: "不要蔥", price: 0 }, { name: "不要蒜", price: 0 }, { name: "不要香菜", price: 0 }, { name: "不要油蔥", price: 0 }] },
        addon: { title: "加料升級", type: "checkbox", options: [{ name: "加滷蛋", price: 15 }, { name: "加荷包蛋", price: 15 }, { name: "加起司", price: 15 }, { name: "加貢丸", price: 20 }] },
        drink: { title: "甜度冰塊", type: "radio_opt", options: [{ name: "正常冰全糖", price: 0 }, { name: "少冰半糖", price: 0 }, { name: "微冰微糖", price: 0 }, { name: "去冰無糖", price: 0 }] }
    };
    const p = presets[presetType];
    if (!p) return;
    window.editingRest.modules.push({
        id: `mod_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        title: p.title,
        type: p.type,
        options: JSON.parse(JSON.stringify(p.options))
    });
    renderV3MenuEditor();
};

window.deleteModule = function (mIdx) {
    const modId = window.editingRest.modules[mIdx].id;
    window.editingRest.modules.splice(mIdx, 1);
    window.editingRest.menu.forEach((cat) => {
        cat.modIds = (cat.modIds || []).filter((id) => id !== modId);
        (cat.items || []).forEach((it) => {
            it.modIds = (it.modIds || []).filter((id) => id !== modId);
            it.excludedModIds = (it.excludedModIds || []).filter((id) => id !== modId);
        });
    });
    renderV3MenuEditor();
};

window.addModuleOption = function (mIdx) {
    const name = sanitizeInput(document.getElementById(`newOptName_${mIdx}`).value, 40);
    const rawPrice = parseFloat(document.getElementById(`newOptPrice_${mIdx}`).value);
    if (!name) return showToast("請輸入選項名稱！", "warning");
    if (!Number.isFinite(rawPrice) || rawPrice < 0) return showToast("加價金額不可為負數！", "warning");
    window.editingRest.modules[mIdx].options.push({ name, price: ceilPrice(rawPrice) });
    renderV3MenuEditor();
};

window.removeModuleOption = function (mIdx, oIdx) {
    window.editingRest.modules[mIdx].options.splice(oIdx, 1);
    renderV3MenuEditor();
};

window.toggleCatModule = function (cIdx, modId) {
    const arr = window.editingRest.menu[cIdx].modIds;
    const idx = arr.indexOf(modId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(modId);
    renderV3MenuEditor();
};

window.toggleItemModule = function (cIdx, iIdx, modId) {
    const arr = window.editingRest.menu[cIdx].items[iIdx].modIds;
    const idx = arr.indexOf(modId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(modId);
    renderV3MenuEditor();
};

window.addCategoryCard = function () {
    window.editingRest.menu.push({
        category: "新分類",
        modIds: [],
        items: [{ name: "", price: 0, modIds: [], excludedModIds: [], isUnavailable: false }]
    });
    renderV3MenuEditor();
};

window.quickAddItemsToCat = function (cIdx) {
    const raw = prompt("請貼上要加入此分類的品項（一行一個，格式如：排骨飯, 85 或 排骨飯 85）：");
    if (!raw || !raw.trim()) return;
    const parsed = parseNaturalMenuLines(raw);
    const newItems = [];
    parsed.forEach((c) => c.items.forEach((it) => newItems.push(it)));
    if (newItems.length > 0) {
        window.editingRest.menu[cIdx].items = window.editingRest.menu[cIdx].items.filter((i) => i.name.trim() !== "").concat(newItems);
        renderV3MenuEditor();
    } else {
        showToast("未偵測到帶有價格的品項", "warning");
    }
};

window.openSmartImportModal = function () {
    document.getElementById("smartImportTextarea").value = "";
    document.getElementById("menuFileInput").value = "";
    document.getElementById("smartImportModal").classList.add("active");
};

window.closeSmartImportModal = function () {
    document.getElementById("smartImportModal").classList.remove("active");
};

window.handleMenuFileUpload = function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => { document.getElementById("smartImportTextarea").value = e.target.result; };
    reader.readAsText(file);
};

function parseNaturalMenuLines(text) {
    const lines = text.split(/\r?\n/);
    const cats = [];
    let curCat = null;
    lines.forEach((line) => {
        line = line.trim();
        if (!line || line.startsWith("//")) return;
        if (line.startsWith("#")) {
            const catName = sanitizeInput(line.substring(1), 50);
            if (catName) {
                curCat = { category: catName, modIds: [], items: [] };
                cats.push(curCat);
            }
            return;
        }
        const itemMatch = line.match(/^(.+?)[\s,，\t$＄:：]+(\d+)\s*元?$/);
        if (itemMatch) {
            const itemName = sanitizeInput(itemMatch[1].replace(/^[-\*•▪]\s*/, ""), 60);
            const itemPrice = ceilPrice(itemMatch[2]);
            if (!curCat) {
                curCat = { category: "主食與餐點", modIds: [], items: [] };
                cats.push(curCat);
            }
            curCat.items.push({ name: itemName, price: itemPrice, modIds: [], excludedModIds: [], isUnavailable: false });
        } else {
            const catName = sanitizeInput(line.replace(/^[#【\[]+|[】\]]+$/g, ""), 50);
            if (catName) {
                curCat = { category: catName, modIds: [], items: [] };
                cats.push(curCat);
            }
        }
    });
    return cats.filter((c) => c.category);
}

window.executeSmartImport = function (mode) {
    const text = document.getElementById("smartImportTextarea").value;
    if (!text.trim()) return showToast("請先貼上文字或上傳檔案！", "warning");
    const parsedCats = parseNaturalMenuLines(text);
    if (parsedCats.length === 0) return showToast("解析失敗，請確認內容格式", "error");
    if (mode === "replace") window.editingRest.menu = parsedCats;
    else window.editingRest.menu = window.editingRest.menu.concat(parsedCats);
    closeSmartImportModal();
    renderV3MenuEditor();
    showToast(`成功匯入 ${parsedCats.length} 個分類`, "success");
};

window.moveCat = function (cIdx, dir) {
    const menu = window.editingRest.menu;
    if (cIdx + dir < 0 || cIdx + dir >= menu.length) return;
    [menu[cIdx], menu[cIdx + dir]] = [menu[cIdx + dir], menu[cIdx]];
    renderV3MenuEditor();
};

window.moveItem = function (cIdx, iIdx, dir) {
    const items = window.editingRest.menu[cIdx].items;
    if (iIdx + dir < 0 || iIdx + dir >= items.length) return;
    [items[iIdx], items[iIdx + dir]] = [items[iIdx + dir], items[iIdx]];
    renderV3MenuEditor();
};

window.saveMenuToCloud = async function () {
    const rName = sanitizeInput(document.getElementById("menuRestName").value, 80);
    if (!rName) return showToast("請輸入餐廳名稱！", "warning");
    const r = window.editingRest;
    if (!r || !Array.isArray(r.menu) || r.menu.length === 0) return showToast("請至少建立一個分類與餐點", "warning");

    // 儲存前防呆檢查：不允許空品項列混入或負數價格
    let validItemCount = 0;
    for (let cIdx = 0; cIdx < r.menu.length; cIdx++) {
        const cat = r.menu[cIdx];
        if (!cat.category || !cat.category.trim()) {
            return showToast(`第 ${cIdx + 1} 個分類名稱不可為空`, "warning");
        }
        for (const it of (cat.items || [])) {
            if (it.name && it.name.trim()) {
                if (!Number.isFinite(Number(it.price)) || Number(it.price) < 0) {
                    return showToast(`「${it.name}」價格不可為負數`, "warning");
                }
                validItemCount++;
            }
        }
    }
    if (validItemCount === 0) return showToast("請至少輸入一筆有效的餐點品項名稱", "warning");

    const btn = document.getElementById("btnSaveMenuBottom");
    await withLoadingLock(btn, async () => {
        const payload = compileRestaurantPayload(rName, r.modules || [], r.menu);
        if (r.originalName && r.originalName !== rName) {
            await deleteDoc(doc(db, "restaurants", r.originalName));
        }
        await setDoc(doc(db, "restaurants", rName), payload);
        await logAdminAction("編輯雲端菜單", `儲存並發布了餐廳: ${rName}（共 ${validItemCount} 項餐點）`);
        showToast(`「${rName}」已儲存並發布至雲端！`, "success");
        await loadCloudMenus();
        document.getElementById("editRestSelect").value = rName;
        openMenuEditor(rName);
    }, "儲存菜單中...");
};

window.deleteMenuFromCloud = async function () {
    const r = window.editingRest;
    if (!r || !r.originalName) return showToast("請先選擇要刪除的餐廳", "warning");
    if (!confirm(`⚠️ 嚴重警告：確定要永久刪除「${r.originalName}」嗎？此操作無法復原！`)) return;
    try {
        await deleteDoc(doc(db, "restaurants", r.originalName));
        await logAdminAction("刪除雲端菜單", `永久移除了餐廳: ${r.originalName}`);
        showToast("已永久刪除餐廳", "success");
        await loadCloudMenus();
        document.getElementById("menuEditorWorkspace").style.display = "none";
        document.getElementById("editRestSelect").value = "";
    } catch (e) {
        showToast("刪除失敗", "error");
    }
};

// ==========================================================================
// 10. 歷代排行榜（精準「定了幾天」）、評分接收站、意見許願池、歷史修改與稽核
// ==========================================================================

window.loadHistoryRank = async function () {
    document.getElementById("rankItemsContentAdmin").innerHTML = "即時運算中...";
    document.getElementById("rankRestsContentAdmin").innerHTML = "即時運算中...";
    try {
        const snap = await getDocs(collection(db, "orders"));
        const allOrders = [];
        snap.forEach((d) => allOrders.push(d.data()));

        const { dishes, restaurants } = computeDaysOrderedRankings(allOrders, window.allRestaurants);

        let ih = "";
        dishes.slice(0, 15).forEach((d, i) => {
            ih += `<div style="display:flex; justify-content:space-between; align-items:center; padding:10px 4px; border-bottom:1px solid var(--border);">
                <div><span class="num" style="font-weight:800; width:34px; display:inline-block;">#${i + 1}</span> ${escapeHTML(d.name)}</div>
                <div class="num" style="font-weight:700;"><span class="status-pill info">${d.days} 天</span></div>
            </div>`;
        });

        let rh = "";
        restaurants.forEach((r, i) => {
            rh += `<div style="display:flex; justify-content:space-between; align-items:center; padding:10px 4px; border-bottom:1px solid var(--border);">
                <div><span class="num" style="font-weight:800; width:34px; display:inline-block;">#${i + 1}</span> ${escapeHTML(r.name)}</div>
                <div class="num" style="font-weight:700;"><span class="status-pill info">${r.days} 天</span></div>
            </div>`;
        });

        document.getElementById("rankItemsContentAdmin").innerHTML = ih || '<div style="color:var(--ink-muted);padding:12px 0;">尚無有效歷史餐點資料</div>';
        document.getElementById("rankRestsContentAdmin").innerHTML = rh || '<div style="color:var(--ink-muted);padding:12px 0;">尚無有效歷史餐廳資料</div>';
    } catch (e) {
        document.getElementById("rankItemsContentAdmin").innerHTML = "運算失敗";
    }
};

window.switchRankAdmin = function (type) {
    document.getElementById("rankItemsContentAdmin").style.display = type === "items" ? "block" : "none";
    document.getElementById("rankRestsContentAdmin").style.display = type === "rests" ? "block" : "none";
    document.getElementById("btnRankItemsAdmin").className = type === "items" ? "btn btn-primary" : "btn btn-outline";
    document.getElementById("btnRankRestsAdmin").className = type === "rests" ? "btn btn-primary" : "btn btn-outline";
};

window.loadReviews = async function () {
    document.getElementById("reviewTableBody").innerHTML = '<tr><td colspan="5">讀取中...</td></tr>';
    const restFilter = document.getElementById("reviewRestFilter").value;
    try {
        const snap = await getDocs(collection(db, "reviews"));
        let reviews = [];
        snap.forEach((d) => reviews.push({ docId: d.id, ...d.data() }));
        if (restFilter !== "all") reviews = reviews.filter((r) => r.restaurant === restFilter);
        reviews.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        window.currentFilteredReviews = reviews;

        let s1 = 0, c1 = 0, s2 = 0, c2 = 0, s3 = 0, c3 = 0, s4 = 0, c4 = 0;
        let html = "";
        reviews.forEach((r) => {
            const n1 = parseInt(r.score1, 10); if (!isNaN(n1)) { s1 += n1; c1++; }
            const n2 = parseInt(r.score2, 10); if (!isNaN(n2)) { s2 += n2; c2++; }
            const n3 = parseInt(r.score3, 10); if (!isNaN(n3)) { s3 += n3; c3++; }
            const n4 = parseInt(r.score4, 10); if (!isNaN(n4)) { s4 += n4; c4++; }
            const tsParts = (r.timeString || "").split(" ");
            html += `<tr>
                <td style="font-size:12.5px;">${escapeHTML(tsParts[0] || "未知")}<br>${escapeHTML(tsParts[1] || "")}</td>
                <td><strong>${escapeHTML(formatStudentLabel(r.studentId))}</strong></td>
                <td style="text-align:left;">[${escapeHTML(r.restaurant || "未知")}]<br>${escapeHTML(r.meal)}</td>
                <td style="font-size:12.5px; color:var(--ink-soft);">★ 好吃:${r.score1 || "-"}｜速度:${r.score2 || "-"}｜價格:${r.score3 || "-"}｜推薦:${r.score4 || "-"}</td>
                <td style="text-align:left;">${r.comment ? escapeHTML(r.comment) : '<span style="color:var(--ink-muted);">無</span>'}</td>
            </tr>`;
        });
        document.getElementById("reviewTableBody").innerHTML = html || '<tr><td colspan="5" style="color:var(--ink-muted);">目前條件尚無評分</td></tr>';

        if (reviews.length > 0) {
            document.getElementById("reviewStatsArea").style.display = "grid";
            document.getElementById("avgS1").innerHTML = c1 > 0 ? `${(s1 / c1).toFixed(1)}<span style="color:#f5b301;font-size:16px;">★</span>` : "-";
            document.getElementById("avgS2").innerHTML = c2 > 0 ? `${(s2 / c2).toFixed(1)}<span style="color:#f5b301;font-size:16px;">★</span>` : "-";
            document.getElementById("avgS3").innerHTML = c3 > 0 ? `${(s3 / c3).toFixed(1)}<span style="color:#f5b301;font-size:16px;">★</span>` : "-";
            document.getElementById("avgS4").innerHTML = c4 > 0 ? `${(s4 / c4).toFixed(1)}<span style="color:#f5b301;font-size:16px;">★</span>` : "-";
        } else {
            document.getElementById("reviewStatsArea").style.display = "none";
        }
    } catch (e) {
        document.getElementById("reviewTableBody").innerHTML = '<tr><td colspan="5" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

window.clearFilteredReviews = async function () {
    if (!window.currentFilteredReviews.length) return showToast("目前沒有評分可刪除", "warning");
    const restFilter = document.getElementById("reviewRestFilter").value;
    const targetName = restFilter === "all" ? "所有餐廳" : `「${restFilter}」`;
    if (!confirm(`⚠️ 確定要刪除目前顯示的 ${window.currentFilteredReviews.length} 筆 ${targetName} 評分嗎？此動作無法復原！`)) return;
    try {
        for (const r of window.currentFilteredReviews) {
            await deleteDoc(doc(db, "reviews", r.docId));
        }
        await logAdminAction("批次刪除評分", `刪除了 ${window.currentFilteredReviews.length} 筆 ${targetName} 評分`);
        showToast("已刪除評分紀錄", "success");
        loadReviews();
    } catch (e) {
        showToast("刪除失敗", "error");
    }
};

window.loadFeedbacks = async function () {
    document.getElementById("feedbackTableBody").innerHTML = '<tr><td colspan="3">讀取中...</td></tr>';
    try {
        const snap = await getDocs(collection(db, "feedbacks"));
        const feedbacks = [];
        snap.forEach((d) => feedbacks.push(d.data()));
        feedbacks.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        let html = "";
        feedbacks.forEach((f) => {
            const parts = (f.timeString || "").split(" ");
            html += `<tr>
                <td style="font-size:12.5px;">${escapeHTML(parts[0] || "")}<br>${escapeHTML(parts[1] || "")}</td>
                <td><strong>${escapeHTML(formatStudentLabel(f.studentId))}</strong></td>
                <td style="text-align:left; line-height:1.6;">${escapeHTML(f.content)}</td>
            </tr>`;
        });
        document.getElementById("feedbackTableBody").innerHTML = html || '<tr><td colspan="3" style="color:var(--ink-muted);">尚無意見反應</td></tr>';
    } catch (e) {
        document.getElementById("feedbackTableBody").innerHTML = '<tr><td colspan="3" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

window.loadHistoryForEdit = async function () {
    const dateVal = document.getElementById("editHistoryDate").value;
    document.getElementById("editTableBody").innerHTML = '<tr><td colspan="6">讀取中...</td></tr>';
    try {
        const snap = await getDocs(query(collection(db, "orders"), where("date", "==", dateVal)));
        const arr = [];
        snap.forEach((d) => { if (!d.data().isAdjustment) arr.push(d.data()); });
        arr.sort((a, b) => a.studentId - b.studentId);
        let html = "";
        arr.forEach((o) => {
            const paidVal = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? ceilPrice(o.price) : 0);
            html += `<tr>
                <td><strong>${escapeHTML(formatStudentLabel(o.studentId))}</strong></td>
                <td><input type="text" id="editMeal_${o.studentId}" value="${escapeHTML(o.meal)}" style="margin:0;"></td>
                <td><input type="number" id="editPrice_${o.studentId}" value="${ceilPrice(o.price)}" style="width:76px; margin:0; text-align:center;"></td>
                <td><input type="number" id="editPaid_${o.studentId}" value="${paidVal}" style="width:76px; margin:0; text-align:center;"></td>
                <td><label style="cursor:pointer;"><input type="checkbox" id="editCancel_${o.studentId}" ${o.isCancelled ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--ink);vertical-align:middle;"> 作廢</label></td>
                <td><button class="btn btn-primary" style="margin:0; padding:8px 14px;" onclick="saveHistoryEdit('${escapeHTML(dateVal)}', ${o.studentId})">儲存</button></td>
            </tr>`;
        });
        document.getElementById("editTableBody").innerHTML = html || '<tr><td colspan="6" style="color:var(--ink-muted);">無資料</td></tr>';
    } catch (e) {
        document.getElementById("editTableBody").innerHTML = '<tr><td colspan="6" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

window.saveHistoryEdit = async function (dateVal, studentId) {
    const meal = sanitizeInput(document.getElementById(`editMeal_${studentId}`).value, 200);
    const price = ceilPrice(document.getElementById(`editPrice_${studentId}`).value);
    const paidAmount = ceilPrice(document.getElementById(`editPaid_${studentId}`).value);
    const isCancelled = document.getElementById(`editCancel_${studentId}`).checked;
    try {
        await updateDoc(doc(db, "orders", `${dateVal}_${studentId}`), {
            meal,
            price,
            paidAmount,
            isPaid: paidAmount >= price,
            isCancelled
        });
        await logAdminAction("修改歷史紀錄", `修改了 ${dateVal} ${formatStudentLabel(studentId)} 的訂單`);
        showToast("修改成功！排行榜與帳務已同步更新", "success");
    } catch (e) {
        showToast("儲存失敗", "error");
    }
};

window.loadActivityLog = async function () {
    document.getElementById("activityTableBody").innerHTML = '<tr><td colspan="5">讀取中...</td></tr>';
    try {
        const snap = await getDocs(collection(db, "prod_activities"));
        let acts = [];
        snap.forEach((d) => acts.push(d.data()));

        const sourceF = document.getElementById("logSourceFilter").value;
        const dateF = document.getElementById("logDateFilter").value;
        const studentF = document.getElementById("logStudentFilter").value;

        if (sourceF !== "all") acts = acts.filter((a) => a.source === sourceF);
        if (dateF) acts = acts.filter((a) => a.date === dateF);
        if (studentF !== "all") {
            if (studentF === "Admin") acts = acts.filter((a) => a.studentId === "Admin");
            else acts = acts.filter((a) => String(a.studentId) === studentF);
        }

        acts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        let html = "";
        acts.slice(0, 150).forEach((a) => {
            const sourceBadge = a.source === "backend"
                ? '<span style="background:var(--btn-primary-bg);color:var(--btn-primary-ink);padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;">後台</span>'
                : '<span style="background:var(--accent);color:#fff;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;">前台</span>';
            const actText = a.action || "";
            const isWarn = /危險|作廢|刪除|強制|失敗/.test(actText);
            const pillCls = isWarn ? "unpaid" : "info";
            html += `<tr>
                <td style="font-size:12px; color:var(--ink-soft);">${escapeHTML(a.timeString)}</td>
                <td>${sourceBadge}</td>
                <td><strong>${escapeHTML(formatStudentLabel(a.studentId))}</strong></td>
                <td><span class="status-pill ${pillCls}">${escapeHTML(actText)}</span></td>
                <td style="color:var(--ink-soft); text-align:left;">${escapeHTML(a.details)}</td>
            </tr>`;
        });
        document.getElementById("activityTableBody").innerHTML = html || '<tr><td colspan="5" style="color:var(--ink-muted);">尚無符合條件的活動紀錄</td></tr>';
    } catch (e) {
        document.getElementById("activityTableBody").innerHTML = '<tr><td colspan="5" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};
