// ==========================================================================
// 217 午餐訂購系統 v3.0.0 - 前台核心邏輯模組 (order-app.js)
// ==========================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
    getFirestore, doc, setDoc, getDoc, getDocs, updateDoc,
    onSnapshot, collection, query, where
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

import {
    APP_VERSION, FIREBASE_CONFIG,
    escapeHTML, sanitizeInput, ceilPrice, formatStudentLabel,
    getTodayStr, getTomorrowStr, formatTimeNow, withLoadingLock,
    LoginGuard, showToast, initBackgroundTheme, initPWA
} from "./shared-ui.js";

const app = initializeApp(FIREBASE_CONFIG);
const db = getFirestore(app);
const frontendLoginGuard = new LoginGuard("frontend", 5, 60);

const todayStr = getTodayStr();
const tmrStr = getTomorrowStr();

// 全域狀態
let cart = {};
let pendingOrder = { studentId: 0, meal: "", price: 0, basePrice: 0, restaurant: "" };
let currentRestaurant = "";
let currentOrderStep = "authArea";
let rvOrders = [];
let myPieChart = null;
let myLineChart = null;

// 即時監聽器清理參考（避免重複綁定）
let dailyMenuUnsub = null;
let receiptOrderUnsub = null;
let receiptAdjUnsub = null;
let planBOrdersUnsub = null;

window.currentUserId = null;
window.currentViewId = "authArea";
window.editingOrder = null;
window.cloudRestaurantDB = {};
window.preservedNote = null;
window.isSystemLocked = false;
window.currentViewingId = null;

// ==========================================================================
// 1. 初始化、登入防護與強制登出監聽
// ==========================================================================

initBackgroundTheme("bg-theme-4");
initPWA("order");

window.logStudentAction = async function (actionName, detailsStr, overrideId = null) {
    const actor = overrideId !== null ? overrideId : window.currentUserId;
    if (!actor) return;
    try {
        const now = new Date();
        await setDoc(doc(db, "prod_activities", `${now.getTime()}_student_${actor}`), {
            source: "frontend",
            studentId: actor,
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
    const passInput = document.getElementById("loginPassword");
    if (passInput) {
        passInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") window.doLogin();
        });
    }

    const wishDateEl = document.getElementById("wishDate");
    if (wishDateEl) {
        wishDateEl.value = tmrStr;
        wishDateEl.min = tmrStr;
    }

    const savedId = localStorage.getItem("loggedInUser_217");
    if (!savedId) {
        document.getElementById("loginPage").style.display = "flex";
        document.getElementById("mainApp").style.display = "none";
        frontendLoginGuard.bindUI(
            document.getElementById("frontendLockoutBox"),
            document.getElementById("frontendLoginBtn")
        );
    } else {
        document.getElementById("loginPage").style.display = "none";
        document.getElementById("mainApp").style.display = "block";
        setupUser(savedId);
        await loadCloudMenus();
        checkToS();
    }

    listenToForceLogout();
});

window.loadCloudMenus = async function () {
    try {
        const snap = await getDocs(collection(db, "restaurants"));
        window.cloudRestaurantDB = {};
        const names = [];
        snap.forEach((d) => {
            window.cloudRestaurantDB[d.id] = d.data();
            names.push(d.id);
        });
        names.sort((a, b) => a.localeCompare(b, "zh-TW"));
        let restOpts = "";
        names.forEach((r) => {
            restOpts += `<option value="${escapeHTML(r)}">${escapeHTML(r)}</option>`;
        });
        if (document.getElementById("wishRestaurant")) document.getElementById("wishRestaurant").innerHTML = restOpts;
        if (document.getElementById("mo_restaurantSelect")) document.getElementById("mo_restaurantSelect").innerHTML = restOpts;
    } catch (e) {
        console.error("載入菜單失敗:", e);
        showToast("無法讀取雲端菜單，請檢查網路連線", "error");
    }
};

function listenToForceLogout() {
    onSnapshot(doc(db, "system", "settings"), (docSnap) => {
        if (docSnap.exists() && docSnap.data().forceLogoutTimestamp) {
            const ts = docSnap.data().forceLogoutTimestamp;
            const last = localStorage.getItem("lastForceLogoutTime_217");
            const isLoggedIn = localStorage.getItem("loggedInUser_217");

            if (!last || parseInt(ts, 10) > parseInt(last, 10)) {
                localStorage.setItem("lastForceLogoutTime_217", String(ts));
                if (isLoggedIn) {
                    localStorage.removeItem("loggedInUser_217");
                    alert("⚠️ 系統公告：管理員已重置所有前台裝置，請重新登入！");
                    location.reload();
                }
            }
        }
    });
}

window.doLogin = async function () {
    const lockBox = document.getElementById("frontendLockoutBox");
    const btn = document.getElementById("frontendLoginBtn");

    if (frontendLoginGuard.isLocked()) {
        frontendLoginGuard.bindUI(lockBox, btn);
        return;
    }

    const acc = sanitizeInput(document.getElementById("loginAccount").value, 32);
    const pass = sanitizeInput(document.getElementById("loginPassword").value, 32);

    let id = null;
    if (acc === "teacher" && pass === "teacher") {
        id = 99;
    } else {
        const match = acc.match(/^217(0[1-9]|[1-2][0-8])$/);
        if (match) {
            const parsedId = parseInt(match[1], 10);
            const expectedPass = parsedId === 21 ? "lunch410605" : `lunch${410576 + parsedId}`;
            if (pass === expectedPass) {
                id = parsedId;
            }
        }
    }

    if (id !== null) {
        frontendLoginGuard.reset();
        localStorage.setItem("loggedInUser_217", String(id));
        window.currentUserId = id;
        await logStudentAction("登入系統", "登入成功");
        location.reload();
    } else {
        const res = frontendLoginGuard.recordFailure();
        await logStudentAction("登入失敗警示", `前台登入失敗（輸入帳號：${acc || "空白"}）`, acc || "Unknown");
        if (res.lockedNow) {
            frontendLoginGuard.bindUI(lockBox, btn);
            showToast(`連續錯誤過多，已鎖定 ${res.lockSeconds} 秒`, "error");
        } else {
            showToast(`帳號或密碼錯誤（剩餘 ${res.remainingAttempts} 次機會）`, "error");
        }
    }
};

window.logout = async function () {
    if (!confirm("確定要登出或切換帳號嗎？")) return;
    await logStudentAction("登出系統", "登出");
    localStorage.removeItem("loggedInUser_217");
    location.reload();
};

function setupUser(id) {
    window.currentUserId = parseInt(id, 10);
    const displayLabel = formatStudentLabel(window.currentUserId);
    document.getElementById("sidebarLoggedId").innerText = displayLabel;
    document.querySelectorAll(".display-user-id").forEach((el) => {
        el.innerText = displayLabel;
    });
}

function checkToS() {
    if (!localStorage.getItem("tosAgreed_217")) {
        document.getElementById("tosModal").classList.add("active");
    } else {
        initSystem();
        listenToAnnouncement();
    }
}

window.agreeToS = function () {
    localStorage.setItem("tosAgreed_217", "true");
    document.getElementById("tosModal").classList.remove("active");
    initSystem();
    listenToAnnouncement();
};

// ==========================================================================
// 2. 畫面切換、麵包屑、側邊選單與靜態說明頁
// ==========================================================================

function cleanupReceiptListeners() {
    if (receiptOrderUnsub) { receiptOrderUnsub(); receiptOrderUnsub = null; }
    if (receiptAdjUnsub) { receiptAdjUnsub(); receiptAdjUnsub = null; }
}

function hideAllSections() {
    document.querySelectorAll(".order-view").forEach((el) => {
        el.style.display = "none";
    });
}

window.toggleMenu = function () {
    document.getElementById("sidebar").classList.toggle("active");
    document.getElementById("overlay").classList.toggle("active");
};

window.setView = function (viewId) {
    if (viewId !== "receiptArea") cleanupReceiptListeners();
    hideAllSections();
    const target = document.getElementById(viewId);
    if (target) target.style.display = "block";
    window.currentViewId = viewId;
    updateBreadcrumb(viewId);
    window.scrollTo(0, 0);

    document.getElementById("miniCartPanel").style.display = "none";
    document.getElementById("miniCartIcon").innerText = "expand_less";

    if (viewId === "menuArea" && Object.keys(cart).some((k) => cart[k].q > 0)) {
        document.getElementById("cartFab").style.display = "flex";
    } else {
        document.getElementById("cartFab").style.display = "none";
    }
};

