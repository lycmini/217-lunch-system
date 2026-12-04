(function (global) {
  "use strict";

  const APP_VERSION = "3.1.0";

  const STYLE_THEMES = [
    { id: "minimal", name: "極簡精品風", desc: "高對比墨黑與乾淨留白（預設）" },
    { id: "warm", name: "暖陽手作風", desc: "奶油米白與溫潤焦糖陶土色" },
    { id: "mint", name: "青檸清爽風", desc: "淺薄荷綠底與沉穩深綠文字" },
    { id: "midnight", name: "深夜靜謐風", desc: "深灰藍低反光護眼暗色調" }
  ];

  const BG_PRESETS = [
    { id: "default", name: "純淨底色" },
    { id: "paper", name: "細緻顆粒紙" },
    { id: "grid", name: "極簡方格線" },
    { id: "soft-warm", name: "柔暖漸層" }
  ];

  // 16 色高辨識度不重複色票（圓餅圖專用）
  const CHART_PALETTE = [
    "#1d4ed8", "#d97706", "#0f766e", "#be123c",
    "#6d28d9", "#0369a1", "#ca8a04", "#15803d",
    "#c2410c", "#4338ca", "#0e7490", "#a21caf",
    "#4d7c0f", "#b45309", "#334155", "#db2777"
  ];

  const CHANGELOG = [
    {
      version: "v3.1.0",
      date: "2026-12",
      highlights: [
        "四款介面風格主題（預設極簡精品風＋暖陽手作／青檸清爽／深夜靜謐）與三端響應式排版（手機／平板／電腦常駐側欄與雙欄購物車）",
        "後台分頁模組化重整、每週課表循環排程、單日未訂餐通知開關、帳務篩選與四欄差額拆解、一鍵複製催繳名單",
        "點餐總表新增「一目了然緊湊總覽」切換與底部醒目「共 XX 份」總計列",
        "前台新增今日菜單與菜單總覽即時搜尋、個人歷史紀錄餐廳/關鍵字/狀態篩選與星等連動、推薦菜單提案與審核進度追蹤",
        "圖表升級為 16 色高辨識圓餅圖（下方可切換圖例）與四區間（一週／一個月／半年／一年）花費折線圖",
        "歷代排行榜修復餐廳誤算並統一改為精準「定了幾天」統計；重塑新版前後台 PWA 桌面圖示與對齊 admin.html"
      ]
    },
    {
      version: "v3.0.0",
      date: "2026-10",
      highlights: [
        "導入 PWA 桌面安裝、危機備案鎖定與差額退補、餐點評分與許願池、個人歷史大數據基礎架構"
      ]
    },
    {
      version: "v2.0.0",
      date: "2026-08",
      highlights: [
        "建立 217 班級午餐前後台分離架構、動態菜單與客製化選項、班費餘額帳務與排程機制"
      ]
    }
  ];

  const STORAGE_KEYS = {
    styleTheme: "lunch217_v31_style_theme",
    bgPreset: "lunch217_v31_bg_preset",
    notifyPref: "lunch217_v31_notify_pref",
    notifyLog: "lunch217_v31_notify_log"
  };

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeInt(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n) : fallback;
  }

  function formatDateStr(dateObj = new Date()) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(dateStr, delta) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + safeInt(delta));
    return formatDateStr(d);
  }

  function formatWeekdayZh(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return "";
    return ["週日", "週一", "週二", "週三", "週四", "週五", "週六"][d.getDay()] || "";
  }

  function isWeekdayDate(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return false;
    const day = d.getDay();
    return day >= 1 && day <= 5;
  }

  function getNowHHMM(dateObj = new Date()) {
    const h = String(dateObj.getHours()).padStart(2, "0");
    const m = String(dateObj.getMinutes()).padStart(2, "0");
    return `${h}:${m}`;
  }

  function hhmmToMinutes(hhmm) {
    if (typeof hhmm !== "string" || !/^\d{2}:\d{2}$/.test(hhmm)) return -1;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  function showToast(message, duration = 2300) {
    let host = document.getElementById("toastHost217");
    if (!host) {
      host = document.createElement("div");
      host.id = "toastHost217";
      host.className = "toast-host";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = "toast-item";
    el.textContent = String(message || "");
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      el.style.transition = "all 0.18s ease";
      setTimeout(() => el.remove(), 200);
    }, Math.max(1000, duration));
  }

  async function copyTextToClipboard(text) {
    const str = String(text || "");
    if (!str) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(str);
        return true;
      }
    } catch (_) {}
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
    } catch (_) {
      return false;
    }
  }

  /* ===== 視覺風格與背景 ===== */
  function getStyleTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.styleTheme) || "minimal";
    return STYLE_THEMES.some((t) => t.id === saved) ? saved : "minimal";
  }

  function getBgPreset() {
    const saved = localStorage.getItem(STORAGE_KEYS.bgPreset) || "default";
    return BG_PRESETS.some((b) => b.id === saved) ? saved : "default";
  }

  function applyVisualPreferences(styleTheme = null, bgPreset = null) {
    const theme = styleTheme && STYLE_THEMES.some((t) => t.id === styleTheme) ? styleTheme : getStyleTheme();
    const bg = bgPreset && BG_PRESETS.some((b) => b.id === bgPreset) ? bgPreset : getBgPreset();
    localStorage.setItem(STORAGE_KEYS.styleTheme, theme);
    localStorage.setItem(STORAGE_KEYS.bgPreset, bg);
    document.documentElement.setAttribute("data-style-theme", theme);
    document.body.classList.remove("bg-paper", "bg-grid", "bg-soft-warm");
    if (bg === "paper") document.body.classList.add("bg-paper");
    if (bg === "grid") document.body.classList.add("bg-grid");
    if (bg === "soft-warm") document.body.classList.add("bg-soft-warm");
    return { theme, bg };
  }

  /* ===== 未訂餐通知引擎（06:00 ~ 11:00，預設 10:05） ===== */
  function clampNotifyTime(hhmm) {
    const fallback = "10:05";
    if (typeof hhmm !== "string" || !/^\d{2}:\d{2}$/.test(hhmm)) return fallback;
    const [hStr, mStr] = hhmm.split(":");
    let h = Number(hStr);
    let m = Number(mStr);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
    m = Math.max(0, Math.min(59, Math.round(m)));
    if (h < 6) return "06:00";
    if (h > 11 || (h === 11 && m > 0)) return "11:00";
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function getNotifyPreference() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.notifyPref) || "{}");
      return {
        enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
        time: clampNotifyTime(raw.time || "10:05"),
        weekdaysOnly: raw.weekdaysOnly !== undefined ? Boolean(raw.weekdaysOnly) : true
      };
    } catch (_) {
      return { enabled: true, time: "10:05", weekdaysOnly: true };
    }
  }

  function saveNotifyPreference(partial = {}) {
    const prev = getNotifyPreference();
    const next = {
      enabled: partial.enabled !== undefined ? Boolean(partial.enabled) : prev.enabled,
      time: clampNotifyTime(partial.time !== undefined ? partial.time : prev.time),
      weekdaysOnly: partial.weekdaysOnly !== undefined ? Boolean(partial.weekdaysOnly) : prev.weekdaysOnly
    };
    localStorage.setItem(STORAGE_KEYS.notifyPref, JSON.stringify(next));
    return next;
  }

  function hasNotifiedToday(dateStr) {
    return (localStorage.getItem(STORAGE_KEYS.notifyLog) || "") === dateStr;
  }

  function markNotifiedToday(dateStr) {
    localStorage.setItem(STORAGE_KEYS.notifyLog, String(dateStr || formatDateStr()));
  }

  async function requestNotificationPermission() {
    if (!("Notification" in window)) return { supported: false, permission: "unsupported" };
    if (Notification.permission === "granted") return { supported: true, permission: "granted" };
    const res = await Notification.requestPermission();
    return { supported: true, permission: res };
  }

  async function sendLocalLunchNotification({ title, body, tag = "lunch217-reminder", targetUrl = "./order.html" }) {
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === "function") {
          await reg.showNotification(title, {
            body,
            tag,
            renotify: true,
            icon: "./icon-order.svg",
            badge: "./icon-order.svg",
            data: { url: targetUrl }
          });
          return true;
        }
      }
      const n = new Notification(title, { body, tag, icon: "./icon-order.svg" });
      n.onclick = function () {
        window.focus();
        if (targetUrl) window.location.href = targetUrl;
      };
      return true;
    } catch (_) {
      return false;
    }
  }

  // 四條件完整檢查（後台該日開關＋06:00~11:00且到點＋尚未訂餐＋今日未提醒）
  async function evaluateAndFireLunchReminder({
    dateStr = formatDateStr(),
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
    const maxMin = Math.min(hhmmToMinutes("11:00"), hhmmToMinutes(cutoffTime) > 0 ? hhmmToMinutes(cutoffTime) : 660);
    if (nowMin < 360 || nowMin > maxMin || nowMin < targetMin) {
      return { fired: false, reason: "outside_window" };
    }

    const sent = await sendLocalLunchNotification({
      title: "🍱 217 午餐提醒（還沒訂餐喔！）",
      body: `今日餐廳：【${restaurantName}】｜記得在 ${cutoffTime} 前完成點餐，點擊立即進入菜單！`,
      tag: `lunch217-${dateStr}`,
      targetUrl: "./order.html"
    });
    if (sent) markNotifiedToday(dateStr);
    return { fired: sent, reason: sent ? "sent" : "permission_denied" };
  }

  /* ===== 歷代排行榜：「定了幾天」精準運算（排除餐廳名誤混進餐點） ===== */
  function computeDaysOrderedRankings(orders = [], knownRestaurantNames = []) {
    const restNameSet = new Set(
      (knownRestaurantNames || []).map((n) => String(n || "").trim()).filter(Boolean)
    );
    const restDaysMap = new Map();
    const dishDaysMap = new Map();
    const dishQtyMap = new Map();

    (orders || []).forEach((ord) => {
      if (!ord || ord.status === "cancelled" || ord.status === "void" || ord.isAdjustment) return;
      const dateStr = String(ord.date || "").slice(0, 10);
      const restName = String(ord.restaurant || ord.restaurantName || "").trim();
      if (!dateStr) return;

      if (restName) {
        restNameSet.add(restName);
        if (!restDaysMap.has(restName)) restDaysMap.set(restName, new Set());
        restDaysMap.get(restName).add(dateStr);
      }

      const items = Array.isArray(ord.items) ? ord.items : [];
      items.forEach((it) => {
        const dishName = String(it?.name || it?.itemName || "").trim();
        if (!dishName || restNameSet.has(dishName) || dishName === restName) return;
        const qty = Math.max(1, safeInt(it?.qty ?? it?.quantity, 1));
        if (!dishDaysMap.has(dishName)) dishDaysMap.set(dishName, new Set());
        dishDaysMap.get(dishName).add(dateStr);
        dishQtyMap.set(dishName, (dishQtyMap.get(dishName) || 0) + qty);
      });
    });

    const restaurants = Array.from(restDaysMap.entries())
      .map(([name, daysSet]) => ({ name, days: daysSet.size }))
      .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, "zh-Hant"));

    const dishes = Array.from(dishDaysMap.entries())
      .map(([name, daysSet]) => ({ name, days: daysSet.size, totalQty: dishQtyMap.get(name) || daysSet.size }))
      .sort((a, b) => b.days - a.days || b.totalQty - a.totalQty || a.name.localeCompare(b.name, "zh-Hant"));

    return { restaurants, dishes };
  }

  /* ===== 花費趨勢多區間分桶（1w / 1m / 6m / 1y） ===== */
  function buildSpendingTrendSeries(records = [], rangeKey = "1m", refDate = new Date()) {
    const valid = (records || []).filter((r) => r && r.status !== "cancelled" && r.status !== "void" && !r.isAdjustment);
    const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const points = [];

    if (rangeKey === "1w" || rangeKey === "1m") {
      const days = rangeKey === "1w" ? 7 : 30;
      const dayTotals = new Map();
      valid.forEach((r) => {
        const key = String(r.date || "").slice(0, 10);
        if (!key) return;
        dayTotals.set(key, (dayTotals.get(key) || 0) + safeInt(r.total ?? r.amount, 0));
      });
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const key = formatDateStr(d);
        points.push({
          key,
          label: `${d.getMonth() + 1}/${d.getDate()}`,
          value: dayTotals.get(key) || 0
        });
      }
    } else {
      const months = rangeKey === "6m" ? 6 : 12;
      const monthTotals = new Map();
      valid.forEach((r) => {
        const key = String(r.date || "").slice(0, 7);
        if (!key) return;
        monthTotals.set(key, (monthTotals.get(key) || 0) + safeInt(r.total ?? r.amount, 0));
      });
      for (let i = months - 1; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        points.push({
          key,
          label: `${d.getMonth() + 1}月`,
          value: monthTotals.get(key) || 0
        });
      }
    }

    const totalSpent = points.reduce((s, p) => s + p.value, 0);
    const activeCount = points.filter((p) => p.value > 0).length;
    const avgSpent = activeCount > 0 ? Math.round(totalSpent / activeCount) : 0;
    return { points, totalSpent, avgSpent, activeCount };
  }

  /* ===== 16 色圓餅圖渲染器（含下方可點擊切換圖例） ===== */
  function renderPieChartWithLegend(chartElOrId, legendElOrId, rawItems = [], hiddenSet = new Set(), onToggle = null) {
    const chartEl = typeof chartElOrId === "string" ? document.getElementById(chartElOrId) : chartElOrId;
    const legendEl = typeof legendElOrId === "string" ? document.getElementById(legendElOrId) : legendElOrId;
    if (!chartEl) return;

    const items = (rawItems || [])
      .filter((it) => safeInt(it.value) > 0)
      .map((it, idx) => ({
        label: String(it.label || "未命名"),
        value: safeInt(it.value),
        color: it.color || CHART_PALETTE[idx % CHART_PALETTE.length]
      }));

    const active = items.filter((it) => !hiddenSet.has(it.label));
    const total = active.reduce((s, it) => s + it.value, 0);

    if (!active.length || total <= 0) {
      chartEl.innerHTML = `<div class="empty-state">尚無可顯示的餐廳比例資料</div>`;
    } else {
      const size = 192;
      const cx = 96;
      const cy = 96;
      const r = 76;
      const ir = 42;
      if (active.length === 1) {
        const one = active[0];
        chartEl.innerHTML = `
          <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="display:block;margin:0 auto;">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="${escapeHtml(one.color)}" />
            <circle cx="${cx}" cy="${cy}" r="${ir}" fill="var(--surface)" />
            <text x="${cx}" y="${cy - 3}" text-anchor="middle" fill="var(--ink)" font-size="15" font-weight="700">100%</text>
            <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--muted)" font-size="10.5">${escapeHtml(one.label.slice(0, 8))}</text>
          </svg>`;
      } else {
        let angle = -Math.PI / 2;
        const slices = active.map((it) => {
          const frac = it.value / total;
          const sweep = frac * Math.PI * 2;
          const end = angle + sweep;
          const large = sweep > Math.PI ? 1 : 0;
          const x1 = cx + r * Math.cos(angle);
          const y1 = cy + r * Math.sin(angle);
          const x2 = cx + r * Math.cos(end);
          const y2 = cy + r * Math.sin(end);
          const ix1 = cx + ir * Math.cos(end);
          const iy1 = cy + ir * Math.sin(end);
          const ix2 = cx + ir * Math.cos(angle);
          const iy2 = cy + ir * Math.sin(angle);
          const d = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${ir} ${ir} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z`;
          angle = end;
          const pct = (frac * 100).toFixed(1);
          return `<path d="${d}" fill="${escapeHtml(it.color)}" stroke="var(--surface)" stroke-width="1.5"><title>${escapeHtml(it.label)}：${it.value} 次 (${pct}%)</title></path>`;
        }).join("");
        chartEl.innerHTML = `
          <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="display:block;margin:0 auto;">
            ${slices}
            <text x="${cx}" y="${cy - 3}" text-anchor="middle" fill="var(--ink)" font-size="14" font-weight="700">${total} 餐</text>
            <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--muted)" font-size="10.5">點擊下方圖例篩選</text>
          </svg>`;
      }
    }

    if (legendEl) {
      const grandTotal = items.reduce((s, it) => s + it.value, 0) || 1;
      legendEl.className = "chart-legend-grid";
      legendEl.innerHTML = items.map((it) => {
        const isMuted = hiddenSet.has(it.label);
        const pct = ((it.value / grandTotal) * 100).toFixed(0);
        return `
          <button type="button" class="chart-legend-btn ${isMuted ? "muted" : ""}" data-legend-label="${escapeHtml(it.label)}">
            <span class="chart-swatch" style="background:${escapeHtml(it.color)}"></span>
            <span>${escapeHtml(it.label)}</span>
            <span class="mono muted">${it.value}次 (${pct}%)</span>
          </button>`;
      }).join("");
      legendEl.querySelectorAll("[data-legend-label]").forEach((btn) => {
        btn.onclick = () => {
          const lbl = btn.getAttribute("data-legend-label");
          if (hiddenSet.has(lbl)) hiddenSet.delete(lbl);
          else hiddenSet.add(lbl);
          renderPieChartWithLegend(chartEl, legendEl, rawItems, hiddenSet, onToggle);
          if (typeof onToggle === "function") onToggle(hiddenSet);
        };
      });
    }
  }

  /* ===== 花費趨勢折線圖渲染器 ===== */
  function renderTrendLineSvg(containerOrId, points = [], accentColor = "var(--accent)") {
    const container = typeof containerOrId === "string" ? document.getElementById(containerOrId) : containerOrId;
    if (!container) return;
    if (!Array.isArray(points) || !points.length) {
      container.innerHTML = `<div class="empty-state">此時間區間尚無花費紀錄</div>`;
      return;
    }

    const w = 520;
    const h = 196;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxVal = Math.max(50, ...points.map((p) => safeInt(p.value)));
    const niceMax = Math.ceil(maxVal / 50) * 50;

    const coords = points.map((p, idx) => ({
      x: points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW,
      y: padT + plotH - (safeInt(p.value) / niceMax) * plotH,
      label: p.label,
      value: safeInt(p.value)
    }));

    const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
    const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const yTicks = [0, 0.5, 1].map((ratio) => {
      const val = Math.round(niceMax * ratio);
      const y = padT + plotH - ratio * plotH;
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 3" />
              <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="10.5">${val}</text>`;
    }).join("");

    const step = Math.max(1, Math.ceil(coords.length / 6));
    const xLabels = coords.map((c, i) =>
      i === 0 || i === coords.length - 1 || i % step === 0
        ? `<text x="${c.x.toFixed(1)}" y="${h - 10}" text-anchor="middle" fill="var(--muted)" font-size="10.5">${escapeHtml(c.label)}</text>`
        : ""
    ).join("");

    const dots = coords.map((c) => `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" fill="${accentColor}" stroke="var(--surface)" stroke-width="1.5">
        <title>${escapeHtml(c.label)}：$${c.value}</title>
      </circle>`).join("");

    container.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block;">
        ${yTicks}
        <path d="${areaD}" fill="${accentColor}" opacity="0.12" />
        <path d="${lineD}" fill="none" stroke="${accentColor}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
        ${xLabels}
      </svg>`;
  }

  /* ===== 催繳名單與店家叫餐文字產生器（含底部「共 X 份」） ===== */
  function formatUnpaidReminderText({ restaurantName = "", dateStr = formatDateStr(), unpaidList = [] }) {
    if (!unpaidList.length) return "";
    const entries = unpaidList.map((u) => {
      const seat = `${u.seat}號`;
      if (safeInt(u.paid) > 0 && safeInt(u.diff) > 0) return `${seat}（差額 $${safeInt(u.diff)}）`;
      return `${seat} $${safeInt(u.diff || u.total)}`;
    });
    const head = restaurantName ? `【217 午餐催繳｜${restaurantName} ${dateStr}】` : `【217 午餐催繳｜${dateStr}】`;
    return `${head}\n尚未繳清（共 ${unpaidList.length} 位）：\n${entries.join("、")}\n請儘快找負責人繳費，謝謝！`;
  }

  function formatStoreOrderSummaryText({ restaurantName = "", dateStr = formatDateStr(), aggregatedItems = [], totalQty = 0, totalAmount = 0 }) {
    const lines = [`【217 午餐訂購｜${restaurantName || "今日餐廳"} ${dateStr}】`];
    aggregatedItems.forEach((it) => {
      const sub = it.variants?.length
        ? `（${it.variants.map((v) => `${v.label} ×${v.qty}`).join("、")}）`
        : "";
      lines.push(`・${it.name} ×${it.qty}${sub}`);
    });
    lines.push("--------------------");
    lines.push(`總計：共 ${safeInt(totalQty)} 份 ｜ 總金額 $${safeInt(totalAmount)}`);
    return lines.join("\n");
  }

  /* ===== PWA Service Worker 註冊 ===== */
  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  // 初始化套用視覺主題
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => applyVisualPreferences());
  } else {
    applyVisualPreferences();
  }

  global.Lunch217Shared = {
    APP_VERSION,
    STYLE_THEMES,
    BG_PRESETS,
    CHART_PALETTE,
    CHANGELOG,
    escapeHtml,
    safeInt,
    formatDateStr,
    addDays,
    formatWeekdayZh,
    isWeekdayDate,
    getNowHHMM,
    hhmmToMinutes,
    showToast,
    copyTextToClipboard,
    getStyleTheme,
    getBgPreset,
    applyVisualPreferences,
    clampNotifyTime,
    getNotifyPreference,
    saveNotifyPreference,
    hasNotifiedToday,
    markNotifiedToday,
    requestNotificationPermission,
    sendLocalLunchNotification,
    evaluateAndFireLunchReminder,
    computeDaysOrderedRankings,
    buildSpendingTrendSeries,
    renderPieChartWithLegend,
    renderTrendLineSvg,
    formatUnpaidReminderText,
    formatStoreOrderSummaryText,
    registerServiceWorker
  };
})(window);