function updateBreadcrumb(viewId) {
    const bar = document.getElementById("breadcrumbBar");
    const links = document.getElementById("breadcrumbLinks");
    if (["authArea", "loginPage", "lockedScreen", "planBDashboard"].includes(viewId)) {
        bar.style.display = "none";
        return;
    }
    bar.style.display = "flex";

    let html = '<a onclick="gotoHome()"><span class="material-symbols-outlined" style="font-size:16px;">home</span> 首頁</a>';
    const sep = '<span class="separator">»</span>';
    const viewsData = {
        menuArea: { icon: "restaurant_menu", label: "餐廳菜單" },
        customizeArea: { icon: "tune", label: "客製化選項" },
        reviewArea: { icon: "fact_check", label: "確認訂單" },
        receiptArea: { icon: "receipt_long", label: "訂單明細" },
        menuOverviewArea: { icon: "menu_book", label: "菜單總覽" },
        personalHistoryArea: { icon: "history", label: "歷史紀錄與分析" },
        reviewPageArea: { icon: "star", label: "餐點評分" },
        feedbackPageArea: { icon: "forum", label: "意見與許願池" },
        historyModal: { icon: "leaderboard", label: "歷代排行榜" },
        updateLogArea: { icon: "update", label: "網頁更新紀錄" },
        infoCard: { icon: "info", label: "資訊與說明" }
    };

    const current = viewsData[viewId];
    if (!current) return;

    if (viewId === "customizeArea") {
        html += `${sep} <a onclick="backToMenu()"><span class="material-symbols-outlined" style="font-size:16px;">restaurant_menu</span> 餐廳菜單</a>`;
    } else if (viewId === "reviewArea") {
        html += `${sep} <a onclick="backToMenu()">餐廳菜單</a> ${sep} <a onclick="backToCustomize()">客製化選項</a>`;
    }

    html += `${sep} <span class="current"><span class="material-symbols-outlined" style="font-size:16px;">${current.icon}</span> ${current.label}</span>`;
    links.innerHTML = html;
}

window.goBackStep = function () {
    if (window.currentViewId === "menuArea") gotoHome();
    else if (window.currentViewId === "customizeArea") backToMenu();
    else if (window.currentViewId === "reviewArea") backToCustomize();
    else gotoHome();
};

window.gotoHome = function () {
    window.editingOrder = null;
    if (window.isSystemLocked) {
        currentOrderStep = "lockedScreen";
        setView("lockedScreen");
    } else {
        currentOrderStep = "authArea";
        setView("authArea");
    }
};

window.resumeOrderFlow = function () {
    let target = (currentOrderStep && currentOrderStep !== "authArea" && currentOrderStep !== "receiptArea")
        ? currentOrderStep
        : "authArea";
    if (window.isSystemLocked && target === "authArea") target = "lockedScreen";
    setView(target);
};

window.showMenuOverview = function () {
    setView("menuOverviewArea");
    const sel = document.getElementById("mo_restaurantSelect");
    if (sel && sel.value) renderMenuOverview(sel.value);
};
window.showFeedbackPage = function () { setView("feedbackPageArea"); };
window.showReviewPage = function () { setView("reviewPageArea"); };
window.showUpdateLog = function () { setView("updateLogArea"); };
window.showInfoPage = function (titleHtml, contentHtml) {
    document.getElementById("infoTitle").innerHTML = titleHtml;
    document.getElementById("infoContent").innerHTML = contentHtml;
    setView("infoCard");
};

window.showAboutPage = function () {
    showInfoPage(
        "關於本站",
        `
        <div style="font-size:14px; line-height:1.8; color:var(--ink-soft);">
            <p style="font-size:15.5px; font-weight:700; color:var(--ink); margin-top:0; text-align:center;">
                「用科技解決午餐的混亂，讓每一碗麵都準時送到你桌上。」
            </p>
            <hr style="border:0; border-top:1px solid var(--border); margin:16px 0;">
            <div style="margin-bottom:16px;">
                <h3 style="margin:0 0 6px 0; font-size:15px;">開發緣起與初衷</h3>
                <p style="margin:0;">高中生活步調緊湊，午餐訂購看似日常小事，過往卻充滿各類痛點：通訊群組訊息洗版造成漏單漏登記、紙本劃記統計耗時費力、店家突發公休時應變混亂，以及收退款與找零時繁瑣且易生爭議的帳務核對。本系統專為班級量身打造，將傳統作業全面數位化，致力建立一套高效、精準、透明且具備高度防呆機制的點餐生態系。</p>
            </div>
            <div style="margin-bottom:16px;">
                <h3 style="margin:0 0 6px 0; font-size:15px;">系統變革歷程</h3>
                <ul style="margin:0; padding-left:20px; line-height:1.75;">
                    <li>2026/09/04：開始創作與架構規劃。</li>
                    <li>2026/09/05：推行 Beta 測試版，確立核心下單與記帳邏輯。</li>
                    <li>2026/09/06：推出多樣化全新菜單，正式上線營運。</li>
                    <li>2026/12：全面升級 v3.0.0 極簡 PWA 雙 App 架構。</li>
                </ul>
            </div>
            <div style="margin-bottom:16px;">
                <h3 style="margin:0 0 6px 0; font-size:15px;">設計精神與理念</h3>
                <p style="margin:0;">資訊科技的價值在於優化流程與解決真實問題。217 午餐訂購系統不僅是點餐工具，更是班級自治與現代化資訊管理的具體實踐。透過清晰透明的電磁紀錄與直覺友善的操作介面，有效分擔負責人的繁重雜務，同時提供全班同學順暢、安心的點餐體驗。</p>
            </div>
            <hr style="border:0; border-top:1px solid var(--border); margin:16px 0;">
            <div style="text-align:right; font-size:13px; color:var(--ink-muted); line-height:1.6;">
                <div>系統版本：217 午餐訂購系統 ${APP_VERSION}</div>
                <div>網頁開發與系統架構設計：<span style="font-weight:700; color:var(--ink);">羅亦承</span></div>
            </div>
        </div>
        `
    );
};

window.showFaqPage = function () {
    showInfoPage(
        '<span class="material-symbols-outlined">help</span> 常見問題 (FAQ)',
        `
        <div style="font-size:14px; line-height:1.75; color:var(--ink-soft);">
            <div style="margin-bottom:16px; background:var(--surface-subtle); padding:14px; border-radius:12px; border:1px solid var(--border);">
                <h3 style="margin:0 0 8px 0; font-size:15px;">一、點餐時間與系統狀態</h3>
                <p><b>Q1：每天點餐時間有什麼限制？超過時間還能訂嗎？</b><br>A：預設開放時段為每日 <b>06:00 至 11:00</b>，截止時間一到系統將自動鎖定，請務必提早下單。</p>
                <p><b>Q2：為什麼畫面顯示「目前無法點餐」？</b><br>A：通常為非開放點餐時段，或負責人尚未排定今日餐廳。此時依舊可查詢「當日狀態」、「歷史紀錄」與「菜單總覽」。</p>
                <p style="margin-bottom:0;"><b>Q3：為什麼突然提示「管理員已重置裝置」並被登出？</b><br>A：當負責人進行系統重置時會發送全班同步指令，直接重新輸入座號密碼登入即可。</p>
            </div>
            <div style="margin-bottom:16px; background:var(--surface-subtle); padding:14px; border-radius:12px; border:1px solid var(--border);">
                <h3 style="margin:0 0 8px 0; font-size:15px;">二、購物車、暫不開放與一鍵帶入</h3>
                <p><b>Q4：為什麼有些餐點呈反灰並顯示「現在不開放此品項」？</b><br>A：代表該品項目前為期間限定或店家暫停供應，系統會保留品項名稱但暫時鎖定無法加入購物車。</p>
                <p><b>Q5：什麼是「⚡ 一鍵帶入上次在這家店的點法」？</b><br>A：系統會在你的手機依「座號＋餐廳」自動記憶上次點的品項與客製化勾選，下次點同一家店按一下就能直接帶入，並會自動排除目前暫不開放的品項與套用最新價格。</p>
                <p><b>Q6：進到客製化頁面後，點錯的品項可以刪掉嗎？</b><br>A：可以！點擊該餐點卡片右上角垃圾桶即可單獨移除（至少需保留一項餐點，若要全清請返回菜單）。</p>
                <p style="margin-bottom:0;"><b>Q7：菜單上的「週三限定特餐」平常怎麼看不到？</b><br>A：系統內建星期偵測機制，僅在週三自動解鎖上架，其餘日子自動隱藏。</p>
            </div>
            <div style="margin-bottom:16px; background:var(--surface-subtle); padding:14px; border-radius:12px; border:1px solid var(--border);">
                <h3 style="margin:0 0 8px 0; font-size:15px;">三、訂單修改、繳費與個人帳戶</h3>
                <p><b>Q8：送出訂單後中途想換餐或加點怎麼辦？</b><br>A：在截止前點選「當日狀態」→「修改 / 加點今日餐點」，可選擇保留原本餐點與客製化選項繼續調整，已繳納金額會自動繼承並計算多退少補。</p>
                <p><b>Q9：點了「我已繳費了！發送通知」後，何時會變已結清？</b><br>A：等負責人實際收到現金核對無誤、於後台按下結清後，你的「當日狀態」畫面會即時自動更新為「已結清」。</p>
                <p style="margin-bottom:0;"><b>Q10：金額若有小數點怎麼算？</b><br>A：系統全面採用<b>小數點無條件進位 (Math.ceil)</b>，金額一律取整數。</p>
            </div>
            <div style="background:var(--surface-subtle); padding:14px; border-radius:12px; border:1px solid var(--border);">
                <h3 style="margin:0 0 8px 0; font-size:15px;">四、突發備案與桌面 App</h3>
                <p><b>Q11：店家臨時公休啟動備案怎麼辦？</b><br>A：負責人啟動備案並經最終確認名單送出後，首頁會顯示統一改訂餐點與每個人的補退款狀態。</p>
                <p style="margin-bottom:0;"><b>Q12：怎麼把這個網站變成手機桌面 App？</b><br>A：iPhone 請用 Safari 點下方分享鈕 →「加入主畫面」；Android 請用 Chrome 點「安裝應用程式」即可全螢幕像 App 使用。</p>
            </div>
        </div>
        `
    );
};

// ==========================================================================
// 3. 系統狀態初始化、菜單渲染、暫不開放鎖定與一鍵帶入上次點法
// ==========================================================================

async function initSystem() {
    try {
        const setSnap = await getDoc(doc(db, "system", "settings"));
        let st = "06:00";
        let et = "11:00";
        let planBLocked = false;
        if (setSnap.exists()) {
            st = setSnap.data().orderStartTime || "06:00";
            et = setSnap.data().orderEndTime || "11:00";
            planBLocked = Boolean(setSnap.data().planBLocked);
        }

        const now = new Date();
        const ct = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

        if (ct < st || ct > et || planBLocked) {
            window.isSystemLocked = true;
            const msg = planBLocked && ct >= st && ct <= et
                ? "⚠️ 系統目前為「備案鎖定狀態」，常規點餐入口已關閉！<br>請查看緊急廣播或下方備案狀態。"
                : `目前非點餐時間。<br><span style="font-size:14px; font-weight:normal; color:var(--ink-muted);">開放時間為：${escapeHTML(st)} ~ ${escapeHTML(et)}</span>`;
            currentOrderStep = "lockedScreen";
            if (window.currentViewId !== "planBDashboard") showLocked(msg);
            const menuSnap = await getDoc(doc(db, "dailyMenus", todayStr));
            if (menuSnap.exists()) currentRestaurant = menuSnap.data().restaurant;
            return;
        }

        if (dailyMenuUnsub) dailyMenuUnsub();
        dailyMenuUnsub = onSnapshot(doc(db, "dailyMenus", todayStr), async (menuSnap) => {
            if (!menuSnap.exists()) {
                currentOrderStep = "lockedScreen";
                window.isSystemLocked = true;
                if (window.currentViewId !== "planBDashboard") {
                    showLocked("⚠️ 負責人尚未設定今日午餐<br><span style='font-size:14px; font-weight:normal; color:var(--ink-muted); margin-top:6px; display:inline-block;'>請等候排程或在選單使用「菜單總覽」預覽</span>");
                }
            } else {
                window.isSystemLocked = false;
                const newRest = menuSnap.data().restaurant;
                if (currentRestaurant && currentRestaurant !== newRest) {
                    currentRestaurant = newRest;
                    cart = {};
                    await buildMenuForm(currentRestaurant);
                    if (["menuArea", "customizeArea", "reviewArea"].includes(window.currentViewId)) {
                        setView("menuArea");
                        showToast(`今日餐廳已更新為「${newRest}」`, "info");
                    }
                } else if (!currentRestaurant) {
                    currentRestaurant = newRest;
                    currentOrderStep = "authArea";
                    if (window.currentViewId !== "planBDashboard") setView("authArea");
                }
            }
        });
    } catch (e) {
        showLocked("連線異常（請確認網路狀態或稍後按右上角重整）");
    }
}

function showLocked(msgHtml) {
    document.getElementById("lockedReason").innerHTML = msgHtml;
    setView("lockedScreen");
}

window.verifyStudent = async function () {
    if (window.isSystemLocked) {
        return showToast("系統目前暫不開放常規點餐", "warning");
    }
    pendingOrder.studentId = window.currentUserId;
    const docSnap = await getDoc(doc(db, "orders", `${todayStr}_${window.currentUserId}`));
    if (docSnap.exists() && !docSnap.data().isCancelled && !docSnap.data().isAdjustment) {
        showToast("你今天已經點過餐囉！為你切換至當日狀態", "info");
        return checkStatusQuick();
    }
    currentOrderStep = "menuArea";
    await buildMenuForm(currentRestaurant);
    setView("menuArea");
};

// 取得餐廳所有品項查找表
function getMenuItemMap(restName) {
    const map = {};
    const rd = window.cloudRestaurantDB[restName];
    if (!rd || !rd.menu) return map;
    rd.menu.forEach((cat) => {
        (cat.items || []).forEach((it) => {
            map[it.name] = {
                name: it.name,
                price: ceilPrice(it.price),
                isUnavailable: Boolean(it.isUnavailable),
                optionsHtml: it.optionsHtml
            };
        });
    });
    return map;
}

// ⚡ 儲存 / 讀取該座號在該餐廳的上次點法
function getRepeatStorageKey(restName) {
    return `lastOrder_217_${window.currentUserId}_${restName}`;
}

function saveLastOrderPreference(restName, cartSnapshot, noteStr) {
    try {
        const itemsObj = {};
        Object.entries(cartSnapshot).forEach(([n, info]) => {
            if (info.q > 0) itemsObj[n] = info.q;
        });
        if (Object.keys(itemsObj).length === 0) return;
        localStorage.setItem(getRepeatStorageKey(restName), JSON.stringify({
            items: itemsObj,
            note: noteStr || "",
            savedAt: Date.now()
        }));
    } catch {
        // 忽略瀏覽器儲存限制
    }
}

function refreshRepeatBanner(restName) {
    const banner = document.getElementById("repeatOrderBanner");
    const preview = document.getElementById("repeatOrderPreview");
    if (!banner || !preview) return;
    try {
        const raw = localStorage.getItem(getRepeatStorageKey(restName));
        if (!raw) {
            banner.classList.remove("active");
            return;
        }
        const saved = JSON.parse(raw);
        const entries = Object.entries(saved.items || {}).filter(([, q]) => q > 0);
        if (entries.length === 0) {
            banner.classList.remove("active");
            return;
        }
        preview.innerText = entries.map(([n, q]) => `${n} ×${q}`).join("、");
        banner.classList.add("active");
    } catch {
        banner.classList.remove("active");
    }
}

window.applyRepeatLastOrder = function () {
    try {
        const raw = localStorage.getItem(getRepeatStorageKey(currentRestaurant));
        if (!raw) return;
        const saved = JSON.parse(raw);
        const itemMap = getMenuItemMap(currentRestaurant);

        cart = {};
        const skipped = [];
        let addedCount = 0;

        Object.entries(saved.items || {}).forEach(([name, qty]) => {
            const info = itemMap[name];
            if (!info || info.isUnavailable) {
                skipped.push(name);
            } else {
                cart[name] = { p: info.price, q: parseInt(qty, 10) || 1 };
                addedCount++;
            }
        });

        // 同步更新畫面上所有品項數量顯示
        document.querySelectorAll(".qty-display").forEach((el) => {
            const name = decodeURIComponent(el.getAttribute("data-qty-enc") || "");
            el.innerText = cart[name] ? cart[name].q : 0;
        });
        refreshCartState();

        if (addedCount === 0) {
            return showToast("上次點的品項目前皆暫不開放或已下架，請重新挑選", "warning", 3500);
        }

        window.preservedNote = saved.note || "";
        if (skipped.length > 0) {
            showToast(`已帶入上次點法（略過暫不開放：${skipped.join("、")}）`, "warning", 3500);
        } else {
            showToast("已帶入上次點法與客製化選項！", "success");
        }
        goToCustomize();
    } catch (e) {
        showToast("無法載入上次點法", "error");
    }
};

function renderMenuItemCardHtml(item, extraStyle = "") {
    const safeName = escapeHTML(item.name);
    const encName = encodeURIComponent(item.name);
    const price = ceilPrice(item.price);

    if (item.isUnavailable) {
        return `
            <div class="menu-item unavailable" style="${extraStyle}">
                <div>
                    <div class="item-name">${safeName}</div>
                </div>
                <span class="unavailable-tag">現在不開放此品項</span>
            </div>
        `;
    }

    return `
        <div class="menu-item" style="${extraStyle}">
            <div>
                <div class="item-name">${safeName}</div>
                <div class="item-price">$${price}</div>
            </div>
            <div class="qty-controls">
                <button type="button" class="qty-btn" onclick="updateCart('${encName}', ${price}, -1)" aria-label="減少"><span class="material-symbols-outlined" style="margin:0;font-size:18px;">remove</span></button>
                <span class="qty-display" data-qty-enc="${encName}">0</span>
                <button type="button" class="qty-btn plus" onclick="updateCart('${encName}', ${price}, 1)" aria-label="增加"><span class="material-symbols-outlined" style="margin:0;font-size:18px;">add</span></button>
            </div>
        </div>
    `;
}

async function buildMenuForm(rn) {
    document.getElementById("displayRestaurant").innerText = rn;
    const rd = window.cloudRestaurantDB[rn] || { menu: [] };
    const itemMap = getMenuItemMap(rn);
    const isWednesday = new Date().getDay() === 3;

    refreshRepeatBanner(rn);

    let topItems = [];
    try {
        const snap = await getDocs(query(collection(db, "orders"), where("restaurant", "==", rn)));
        const counts = {};
        snap.forEach((d) => {
            const o = d.data();
            if (!o.isCancelled && !o.isAdjustment) {
                (o.meal || "").split(", ").forEach((m) => {
                    const match = m.match(/^(.*)\s+x(\d+)$/);
                    if (match) {
                        const nm = match[1].trim();
                        counts[nm] = (counts[nm] || 0) + parseInt(match[2], 10);
                    }
                });
            }
        });
        topItems = Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .map((e) => e[0])
            .filter((nm) => itemMap[nm] && !itemMap[nm].isUnavailable)
            .slice(0, 3);
    } catch (e) {}

    let nh = "";
    let mh = "";
    let catIndex = 0;

    if (topItems.length > 0) {
        const cid = "cat-hot";
        nh += `<div class="cat-tab" data-target="${cid}" onclick="scrollToCat('${cid}')">🔥 熱門推薦</div>`;
        mh += `<div id="${cid}" class="menu-section"><div class="menu-category" style="color:var(--danger); display:flex; align-items:center;"><span class="material-symbols-outlined" style="margin-right:4px;">local_fire_department</span>歷代熱門推薦</div>`;
        topItems.forEach((nm) => {
            mh += renderMenuItemCardHtml(itemMap[nm], "border-left:4px solid var(--danger);");
        });
        mh += "</div>";
    }

    if (rd.menu && rd.menu.length > 0) {
        rd.menu.forEach((g) => {
            if ((g.category || "").includes("週三") && !isWednesday) return;
            const cid = `cat-${catIndex++}`;
            nh += `<div class="cat-tab" data-target="${cid}" onclick="scrollToCat('${cid}')">${escapeHTML(g.category)}</div>`;
            mh += `<div id="${cid}" class="menu-section"><div class="menu-category">${escapeHTML(g.category)}</div>`;
            (g.items || []).forEach((it) => {
                mh += renderMenuItemCardHtml(it);
            });
            mh += "</div>";
        });
    } else {
        mh = '<p style="color:var(--ink-muted); text-align:center;">該餐廳目前沒有任何菜單資料。</p>';
    }

    document.getElementById("categoryNav").innerHTML = nh;
    document.getElementById("fullMenuContainer").innerHTML = mh;

    const firstTab = document.querySelector(".cat-tab");
    if (firstTab) firstTab.classList.add("active");

    Object.entries(cart).forEach(([nm, info]) => {
        if (info.q > 0) {
            const enc = encodeURIComponent(nm);
            document.querySelectorAll(`[data-qty-enc="${enc}"]`).forEach((el) => {
                el.innerText = info.q;
            });
        }
    });
    refreshCartState();
}

window.scrollToCat = function (id) {
    const target = document.getElementById(id);
    if (target) window.scrollTo({ top: target.offsetTop - 165, behavior: "smooth" });
};

window.addEventListener("scroll", () => {
    if (window.currentViewId !== "menuArea") return;
    let current = "";
    document.querySelectorAll(".menu-section").forEach((sec) => {
        if (window.scrollY >= sec.offsetTop - 180) current = sec.getAttribute("id");
    });
    document.querySelectorAll(".cat-tab").forEach((tab) => {
        tab.classList.remove("active");
        if (tab.getAttribute("data-target") === current) {
            tab.classList.add("active");
            tab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
        }
    });
});

// ==========================================================================
// 4. 購物車、客製化、安全重新算價與送出訂單
// ==========================================================================

window.updateCart = function (encName, price, delta) {
    const n = decodeURIComponent(encName);
    const itemMap = getMenuItemMap(currentRestaurant);
    if (delta > 0 && itemMap[n] && itemMap[n].isUnavailable) {
        return showToast("現在不開放此品項", "warning");
    }
    const latestPrice = itemMap[n] ? itemMap[n].price : ceilPrice(price);
    if (!cart[n]) cart[n] = { p: latestPrice, q: 0 };
    cart[n].p = latestPrice;
    cart[n].q = Math.max(0, cart[n].q + delta);
    document.querySelectorAll(`[data-qty-enc="${encName}"]`).forEach((el) => {
        el.innerText = cart[n].q;
    });
    refreshCartState();
};

function renderMiniCart() {
    let h = "";
    Object.entries(cart).forEach(([k, info]) => {
        if (info.q > 0) {
            const enc = encodeURIComponent(k);
            h += `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; border-bottom:1px dashed var(--border); padding-bottom:6px;">
                    <span style="flex:1; padding-right:8px;">${escapeHTML(k)}</span>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <strong class="num" style="color:var(--danger);">×${info.q}</strong>
                        <span class="material-symbols-outlined" style="font-size:18px; color:var(--ink-muted); cursor:pointer; margin:0;" onclick="removeMiniCartItem('${enc}')">close</span>
                    </div>
                  </div>`;
        }
    });
    document.getElementById("miniCartList").innerHTML = h;
}

window.removeMiniCartItem = function (encName) {
    const n = decodeURIComponent(encName);
    if (cart[n]) {
        cart[n].q = 0;
        document.querySelectorAll(`[data-qty-enc="${encName}"]`).forEach((el) => { el.innerText = "0"; });
        refreshCartState();
    }
};

function refreshCartState() {
    let tq = 0;
    let tp = 0;
    Object.values(cart).forEach((info) => {
        tq += info.q;
        tp += info.q * info.p;
    });
    const fab = document.getElementById("cartFab");
    const miniCart = document.getElementById("miniCartPanel");

    if (tq > 0) {
        fab.style.display = "flex";
        document.getElementById("cartTotal").innerText = ceilPrice(tp);
        if (miniCart.style.display === "block") renderMiniCart();
    } else {
        fab.style.display = "none";
        miniCart.style.display = "none";
    }
}

window.toggleMiniCart = function () {
    const panel = document.getElementById("miniCartPanel");
    const icon = document.getElementById("miniCartIcon");
    if (panel.style.display === "none" || panel.style.display === "") {
        renderMiniCart();
        panel.style.display = "block";
        icon.innerText = "expand_more";
    } else {
        panel.style.display = "none";
        icon.innerText = "expand_less";
    }
};

function resolveItemOptionsHtml(restData, itemName) {
    let itemOptsHtml = "";
    let hasItemSpecific = false;
    (restData.menu || []).forEach((cat) => {
        (cat.items || []).forEach((i) => {
            if (i.name === itemName && i.optionsHtml !== undefined) {
                hasItemSpecific = true;
                itemOptsHtml = i.optionsHtml || "";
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

// 建立防竄改的「品項 → 合法選項價目表」
function buildTrustedOptionPriceMap(restData, itemName) {
    const priceMap = {};
    const rawHtml = resolveItemOptionsHtml(restData, itemName);
    if (!rawHtml) return priceMap;
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = rawHtml;
    tempDiv.querySelectorAll("input[value]").forEach((inp) => {
        priceMap[inp.value] = ceilPrice(inp.getAttribute("data-price") || 0);
    });
    return priceMap;
}

window.removeCustItem = function (encName, price, blockId) {
    const mealName = decodeURIComponent(encName);
    let totalQ = 0;
    Object.values(cart).forEach((info) => { totalQ += info.q; });

    if (totalQ <= 1) {
        return showToast("購物車至少需保留一項餐點！若要重選請點左下角「返回加點」", "warning", 3200);
    }

    if (!confirm(`確定要刪除這份【${mealName}】嗎？`)) return;
    cart[mealName].q -= 1;
    document.querySelectorAll(`[data-qty-enc="${encName}"]`).forEach((el) => {
        el.innerText = cart[mealName].q;
    });

    pendingOrder.basePrice = Math.max(0, pendingOrder.basePrice - ceilPrice(price));
    document.getElementById("c_basePrice").innerText = pendingOrder.basePrice;

    const meals = [];
    Object.entries(cart).forEach(([k, info]) => {
        if (info.q > 0) meals.push(`${k} x${info.q}`);
    });
    pendingOrder.meal = meals.join(", ");
    document.getElementById("c_mealName").innerHTML = meals.map((m) => escapeHTML(m)).join("<br>");

    let tp = 0;
    Object.values(cart).forEach((info) => { tp += info.q * info.p; });
    document.getElementById("cartTotal").innerText = ceilPrice(tp);

    const blockEl = document.getElementById(blockId);
    if (blockEl) blockEl.remove();
};

window.goToCustomize = function () {
    const restData = window.cloudRestaurantDB[currentRestaurant] || { menu: [], options: "" };
    const itemMap = getMenuItemMap(currentRestaurant);
    const meals = [];
    let bp = 0;
    let ch = "";
    let blockCounter = 0;

    Object.entries(cart).forEach(([n, info]) => {
        if (info.q <= 0) return;
        if (itemMap[n] && itemMap[n].isUnavailable) {
            info.q = 0;
            return;
        }
        const trustedPrice = itemMap[n] ? itemMap[n].price : ceilPrice(info.p);
        info.p = trustedPrice;
        meals.push(`${n} x${info.q}`);
        bp += trustedPrice * info.q;

        const itemOptsHtml = resolveItemOptionsHtml(restData, n);
        const encName = encodeURIComponent(n);
        const safeNameAttr = escapeHTML(n);

        for (let i = 0; i < info.q; i++) {
            const blockId = `cust_block_${blockCounter++}`;
            ch += `<div id="${blockId}" style="margin-bottom:12px; padding:16px; background:#fff; border:1px solid var(--border); border-radius:12px; box-shadow:var(--shadow-sm);">`;
            ch += `<div style="font-weight:700; color:var(--ink); margin-bottom:10px; font-size:15px; display:flex; justify-content:space-between; align-items:center;">`;
            ch += `<div style="display:flex; align-items:center; gap:6px;"><span class="material-symbols-outlined" style="color:var(--danger); font-size:18px; margin:0;">restaurant</span> ${escapeHTML(n)} <span style="font-size:12.5px; color:var(--ink-soft); font-weight:600; background:var(--surface-subtle); padding:2px 8px; border-radius:999px;">第 ${i + 1} 份</span></div>`;
            ch += `<button type="button" onclick="removeCustItem('${encName}', ${trustedPrice}, '${blockId}')" style="background:transparent; border:none; color:var(--danger); cursor:pointer; padding:4px; display:flex; align-items:center;" aria-label="刪除此份"><span class="material-symbols-outlined" style="font-size:20px;margin:0;">delete</span></button>`;
            ch += `</div>`;

            const optHtml = itemOptsHtml
                .replace(/<input type="checkbox"/g, `<input type="checkbox" data-meal="${safeNameAttr}" data-idx="${i}"`)
                .replace(/<input type="radio"/g, `<input type="radio" data-meal="${safeNameAttr}" data-idx="${i}"`)
                .replace(/\{idx\}/g, i);

            if (!optHtml.trim()) {
                ch += '<div style="color:var(--ink-muted); font-size:13px;">此餐點無特殊客製化選項</div></div>';
            } else {
                ch += `<div class="checkbox-group">${optHtml}</div></div>`;
            }
        }
    });

    if (meals.length === 0) {
        return showToast("請先選擇至少一項開放供應的餐點", "warning");
    }

    pendingOrder.meal = meals.join(", ");
    pendingOrder.basePrice = ceilPrice(bp);
    document.getElementById("c_mealName").innerHTML = meals.map((m) => escapeHTML(m)).join("<br>");
    document.getElementById("c_basePrice").innerText = pendingOrder.basePrice;
    document.getElementById("dynamicOptions").innerHTML = ch;

    if (window.preservedNote) {
        const noteParts = window.preservedNote.split(" | ");
        document.querySelectorAll('#dynamicOptions input[type="checkbox"], #dynamicOptions input[type="radio"]').forEach((cb) => {
            const k = `${cb.getAttribute("data-meal")}(第${parseInt(cb.getAttribute("data-idx"), 10) + 1}份):`;
            const targetPart = noteParts.find((p) => p.trim().startsWith(k));
            if (targetPart) {
                const selectedList = targetPart.trim().substring(k.length).split(",").map((s) => s.trim());
                if (selectedList.includes(cb.value)) cb.checked = true;
            }
        });
        const globalNoteMatch = window.preservedNote.match(/全單備註:\s*([^|]+)/);
        document.getElementById("orderNote").value = globalNoteMatch ? globalNoteMatch[1].trim() : "";
        window.preservedNote = null;
    }

    document.getElementById("miniCartPanel").style.display = "none";
    document.getElementById("miniCartIcon").innerText = "expand_less";
    currentOrderStep = "customizeArea";
    setView("customizeArea");
};

window.backToMenu = function () {
    currentOrderStep = "menuArea";
    setView("menuArea");
};

// 安全核算總價（對照雲端最新菜單單價與合法客製加價）
function computeVerifiedOrderFromUI() {
    const restData = window.cloudRestaurantDB[currentRestaurant] || { menu: [], options: "" };
    const itemMap = getMenuItemMap(currentRestaurant);
    const mealNames = [];
    let verifiedBase = 0;

    for (const [name, info] of Object.entries(cart)) {
        if (info.q <= 0) continue;
        const cloudItem = itemMap[name];
        if (!cloudItem || cloudItem.isUnavailable) {
            throw new Error(`「${name}」目前已暫停供應或下架，請返回調整餐點。`);
        }
        verifiedBase += cloudItem.price * info.q;
        mealNames.push(`${name} x${info.q}`);
    }

    if (mealNames.length === 0) {
        throw new Error("購物車為空，請先選擇餐點。");
    }

    const optionPriceCache = {};
    let verifiedExtra = 0;
    const cust = {};

    document.querySelectorAll('#dynamicOptions input[type="checkbox"]:checked, #dynamicOptions input[type="radio"]:checked').forEach((cb) => {
        if (cb.value.includes("預設")) return;
        const mealName = cb.getAttribute("data-meal");
        if (!optionPriceCache[mealName]) {
            optionPriceCache[mealName] = buildTrustedOptionPriceMap(restData, mealName);
        }
        const trustedOptPrice = optionPriceCache[mealName][cb.value] !== undefined
            ? optionPriceCache[mealName][cb.value]
            : ceilPrice(cb.getAttribute("data-price") || 0);
        verifiedExtra += trustedOptPrice;

        const key = `${mealName}(第${parseInt(cb.getAttribute("data-idx"), 10) + 1}份)`;
        if (!cust[key]) cust[key] = [];
        cust[key].push(cb.value);
    });

    const notes = [];
    Object.entries(cust).forEach(([k, arr]) => notes.push(`${k}: ${arr.join(", ")}`));
    const globalNote = sanitizeInput(document.getElementById("orderNote").value, 120);
    if (globalNote) notes.push(`全單備註: ${globalNote}`);

    return {
        meal: mealNames.join(", "),
        note: notes.length ? notes.join(" | ") : "無",
        basePrice: ceilPrice(verifiedBase),
        price: ceilPrice(verifiedBase + verifiedExtra)
    };
}

function renderCashHintHtml(amount, paidAmt = 0) {
    const due = amount - paidAmt;
    if (due > 0 && due % 100 !== 0) {
        return `<div class="cash-hint"><span class="material-symbols-outlined" style="font-size:18px;margin:0;">payments</span><span>貼心提醒：應繳金額為 $${due}，請盡量自備零錢，減少負責人找零困擾。</span></div>`;
    }
    return "";
}

window.goToReview = function () {
    let verified;
    try {
        verified = computeVerifiedOrderFromUI();
    } catch (err) {
        return showToast(err.message, "error", 3500);
    }

    pendingOrder.meal = verified.meal;
    pendingOrder.note = verified.note;
    pendingOrder.basePrice = verified.basePrice;
    pendingOrder.price = verified.price;
    pendingOrder.date = todayStr;
    pendingOrder.restaurant = currentRestaurant;

    document.getElementById("v_id").innerText = formatStudentLabel(pendingOrder.studentId);
    document.getElementById("v_rest").innerText = currentRestaurant;
    document.getElementById("v_meal").innerHTML = escapeHTML(pendingOrder.meal).replace(/, /g, "<br>");
    document.getElementById("v_note").innerText = pendingOrder.note;
    document.getElementById("v_price").innerText = pendingOrder.price;

    if (window.editingOrder) {
        const oldP = ceilPrice(window.editingOrder.price);
        const paid = window.editingOrder.paidAmount !== undefined ? ceilPrice(window.editingOrder.paidAmount) : (window.editingOrder.isPaid ? oldP : 0);
        const diff = pendingOrder.price - paid;
        const diffText = diff > 0 ? `需再補繳 $${diff}` : (diff < 0 ? `應退款 $${Math.abs(diff)}` : "無須補退 ($0)");

        document.getElementById("v_cashHint").innerHTML = renderCashHintHtml(pendingOrder.price, paid);
        document.getElementById("v_modifyInfo").innerHTML = `
            <div style="color:var(--danger); font-size:14px; background:var(--danger-bg); padding:14px; border-radius:12px; border:1px solid var(--danger-border); margin-top:14px;">
                <div style="font-weight:700; margin-bottom:4px;">訂單修改結算：</div>
                <div>原總額：$${oldP}｜已繳：$${paid}</div>
                <div style="font-weight:800; font-size:16px; margin-top:6px;">本次修改後：${diffText}</div>
            </div>
        `;
        document.getElementById("v_modifyInfo").style.display = "block";
    } else {
        document.getElementById("v_cashHint").innerHTML = renderCashHintHtml(pendingOrder.price, 0);
        document.getElementById("v_modifyInfo").style.display = "none";
    }

    currentOrderStep = "reviewArea";
    setView("reviewArea");
};

window.backToCustomize = function () {
    currentOrderStep = "customizeArea";
    setView("customizeArea");
};

window.confirmSubmit = async function () {
    const btn = document.getElementById("submitBtn");
    await withLoadingLock(btn, async () => {
        // 送出前再次驗證價格與品項開放狀態
        const verified = computeVerifiedOrderFromUI();
        pendingOrder.meal = verified.meal;
        pendingOrder.note = verified.note;
        pendingOrder.basePrice = verified.basePrice;
        pendingOrder.price = verified.price;
        pendingOrder.studentId = window.currentUserId;
        pendingOrder.date = todayStr;
        pendingOrder.restaurant = currentRestaurant;
        pendingOrder.timestamp = Date.now();
        pendingOrder.timeString = formatTimeNow();
        pendingOrder.isCancelled = false;

        const isEdit = Boolean(window.editingOrder);
        if (isEdit) {
            const oldP = ceilPrice(window.editingOrder.price);
            const paid = window.editingOrder.paidAmount !== undefined ? ceilPrice(window.editingOrder.paidAmount) : (window.editingOrder.isPaid ? oldP : 0);
            pendingOrder.paidAmount = paid;
            pendingOrder.isPaid = paid >= pendingOrder.price;
            pendingOrder.notifiedPaid = false;
            pendingOrder.isModified = true;
            pendingOrder.previousMeal = window.editingOrder.meal;
            pendingOrder.previousPrice = oldP;
        } else {
            pendingOrder.paidAmount = 0;
            pendingOrder.isPaid = false;
            pendingOrder.notifiedPaid = false;
            pendingOrder.isModified = false;
        }

        const docId = `${todayStr}_${pendingOrder.studentId}`;
        await setDoc(doc(db, "orders", docId), pendingOrder);
        saveLastOrderPreference(currentRestaurant, cart, pendingOrder.note);

        await logStudentAction(
            isEdit ? "修改訂單" : "送出訂單",
            `訂購了 [${pendingOrder.restaurant}] ${pendingOrder.meal}，總額 $${pendingOrder.price}`
        );

        window.editingOrder = null;
        showToast(isEdit ? "訂單修改完成！" : "訂單送出成功！", "success");
        openLiveReceipt(pendingOrder.studentId);
    }, "送出訂單中...");
};

// ==========================================================================
// 5. 當日訂單狀態（即時監聽同步）、修改、繳費通知與取消
// ==========================================================================

window.checkStatusQuick = async function () {
    window.editingOrder = null;
    const docId = `${todayStr}_${window.currentUserId}`;
    const docSnap = await getDoc(doc(db, "orders", docId));
    if (docSnap.exists() && !docSnap.data().isCancelled && !docSnap.data().isAdjustment) {
        openLiveReceipt(window.currentUserId);
    } else {
        showToast("今日尚無有效訂餐紀錄", "info");
    }
};

function openLiveReceipt(studentId) {
    cleanupReceiptListeners();
    window.currentViewingId = studentId;
    const docId = `${todayStr}_${studentId}`;
    let latestOrder = null;
    let latestAdjSum = 0;

    const renderLive = () => {
        if (!latestOrder) return;
        if (latestOrder.isCancelled) {
            cleanupReceiptListeners();
            showToast("您的今日訂單已作廢或取消", "warning", 3200);
            gotoHome();
            return;
        }
        const basePaid = latestOrder.paidAmount !== undefined
            ? ceilPrice(latestOrder.paidAmount)
            : (latestOrder.isPaid ? ceilPrice(latestOrder.price) : 0);
        renderReceiptUI(
            latestOrder.studentId,
            latestOrder.restaurant || currentRestaurant || "今日餐廳",
            latestOrder.meal,
            latestOrder.note,
            ceilPrice(latestOrder.price),
            latestOrder.isPaid,
            latestOrder.notifiedPaid,
            latestOrder.timeString,
            basePaid + latestAdjSum
        );
    };

    currentOrderStep = "receiptArea";
    setView("receiptArea");

    receiptOrderUnsub = onSnapshot(doc(db, "orders", docId), (snap) => {
        if (!snap.exists()) {
            cleanupReceiptListeners();
            gotoHome();
            return;
        }
        latestOrder = snap.data();
        renderLive();
    });

    receiptAdjUnsub = onSnapshot(query(collection(db, "orders"), where("targetOrderId", "==", docId)), (snap) => {
        let sum = 0;
        snap.forEach((d) => {
            const a = d.data();
            if (a.isAdjustment) sum += a.adjType === "補收" ? ceilPrice(a.price) : -ceilPrice(a.price);
        });
        latestAdjSum = sum;
        renderLive();
    });
}

function renderReceiptUI(id, rest, m, n, p, ip, np, ts, pa) {
    document.getElementById("r_id").innerText = formatStudentLabel(id);
    document.getElementById("r_rest").innerText = rest || "未知餐廳";
    document.getElementById("r_meal").innerHTML = escapeHTML(m || "").replace(/, /g, "<br>");
    document.getElementById("r_note_row").innerText = n && n !== "無" ? `備註：${n}` : "";
    document.getElementById("r_price").innerText = p;
    document.getElementById("r_time").innerText = ts || "";

    const a = pa !== undefined ? pa : (ip ? p : 0);
    const ui = document.getElementById("paymentStatusUI");
    const b = document.getElementById("notifyBtn");

    document.getElementById("r_cashHint").innerHTML = renderCashHintHtml(p, a);

    if (a > p) {
        ui.innerHTML = `<h3 style="color:var(--danger); margin:0; display:flex; align-items:center;"><span class="material-symbols-outlined">payments</span> 已付 $${a}（溢繳待退 $${a - p}）</h3>`;
        b.style.display = "none";
    } else if (a === p) {
        ui.innerHTML = '<h3 style="color:var(--success); margin:0; display:flex; align-items:center;"><span class="material-symbols-outlined">check_circle</span> 已結清</h3>';
        b.style.display = "none";
    } else if (a > 0) {
        ui.innerHTML = `<h3 style="color:var(--warning); margin:0; display:flex; align-items:center;"><span class="material-symbols-outlined">warning</span> 已付 $${a}（尚欠 $${p - a}）</h3>`;
        b.style.display = "flex";
    } else if (np) {
        ui.innerHTML = '<h3 style="color:var(--ink); margin:0; display:flex; align-items:center;"><span class="material-symbols-outlined">hourglass_empty</span> 已通知對帳中</h3>';
        b.style.display = "none";
    } else {
        ui.innerHTML = '<h3 style="color:var(--danger); margin:0; display:flex; align-items:center;"><span class="material-symbols-outlined">cancel</span> 尚未繳費</h3>';
        b.style.display = "flex";
    }
}

window.notifyAdminPaid = async function () {
    const btn = document.getElementById("notifyBtn");
    await withLoadingLock(btn, async () => {
        await updateDoc(doc(db, "orders", `${todayStr}_${window.currentViewingId}`), { notifiedPaid: true });
        await logStudentAction("通知繳費", "點擊了我已繳費按鈕");
        showToast("已通知負責人！待核對現金無誤後會自動更新狀態", "success", 3200);
    }, "發送通知中...");
};

window.cancelOrder = async function () {
    if (window.isSystemLocked) {
        return showToast("點餐時間已截止或系統已鎖定，如需異動請聯絡負責人", "warning", 3200);
    }
    if (!confirm("確定要取消今日訂單嗎？")) return;
    try {
        await updateDoc(doc(db, "orders", `${todayStr}_${window.currentViewingId}`), { isCancelled: true });
        await logStudentAction("取消訂單", "取消了今日訂單");
        showToast("已取消今日訂單", "success");
        gotoHome();
    } catch (e) {
        showToast("取消失敗，請檢查網路", "error");
    }
};

window.modifyOrder = async function () {
    if (window.isSystemLocked) {
        return showToast("系統目前為鎖定狀態，無法修改常規訂單！", "warning");
    }
    const id = window.currentUserId;
    const docSnap = await getDoc(doc(db, "orders", `${todayStr}_${id}`));

    if (docSnap.exists() && !docSnap.data().isCancelled && !docSnap.data().isAdjustment) {
        const keepOrig = confirm(
            "【修改/加點說明】\n系統會自動保留您已繳納的費用，並於結帳時精算多退少補。\n\n要保留您「原本點的餐點與客製化選項」繼續修改嗎？\n\n🟢 按「確定」保留原餐點繼續加點\n🔴 按「取消」清空購物車全部重選"
        );
        window.editingOrder = docSnap.data();
        pendingOrder.studentId = window.currentUserId;

        if (keepOrig) {
            cart = {};
            const itemMap = getMenuItemMap(window.editingOrder.restaurant || currentRestaurant);
            const skipped = [];
            (window.editingOrder.meal || "").split(", ").forEach((s) => {
                const match = s.match(/^(.*)\s+x(\d+)$/);
                if (match) {
                    const name = match[1].trim();
                    const q = parseInt(match[2], 10);
                    const info = itemMap[name];
                    if (info && !info.isUnavailable) cart[name] = { p: info.price, q };
                    else skipped.push(name);
                }
            });
            window.preservedNote = window.editingOrder.note || "";
            if (skipped.length > 0) {
                showToast(`已自動略過目前暫不開放的品項：${skipped.join("、")}`, "warning", 3200);
            }
        } else {
            cart = {};
            window.preservedNote = null;
        }

        currentOrderStep = "menuArea";
        await buildMenuForm(currentRestaurant);
        setView("menuArea");
    } else {
        showToast("找不到您的有效訂單，無法修改", "error");
    }
};

// ==========================================================================
// 6. 個人歷史紀錄與大數據分析、菜單總覽、排行榜、評分與許願池
// ==========================================================================

window.renderMenuOverview = function (restName) {
    const data = window.cloudRestaurantDB[restName] || { menu: [] };
    let html = "";
    (data.menu || []).forEach((g) => {
        html += `<h4 style="margin:14px 0 8px 0; border-bottom:1.5px solid var(--ink); padding-bottom:4px; font-size:15.5px;">${escapeHTML(g.category)}</h4>`;
        (g.items || []).forEach((i) => {
            if (i.isUnavailable) {
                html += `<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px dashed var(--border); opacity:0.55;"><span style="text-decoration:line-through;">${escapeHTML(i.name)}</span><span style="font-size:12px; font-weight:700;">現在不開放此品項</span></div>`;
            } else {
                html += `<div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px dashed var(--border);"><span>${escapeHTML(i.name)}</span><span class="num" style="font-weight:700;">$${ceilPrice(i.price)}</span></div>`;
            }
        });
    });
    document.getElementById("mo_menuContainer").innerHTML = html || '<span style="color:var(--ink-muted);">暫無菜單資料</span>';
};

window.showHistoryRank = async function () {
    setView("historyModal");
    switchRank("items");
    document.getElementById("rankItemsContent").innerHTML = "即時運算中...";
    document.getElementById("rankRestsContent").innerHTML = "即時運算中...";
    try {
        const snap = await getDocs(collection(db, "orders"));
        const itemCounts = {};
        const restCounts = {};
        snap.forEach((d) => {
            const o = d.data();
            if (!o.isCancelled && !o.isAdjustment) {
                if (o.restaurant) restCounts[o.restaurant] = (restCounts[o.restaurant] || 0) + 1;
                (o.meal || "").split(", ").forEach((m) => {
                    let name = m;
                    let qty = 1;
                    const match = m.match(/^(.*)\s+x(\d+)$/);
                    if (match) { name = match[1]; qty = parseInt(match[2], 10); }
                    if (name.trim()) itemCounts[name.trim()] = (itemCounts[name.trim()] || 0) + qty;
                });
            }
        });
        const items = Object.entries(itemCounts).sort((a, b) => b[1] - a[1]);
        let ih = "";
        items.slice(0, 10).forEach(([n, c], i) => {
            ih += `<div style="display:flex; justify-content:space-between; padding:10px 0; border-bottom:1px solid var(--border);"><div><span class="num" style="font-weight:800; width:34px; display:inline-block;">#${i + 1}</span> ${escapeHTML(n)}</div><div class="num" style="font-weight:700;">${c} 次</div></div>`;
        });
        const rests = Object.entries(restCounts).sort((a, b) => b[1] - a[1]);
        let rh = "";
        rests.forEach(([n, c], i) => {
            rh += `<div style="display:flex; justify-content:space-between; padding:10px 0; border-bottom:1px solid var(--border);"><div><span class="num" style="font-weight:800; width:34px; display:inline-block;">#${i + 1}</span> ${escapeHTML(n)}</div><div class="num" style="font-weight:700;">${c} 次</div></div>`;
        });
        document.getElementById("rankItemsContent").innerHTML = ih || "無資料";
        document.getElementById("rankRestsContent").innerHTML = rh || "無資料";
    } catch (e) {
        document.getElementById("rankItemsContent").innerHTML = "讀取失敗";
    }
};

window.switchRank = function (type) {
    document.getElementById("rankItemsContent").style.display = type === "items" ? "block" : "none";
    document.getElementById("rankRestsContent").style.display = type === "rests" ? "block" : "none";
    document.getElementById("btnRankItems").className = type === "items" ? "btn btn-primary" : "btn btn-outline";
    document.getElementById("btnRankRests").className = type === "rests" ? "btn btn-primary" : "btn btn-outline";
};

window.showMyHistory = async function () {
    const id = window.currentUserId;
    setView("personalHistoryArea");
    document.getElementById("ph_studentId").innerText = formatStudentLabel(id);
    document.getElementById("ph_tableBody").innerHTML = '<tr><td colspan="3">讀取中...</td></tr>';
    document.getElementById("analyticsDashboard").style.display = "none";

    try {
        const snap = await getDocs(query(collection(db, "orders"), where("studentId", "==", id)));
        const arr = [];
        snap.forEach((d) => arr.push(d.data()));
        arr.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.timestamp || 0) - (a.timestamp || 0));

        if (arr.length === 0) {
            document.getElementById("ph_tableBody").innerHTML = '<tr><td colspan="3" style="color:var(--ink-muted);">尚無任何紀錄</td></tr>';
            return;
        }

        let totalSpentThisMonth = 0;
        let totalValidOrders = 0;
        const restCounts = {};
        const currentMonth = todayStr.substring(0, 7);
        let totalDebt = 0;
        let totalPaid = 0;
        let h = "";

        arr.forEach((o) => {
            const originalPrice = ceilPrice(o.price);
            const safePrice = o.isCancelled ? 0 : originalPrice;
            const paidAmt = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? originalPrice : 0);

            let s = "";
            let displayMeal = escapeHTML(o.meal || "").replace(/, /g, "<br>");

            if (o.isAdjustment) {
                if (o.adjType === "退款") totalPaid -= originalPrice;
                else totalPaid += originalPrice;
                s = `<span class="status-pill info">${o.adjType === "退款" ? "已退還現金" : "已收到補款"}</span>`;
                displayMeal = `<span style="color:var(--accent); font-weight:700;">${escapeHTML(o.meal)}</span>`;
            } else {
                if (o.isCancelled) {
                    s = paidAmt > 0 ? `<span class="status-pill overpaid">應退費 $${paidAmt}</span>` : '<span style="color:var(--ink-muted);">已作廢</span>';
                } else if (paidAmt > safePrice) {
                    s = `<span class="status-pill overpaid">已付$${paidAmt} (溢繳$${paidAmt - safePrice})</span>`;
                } else if (paidAmt === safePrice) {
                    s = '<span class="status-pill paid">已結清</span>';
                } else if (paidAmt > 0) {
                    s = `<span class="status-pill partial">已付$${paidAmt} (欠$${safePrice - paidAmt})</span>`;
                } else {
                    s = '<span class="status-pill unpaid">未繳費</span>';
                }
                totalDebt += safePrice;
                totalPaid += paidAmt;
            }

            const restBadge = o.isAdjustment ? "" : `<span style="font-size:12px; color:var(--danger); font-weight:600;">[${escapeHTML(o.restaurant || "未知")}]</span><br>`;
            h += `<tr>
                <td style="font-size:13px;">${escapeHTML(o.date)}</td>
                <td style="text-align:left;">${restBadge}${displayMeal}</td>
                <td style="font-size:12.5px; line-height:1.6;">金額: $${originalPrice}<br>已付: $${paidAmt}<br>${s}</td>
            </tr>`;

            if (!o.isCancelled && !o.isAdjustment) {
                totalValidOrders++;
                if ((o.date || "").startsWith(currentMonth)) totalSpentThisMonth += originalPrice;
                const rName = o.restaurant || "未知";
                restCounts[rName] = (restCounts[rName] || 0) + 1;
            }
        });

        document.getElementById("ph_tableBody").innerHTML = h;

        const balance = totalDebt - totalPaid;
        document.getElementById("personalBalance").innerHTML = balance > 0
            ? `<span style="color:var(--danger);">需補繳 $${balance}</span>`
            : (balance < 0 ? `<span style="color:var(--success);">應退款 $${Math.abs(balance)}</span>` : '<span style="color:var(--ink);">已結清 $0</span>');

        const validOrdersDesc = arr.filter((o) => !o.isCancelled && !o.isAdjustment);
        const last5 = validOrdersDesc.slice(0, 5).reverse();
        const recentLabels = last5.map((o) => (o.date || "").substring(5));
        const recentSpendings = last5.map((o) => ceilPrice(o.price));

        document.getElementById("analyticsDashboard").style.display = "block";
        if (totalValidOrders > 0) {
            document.getElementById("monthlyTotalSpent").innerText = `$${totalSpentThisMonth}`;
            const avgCost = Math.round(validOrdersDesc.reduce((sum, o) => sum + ceilPrice(o.price), 0) / totalValidOrders);
            document.getElementById("avgMealCost").innerText = `$${avgCost}`;
            const favRest = Object.keys(restCounts).reduce((a, b) => (restCounts[a] > restCounts[b] ? a : b));
            document.getElementById("favoriteRest").innerText = favRest;

            if (myPieChart) myPieChart.destroy();
            if (myLineChart) myLineChart.destroy();

            myPieChart = new Chart(document.getElementById("restaurantPieChart").getContext("2d"), {
                type: "doughnut",
                data: {
                    labels: Object.keys(restCounts),
                    datasets: [{ data: Object.values(restCounts), backgroundColor: ["#111113", "#48484a", "#787880", "#aeaeb2", "#d1d1d6"], borderWidth: 2, borderColor: "#f5f5f7" }]
                },
                options: { maintainAspectRatio: false, plugins: { legend: { position: "right", labels: { boxWidth: 12 } } }, cutout: "62%" }
            });

            myLineChart = new Chart(document.getElementById("spendingLineChart").getContext("2d"), {
                type: "line",
                data: {
                    labels: recentLabels,
                    datasets: [{ label: "花費金額 ($)", data: recentSpendings, borderColor: "#111113", backgroundColor: "rgba(17,17,19,0.08)", borderWidth: 2.2, tension: 0.3, fill: true }]
                },
                options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true }, x: { grid: { display: false } } } }
            });
        }
    } catch (e) {
        document.getElementById("ph_tableBody").innerHTML = '<tr><td colspan="3" style="color:var(--danger);">讀取失敗</td></tr>';
    }
};

window.submitWish = async function () {
    const btn = document.getElementById("btnSubmitWish");
    const dt = document.getElementById("wishDate").value;
    const r = document.getElementById("wishRestaurant").value;
    if (!dt || !r) return showToast("請完整選擇日期與餐廳", "warning");
    await withLoadingLock(btn, () => sendFeedback(`【許願池】希望在 ${dt} 吃「${r}」！`));
};

window.submitFeedback = async function () {
    const btn = document.getElementById("btnSubmitFb");
    const t = sanitizeInput(document.getElementById("fbContent").value, 1000);
    if (!t) return showToast("請輸入意見內容", "warning");
    await withLoadingLock(btn, async () => {
        await sendFeedback(t);
        document.getElementById("fbContent").value = "";
    });
};

async function sendFeedback(content) {
    const now = new Date();
    await setDoc(doc(db, "feedbacks", String(now.getTime())), {
        studentId: window.currentUserId,
        content: sanitizeInput(content, 1000),
        timestamp: now.getTime(),
        timeString: formatTimeNow()
    });
    await logStudentAction("送出意見/許願", `內容: ${content}`);
    showToast("傳送成功！感謝你的回饋", "success");
    gotoHome();
}

window.fetchOrdersForReview = async function () {
    const id = window.currentUserId;
    try {
        const [oSnap, rSnap] = await Promise.all([
            getDocs(query(collection(db, "orders"), where("studentId", "==", id))),
            getDocs(query(collection(db, "reviews"), where("studentId", "==", id)))
        ]);

        const d7 = new Date();
        d7.setDate(d7.getDate() - 7);
        const lim = `${d7.getFullYear()}-${String(d7.getMonth() + 1).padStart(2, "0")}-${String(d7.getDate()).padStart(2, "0")}`;

        const all = [];
        oSnap.forEach((d) => {
            const o = d.data();
            if (!o.isCancelled && !o.isAdjustment && (o.date || "") >= lim) all.push(o);
        });
        all.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

        const rm = {};
        rSnap.forEach((d) => { rm[d.data().orderTimestamp] = d.data().timeString; });

        rvOrders = [];
        let log = "";
        all.forEach((o) => {
            if (rm[o.timestamp]) {
                log += `<div style="font-size:13px; color:var(--ink-soft); margin:4px 0;">✓ ${escapeHTML(o.date)} (${escapeHTML(o.meal)})<br><span style="color:var(--ink-muted);">評分時間：${escapeHTML(rm[o.timestamp])}</span></div>`;
            } else {
                rvOrders.push(o);
            }
        });

        document.getElementById("reviewedOrdersLog").innerHTML = log
            ? `<div style="margin-top:14px; padding:12px; background:var(--surface-subtle); border-radius:10px; border:1px solid var(--border);">📌 已評分紀錄：${log}</div>`
            : "";

        if (rvOrders.length === 0) {
            showToast("最近 7 天的有效訂單已全數評分完畢！", "info");
            document.getElementById("reviewFormBlock").style.display = "none";
            return;
        }

        let sel = "";
        rvOrders.forEach((o, i) => {
            sel += `<option value="${i}">${escapeHTML(o.date)} - [${escapeHTML(o.restaurant || "未知")}] ${escapeHTML(o.meal)}</option>`;
        });
        document.getElementById("rvOrderSelect").innerHTML = sel;
        document.querySelectorAll(".star-rating input").forEach((el) => { el.checked = false; });
        document.getElementById("rvComment").value = "";
        document.getElementById("reviewFormBlock").style.display = "block";
    } catch (e) {
        showToast("查詢訂單失敗", "error");
    }
};

window.submitMealReview = async function () {
    const o = rvOrders[document.getElementById("rvOrderSelect").value];
    if (!o) return;
    const btn = document.getElementById("btnSubmitReview");

    const s1 = document.querySelector('input[name="rate1"]:checked')?.value || null;
    const s2 = document.querySelector('input[name="rate2"]:checked')?.value || null;
    const s3 = document.querySelector('input[name="rate3"]:checked')?.value || null;
    const s4 = document.querySelector('input[name="rate4"]:checked')?.value || null;
    const c = sanitizeInput(document.getElementById("rvComment").value, 500);

    if (!s1 && !s2 && !s3 && !s4 && !c) {
        return showToast("請至少點選一項星等或輸入建議！", "warning");
    }

    await withLoadingLock(btn, async () => {
        const now = new Date();
        await setDoc(doc(db, "reviews", `${o.date}_${o.studentId}_${o.timestamp}`), {
            studentId: o.studentId,
            orderDate: o.date,
            orderTimestamp: o.timestamp,
            meal: o.meal,
            restaurant: o.restaurant || "未知",
            score1: s1 ? parseInt(s1, 10) : null,
            score2: s2 ? parseInt(s2, 10) : null,
            score3: s3 ? parseInt(s3, 10) : null,
            score4: s4 ? parseInt(s4, 10) : null,
            comment: c,
            timestamp: now.getTime(),
            timeString: formatTimeNow()
        });
        await logStudentAction("填寫評分", `為 ${o.date} 的訂單填寫了五星評分`);
        showToast("評分已傳送！感謝回饋", "success");
        document.getElementById("reviewFormBlock").style.display = "none";
        document.getElementById("reviewedOrdersLog").innerHTML = "";
        gotoHome();
    }, "傳送評分中...");
};

window.goToReviewFromReceipt = async function () {
    setView("reviewPageArea");
    await window.fetchOrdersForReview();
};

// ==========================================================================
// 7. 緊急廣播與備案即時名單監聽
// ==========================================================================

function listenToAnnouncement() {
    onSnapshot(doc(db, "system", "announcement"), (docSnap) => {
        const banner = document.getElementById("announcementBanner");
        if (planBOrdersUnsub) { planBOrdersUnsub(); planBOrdersUnsub = null; }

        if (docSnap.exists() && docSnap.data().date === todayStr) {
            const data = docSnap.data();
            banner.style.display = "block";
            document.getElementById("announcementMsg").innerText = data.message || "";

            if (data.isPlanB) {
                window.isSystemLocked = true;
                setView("planBDashboard");
                const displayStr = (data.planBRestaurant ? `[${data.planBRestaurant}] ` : "") + (data.planBMeal || "");
                document.getElementById("pbMealDisplay").innerText = displayStr;
                document.getElementById("pbPriceDisplay").innerText = ceilPrice(data.planBPrice);

                planBOrdersUnsub = onSnapshot(query(collection(db, "orders"), where("date", "==", todayStr)), (snap) => {
                    const arr = [];
                    snap.forEach((d) => {
                        if (!d.data().isCancelled && !d.data().isAdjustment) arr.push(d.data());
                    });
                    arr.sort((a, b) => a.studentId - b.studentId);
                    let html = "";
                    arr.forEach((o) => {
                        const p = ceilPrice(o.price);
                        const pa = o.paidAmount !== undefined ? ceilPrice(o.paidAmount) : (o.isPaid ? p : 0);
                        const statusHtml = pa > p
                            ? `<span class="status-pill overpaid">應退 $${pa - p}</span>`
                            : (pa === p ? '<span class="status-pill paid">已結清</span>' : `<span class="status-pill partial">差 $${p - pa}</span>`);
                        const diffMatch = (o.note || "").match(/🚨([^|]+)/);
                        const diffText = diffMatch ? `<div style="font-size:12.5px; color:var(--ink-soft); margin-top:4px;">${escapeHTML(diffMatch[1].trim())}</div>` : "";
                        html += `<tr><td><strong>${escapeHTML(formatStudentLabel(o.studentId))}</strong></td><td>${statusHtml}${diffText}</td></tr>`;
                    });
                    document.getElementById("pbTableBody").innerHTML = html || '<tr><td colspan="2" style="color:var(--ink-muted);">目前無人訂餐</td></tr>';
                });
            }
        } else {
            banner.style.display = "none";
            if (window.currentViewId === "planBDashboard" && localStorage.getItem("loggedInUser_217") && localStorage.getItem("tosAgreed_217")) {
                initSystem();
            }
        }
    });
}

window.pbOptIn = async function () {
    const id = window.currentUserId;
    const ref = doc(db, "orders", `${todayStr}_${id}`);
    const s = await getDoc(ref);
    if (s.exists() && !s.data().isCancelled && !s.data().isAdjustment) {
        return showToast("你已經在備案名單中囉！", "info");
    }
    const pbPrice = ceilPrice(document.getElementById("pbPriceDisplay").innerText);
    const pbMeal = document.getElementById("pbMealDisplay").innerText;
    await setDoc(ref, {
        studentId: parseInt(id, 10),
        date: todayStr,
        meal: pbMeal,
        note: "🚨 備案後額外加入",
        price: pbPrice,
        isPaid: false,
        paidAmount: 0,
        notifiedPaid: false,
        isCancelled: false,
        restaurant: "備案餐廳",
        timestamp: Date.now(),
        timeString: formatTimeNow()
    });
    await logStudentAction("備案操作", "額外加入備案訂單");
    showToast("已加入備案訂單！", "success");
};

window.pbOptOut = async function () {
    const id = window.currentUserId;
    const ref = doc(db, "orders", `${todayStr}_${id}`);
    const s = await getDoc(ref);
    if (!s.exists() || s.data().isCancelled) return showToast("目前沒有有效備案訂單", "warning");
    if (!confirm("確定要取消你的備案訂單嗎？")) return;
    await updateDoc(ref, { isCancelled: true });
    await logStudentAction("備案操作", "取消了原本被轉換的備案訂單");
    showToast("已取消備案訂單", "success");
};

window.pbNotifyPaid = async function () {
    const id = window.currentUserId;
    const ref = doc(db, "orders", `${todayStr}_${id}`);
    const s = await getDoc(ref);
    if (!s.exists() || s.data().isCancelled) return showToast("查無有效備案訂單", "warning");
    await updateDoc(ref, { notifiedPaid: true });
    await logStudentAction("備案操作", "點擊了已補差額/繳費按鈕");
    showToast("已通知負責人核對款項！", "success");
};
