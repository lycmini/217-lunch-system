// ==========================================================================
// 217 午餐訂購系統 v3.0.0 - 前台核心邏輯模組 (order-app.js)
// ========================================================================(function () {
  "use strict";

  const S = window.Lunch217Shared;
  if (!S) return;

  const DB_KEY = "lunch217_v31_db";
  const SEAT_KEY = "lunch217_v31_current_seat";

  const NAV_ITEMS = [
    { id: "today", label: "今日點餐", icon: "🍱" },
    { id: "menus", label: "菜單總覽", icon: "📖" },
    { id: "history", label: "個人歷史紀錄與分析", icon: "📊" },
    { id: "propose", label: "推薦餐廳菜單", icon: "✍️" },
    { id: "rankings", label: "歷代排行榜與評分", icon: "🏆" },
    { id: "wishes", label: "許願池", icon: "🌠" },
    { id: "prefs", label: "提醒與風格設定", icon: "⚙️" }
  ];

  const state = {
    seat: 3,
    activePage: "today",
    todayCategory: "ALL",
    todaySearch: "",
    menuOverviewRestId: "",
    menuOverviewSearch: "",
    cart: [],
    // 個人歷史篩選與圖表狀態
    historyRestFilter: "ALL",
    historySearch: "",
    historyStatusFilter: "all", // all | settled | pending | void
    trendRange: "1m",           // 1w | 1m | 6m | 1y
    hiddenPieLabels: new Set(),
    // 推薦菜單表單狀態
    proposeMode: "new",         // new | edit
    proposeTargetRestId: "",
    proposeRestName: "",
    proposePhone: "",
    proposeNote: "",
    proposeRows: [{ category: "主餐", name: "", price: "", options: "不辣、微辣、飯少" }],
    // 排行與評分子分頁
    rankingSubtab: "days"       // days | ratings
  };

  /* ===== 資料庫讀寫（與 admin-app.js 完全共用 lunch217_v31_db） ===== */
  function createFallbackSeedDb() {
    const today = S.formatDateStr(new Date());
    const d1 = S.addDays(today, -1);
    const d2 = S.addDays(today, -2);
    const d3 = S.addDays(today, 1);
    return {
      settings: { className: "217", openTime: "07:00", cutoffTime: "11:00", crisisLocked: false, crisisNote: "" },
      restaurants: [
        {
          id: "rest_qinghu",
          name: "青虎食堂",
          phone: "03-522-1820",
          categories: [
            {
              name: "招牌便當",
              items: [
                { id: "qh_1", name: "香酥雞腿飯", price: 105, available: true, options: ["不辣", "微辣", "飯少", "不要蔥"] },
                { id: "qh_2", name: "炙燒排骨飯", price: 95, available: true, options: ["不辣", "微辣", "飯少"] },
                { id: "qh_3", name: "鹽烤鯖魚飯", price: 110, available: true, options: ["飯少", "加檸檬"] }
              ]
            },
            {
              name: "單點與飲品",
              items: [
                { id: "qh_4", name: "古早味紅茶", price: 25, available: true, options: ["正常冰", "少冰", "去冰", "微糖", "無糖"] },
                { id: "qh_5", name: "味噌湯", price: 20, available: true, options: ["不要蔥"] }
              ]
            }
          ]
        },
        {
          id: "rest_pangju",
          name: "胖焗廚房",
          phone: "03-526-8891",
          categories: [
            {
              name: "焗烤與義大利麵",
              items: [
                { id: "pj_1", name: "奶油培根焗烤飯", price: 115, available: true, options: ["加起司+15", "不要洋蔥"] },
                { id: "pj_2", name: "番茄肉醬義大利麵", price: 95, available: true, options: ["加麵+15", "微辣"] },
                { id: "pj_3", name: "青醬嫩雞燉飯", price: 120, available: true, options: ["加起司+15", "不要蒜"] }
              ]
            }
          ]
        }
      ],
      schedule: {
        [today]: { restaurantId: "rest_qinghu", restaurantName: "青虎食堂", allowNotify: S.isWeekdayDate(today) },
        [d3]: { restaurantId: "rest_pangju", restaurantName: "胖焗廚房", allowNotify: S.isWeekdayDate(d3) }
      },
      orders: [
        {
          id: "ord_seed_1", date: today, seat: 3, studentName: "3號",
          restaurantId: "rest_qinghu", restaurantName: "青虎食堂",
          items: [
            { name: "香酥雞腿飯", price: 105, qty: 1, options: ["微辣"], note: "" },
            { name: "古早味紅茶", price: 25, qty: 1, options: ["去冰", "微糖"], note: "" }
          ],
          originalTotal: 130, total: 130, paid: 130, status: "active", isAdjustment: false, modifiedReason: "", createdAt: `${today} 08:15`
        },
        {
          id: "ord_seed_4", date: d1, seat: 3, studentName: "3號",
          restaurantId: "rest_pangju", restaurantName: "胖焗廚房",
          items: [{ name: "奶油培根焗烤飯", price: 115, qty: 1, options: [], note: "" }],
          originalTotal: 115, total: 115, paid: 115, status: "active", isAdjustment: false, modifiedReason: "", createdAt: `${d1} 09:10`
        },
        {
          id: "ord_seed_5", date: d2, seat: 3, studentName: "3號",
          restaurantId: "rest_qinghu", restaurantName: "青虎食堂",
          items: [{ name: "香酥雞腿飯", price: 105, qty: 1, options: ["微辣"], note: "" }],
          originalTotal: 105, total: 105, paid: 105, status: "active", isAdjustment: false, modifiedReason: "", createdAt: `${d2} 09:22`
        }
      ],
      proposals: [],
      ratings: [
        { id: "r_seed_1", date: d1, seat: 3, restaurantName: "胖焗廚房", itemName: "奶油培根焗烤飯", stars: 5, comment: "起司很香" }
      ],
      wishes: [
        { id: "w_seed_1", seat: 15, text: "下次想吃麥味登早餐拼盤！", votes: 6, createdAt: d1 }
      ]
    };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.restaurants)) {
          parsed.settings = Object.assign({ className: "217", openTime: "07:00", cutoffTime: "11:00", crisisLocked: false, crisisNote: "" }, parsed.settings || {});
          parsed.schedule = parsed.schedule || {};
          parsed.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
          parsed.proposals = Array.isArray(parsed.proposals) ? parsed.proposals : [];
          parsed.ratings = Array.isArray(parsed.ratings) ? parsed.ratings : [];
          parsed.wishes = Array.isArray(parsed.wishes) ? parsed.wishes : [];
          return parsed;
        }
      }
    } catch (_) {}
    const seed = createFallbackSeedDb();
    saveDb(seed);
    return seed;
  }

  function saveDb(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  /* ===== 輔助運算函式 ===== */
  function getTodayStr() {
    return S.formatDateStr(new Date());
  }

  function getTodayContext(db) {
    const today = getTodayStr();
    const sched = db.schedule[today] || null;
    const rest = sched ? db.restaurants.find((r) => r.id === sched.restaurantId) || null : null;
    const myTodayOrders = db.orders.filter(
      (o) => String(o.date || "").slice(0, 10) === today && S.safeInt(o.seat) === state.seat && o.status !== "void"
    );
    const nowMin = S.hhmmToMinutes(S.getNowHHMM());
    const openMin = S.hhmmToMinutes(db.settings.openTime || "07:00");
    const cutoffMin = S.hhmmToMinutes(db.settings.cutoffTime || "11:00");
    const withinWindow = (openMin < 0 || nowMin >= openMin) && (cutoffMin < 0 || nowMin <= cutoffMin);
    const minsLeft = cutoffMin > nowMin ? cutoffMin - nowMin : 0;
    const isOpen = Boolean(sched && rest && !db.settings.crisisLocked);
    return { today, sched, rest, myTodayOrders, withinWindow, minsLeft, isOpen };
  }

  function getOrderStatusMeta(ord) {
    const curr = ord.status === "void" ? 0 : S.safeInt(ord.total, 0);
    const paid = S.safeInt(ord.paid, 0);
    const delta = curr - paid;
    if (ord.status === "void") {
      return {
        key: "void",
        delta,
        badge: delta < 0 ? `<span class="badge badge-warn">已作廢·應退 $${Math.abs(delta)}</span>` : `<span class="badge">已作廢</span>`
      };
    }
    if (delta > 0) {
      return {
        key: "pending",
        delta,
        badge: `<span class="badge badge-bad">${paid > 0 ? `差額 $${delta}` : `未付 $${delta}`}</span>`
      };
    }
    if (delta < 0) {
      return { key: "pending", delta, badge: `<span class="badge badge-warn">溢繳待退 $${Math.abs(delta)}</span>` };
    }
    return { key: "settled", delta: 0, badge: `<span class="badge badge-ok">已結清</span>` };
  }

  function getStudentGlobalBalance(db, seat) {
    // 正數代表溢繳待退，負數代表尚欠班費
    return db.orders
      .filter((o) => S.safeInt(o.seat) === seat)
      .reduce((bal, o) => {
        const curr = o.status === "void" ? 0 : S.safeInt(o.total, 0);
        const paid = S.safeInt(o.paid, 0);
        return bal + (paid - curr);
      }, 0);
  }

  function getItemHistoryHint(db, seat, itemName) {
    const myValid = db.orders
      .filter((o) => S.safeInt(o.seat) === seat && o.status !== "void" && !o.isAdjustment)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    let count = 0;
    let lastOpts = "";
    myValid.forEach((o) => {
      (o.items || []).forEach((it) => {
        if (it.name === itemName) {
          count += Math.max(1, S.safeInt(it.qty, 1));
          if (!lastOpts && Array.isArray(it.options) && it.options.length) {
            lastOpts = it.options.join("／");
          }
        }
      });
    });
    return { count, lastOpts };
  }

  function highlightKeyword(text, kw) {
    const safe = S.escapeHtml(text);
    const q = String(kw || "").trim();
    if (!q) return safe;
    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${escapedQ})`, "gi"), `<span class="hl-mark">$1</span>`);
  }

  function getCartTotals() {
    const qty = state.cart.reduce((s, it) => s + S.safeInt(it.qty, 1), 0);
    const amount = state.cart.reduce((s, it) => s + S.safeInt(it.price, 0) * S.safeInt(it.qty, 1), 0);
    return { qty, amount };
  }

  /* ===== 彈窗與抽屜 ===== */
  function openModal(title, html, onReady) {
    document.getElementById("orderModalTitle").textContent = title;
    const body = document.getElementById("orderModalBody");
    body.innerHTML = html;
    document.getElementById("orderModalBackdrop").classList.add("open");
    if (typeof onReady === "function") onReady(body);
  }

  function closeModal() {
    document.getElementById("orderModalBackdrop").classList.remove("open");
  }

  function openDrawer() {
    document.getElementById("orderDrawerBackdrop").classList.add("open");
    document.getElementById("orderMobileDrawer").classList.add("open");
  }

  function closeDrawer() {
    document.getElementById("orderDrawerBackdrop").classList.remove("open");
    document.getElementById("orderMobileDrawer").classList.remove("open");
  }

  /* ===== 導覽列與浮動購物車 ===== */
  function renderNavigation(db) {
    const ctx = getTodayContext(db);
    document.getElementById("desktopSeatGreeting").textContent = `${state.seat}號 同學您好`;
    document.getElementById("desktopTodayHint").textContent = ctx.rest
      ? `今日：${ctx.rest.name}`
      : `${ctx.today} · 尚未排程`;
    document.getElementById("mobileDrawerSub").textContent = `${state.seat}號 · v${S.APP_VERSION}`;

    const html = NAV_ITEMS.map((item) => `
      <button type="button" class="nav-item ${state.activePage === item.id ? "active" : ""}" data-order-nav="${item.id}">
        <span>${item.icon} ${S.escapeHtml(item.label)}</span>
      </button>`).join("");

    document.getElementById("desktopOrderNavList").innerHTML = html;
    document.getElementById("mobileOrderNavList").innerHTML = html;

    document.querySelectorAll("[data-order-nav]").forEach((btn) => {
      btn.onclick = () => {
        state.activePage = btn.getAttribute("data-order-nav");
        closeDrawer();
        renderAll();
      };
    });

    // 手機／平板懸浮購物車列
    const bar = document.getElementById("floatingCartBar");
    const { qty, amount } = getCartTotals();
    if (state.activePage === "today" && qty > 0) {
      bar.classList.remove("hidden");
      document.getElementById("floatingCartSummary").textContent = `已選 ${qty} 份 · 共 $${amount}`;
      document.getElementById("floatingCartSub").textContent = "點擊確認客製化與送出訂單";
    } else {
      bar.classList.add("hidden");
    }
  }

  /* ===== 購物車內容渲染（桌面側欄與手機彈窗共用） ===== */
  function renderCartContentHtml(ctx) {
    const { qty, amount } = getCartTotals();
    if (!state.cart.length) {
      return `
        <div class="empty-state" style="padding:20px 10px;">
          尚未選取餐點<br/><span style="font-size:12px;">點選左側餐點加入購物車</span>
        </div>`;
    }
    return `
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${state.cart.map((it) => `
          <div class="schedule-row" style="align-items:flex-start;">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;font-size:13.5px;">${S.escapeHtml(it.name)}</div>
              ${(it.options?.length || it.note) ? `<div style="font-size:11.5px;color:var(--muted);">${S.escapeHtml([...(it.options || []), it.note].filter(Boolean).join(" · "))}</div>` : ""}
              <div class="mono" style="font-size:12.5px;margin-top:2px;">$${S.safeInt(it.price)} × ${S.safeInt(it.qty)} = <strong>$${S.safeInt(it.price) * S.safeInt(it.qty)}</strong></div>
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" class="btn btn-xs" data-cart-dec="${S.escapeHtml(it.uid)}">−</button>
              <span class="mono" style="min-width:20px;text-align:center;font-size:13px;">${S.safeInt(it.qty)}</span>
              <button type="button" class="btn btn-xs" data-cart-inc="${S.escapeHtml(it.uid)}">＋</button>
              <button type="button" class="btn btn-xs btn-bad" data-cart-del="${S.escapeHtml(it.uid)}">✕</button>
            </div>
          </div>`).join("")}
      </div>
      <div class="total-footer-bar" style="font-size:13.5px;">
        <span>共 ${qty} 份</span>
        <span class="mono">小計 $${amount}</span>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px;">
        <button type="button" class="btn btn-sm" data-cart-clear="1">清空</button>
        <button type="button" class="btn btn-primary" style="flex:1;" data-cart-submit="1" ${ctx.isOpen ? "" : "disabled"}>
          ✓ 確認送出訂單（${state.seat}號）
        </button>
      </div>`;
  }

  /* ===== 頁面 1：今日點餐 ===== */
  function renderTodayPage(db) {
    const ctx = getTodayContext(db);
    const showCountdown = ctx.isOpen && ctx.withinWindow && ctx.minsLeft > 0 && ctx.minsLeft <= 20 && !ctx.myTodayOrders.length;

    let banners = "";
    if (db.settings.crisisLocked) {
      banners += `
        <div class="countdown-bar" style="background:var(--bad-bg);color:var(--bad);border-color:color-mix(in srgb, var(--bad) 25%, transparent);">
          <span>🔒 目前系統緊急鎖定中：${S.escapeHtml(db.settings.crisisNote || "請稍候負責人通知")}</span>
        </div>`;
    } else if (showCountdown) {
      banners += `
        <div class="countdown-bar">
          <span>⏳ 距離今日 ${S.escapeHtml(db.settings.cutoffTime)} 截止還有 ${ctx.minsLeft} 分鐘，尚未完成點餐喔！</span>
        </div>`;
    }

    const myTodayCard = ctx.myTodayOrders.length ? `
      <div class="card" style="border-color:color-mix(in srgb, var(--ok) 35%, var(--line));">
        <div class="card-title">
          <span>✅ 今日已送出訂單（${state.seat}號）</span>
          <span class="badge badge-ok">${ctx.myTodayOrders.length} 筆有效</span>
        </div>
        ${ctx.myTodayOrders.map((o) => {
          const st = getOrderStatusMeta(o);
          const desc = (o.items || []).map((i) => `${i.name}×${i.qty}${i.options?.length ? `(${i.options.join("、")})` : ""}`).join(" ＋ ");
          return `
            <div class="schedule-row" style="flex-wrap:wrap;">
              <div>
                <div style="font-weight:700;font-size:13.5px;">${S.escapeHtml(desc)}</div>
                <div style="font-size:12px;color:var(--muted);">餐廳：${S.escapeHtml(o.restaurantName)} · 金額 <span class="mono">$${S.safeInt(o.total)}</span></div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${st.badge}
                ${ctx.isOpen ? `<button type="button" class="btn btn-xs btn-bad" data-cancel-my-order="${S.escapeHtml(o.id)}">取消重訂</button>` : ""}
              </div>
            </div>`;
        }).join("")}
      </div>` : "";

    if (!ctx.rest) {
      return `
        ${banners}
        ${myTodayCard}
        <div class="card">
          <div class="card-title">今日菜單（${S.escapeHtml(ctx.today)}）</div>
          <div class="empty-state">
            今日尚未排定餐廳<br/>
            <button type="button" class="btn btn-sm" style="margin-top:10px;" data-jump-order="menus">瀏覽所有餐廳菜單總覽</button>
          </div>
        </div>`;
    }

    const cats = ctx.rest.categories || [];
    const q = state.todaySearch.trim().toLowerCase();
    let hitCount = 0;

    const filteredBlocks = cats
      .filter((c) => state.todayCategory === "ALL" || c.name === state.todayCategory)
      .map((c) => {
        const items = (c.items || []).filter((it) => {
          if (!q) return true;
          return `${it.name} ${c.name} ${(it.options || []).join(" ")}`.toLowerCase().includes(q);
        });
        hitCount += items.length;
        return { name: c.name, items };
      })
      .filter((b) => b.items.length > 0);

    const menuColumnHtml = `
      <div class="card">
        <div class="card-title">
          <span>🍱 今日餐廳：${S.escapeHtml(ctx.rest.name)}</span>
          <span class="badge mono">${S.escapeHtml(db.settings.openTime)}～${S.escapeHtml(db.settings.cutoffTime)}</span>
        </div>
        <div class="card-sub">
          ${ctx.rest.phone ? `電話：${S.escapeHtml(ctx.rest.phone)} · ` : ""}點擊品項可選擇客製化與數量。
        </div>

        <div class="search-wrap" style="margin-bottom:10px;">
          <span class="search-icon">🔍</span>
          <input type="text" id="todayMenuSearch" class="input" placeholder="即時搜尋今日餐點（例如：雞腿、紅茶、去冰）..." value="${S.escapeHtml(state.todaySearch)}" />
          ${state.todaySearch ? `<button type="button" id="btnClearTodaySearch" class="search-clear" aria-label="清除搜尋">×</button>` : ""}
        </div>

        <div class="pill-bar" style="margin-bottom:12px;">
          <button type="button" class="pill ${state.todayCategory === "ALL" ? "active" : ""}" data-today-cat="ALL">全部分類</button>
          ${cats.map((c) => `<button type="button" class="pill ${state.todayCategory === c.name ? "active" : ""}" data-today-cat="${S.escapeHtml(c.name)}">${S.escapeHtml(c.name)}</button>`).join("")}
        </div>

        ${q ? `<div style="font-size:12px;color:var(--muted);margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
          <span>搜尋「${S.escapeHtml(state.todaySearch)}」命中 <strong>${hitCount}</strong> 項</span>
          <button type="button" class="btn btn-xs" id="btnClearTodaySearchInline">清除搜尋</button>
        </div>` : ""}

        ${filteredBlocks.length ? filteredBlocks.map((b) => `
          <div style="margin-top:12px;">
            <div style="font-size:13px;font-weight:700;color:var(--ink-2);margin-bottom:8px;">${S.escapeHtml(b.name)}</div>
            <div class="menu-grid" style="display:grid;gap:10px;">
              ${b.items.map((it) => {
                const avail = it.available !== false;
                const hint = getItemHistoryHint(db, state.seat, it.name);
                return `
                  <div class="menu-item-card ${avail ? "" : "sold-out"}">
                    <div>
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                        <strong style="font-size:14.5px;">${highlightKeyword(it.name, state.todaySearch)}</strong>
                        <span class="mono" style="font-weight:700;font-size:14.5px;">$${S.safeInt(it.price)}</span>
                      </div>
                      ${it.options?.length ? `<div style="font-size:11.5px;color:var(--muted);margin-top:4px;">可選：${S.escapeHtml(it.options.join("、"))}</div>` : ""}
                      ${hint.count > 0 ? `<div style="margin-top:6px;"><span class="hint-chip">★ 點過 ${hint.count} 次${hint.lastOpts ? ` · 上次：${S.escapeHtml(hint.lastOpts)}` : ""}</span></div>` : ""}
                    </div>
                    <div style="display:flex;gap:6px;margin-top:4px;">
                      ${avail && ctx.isOpen
                        ? `<button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-pick-item="${S.escapeHtml(it.id)}">＋ 選購 / 客製化</button>`
                        : `<button type="button" class="btn btn-sm" style="flex:1;" disabled>${avail ? "已鎖定" : "暫停供應"}</button>`}
                    </div>
                  </div>`;
              }).join("")}
            </div>
          </div>`).join("") : `
          <div class="empty-state">
            找不到符合「${S.escapeHtml(state.todaySearch)}」的今日品項<br/>
            <button type="button" class="btn btn-sm" style="margin-top:8px;" id="btnResetTodayFilter">重設搜尋與分類</button>
          </div>`}
      </div>`;

    const desktopCartColumn = `
      <aside class="desktop-sticky-cart">
        <div class="card">
          <div class="card-title">
            <span>🛒 即時購物車</span>
            <span class="badge mono">${state.seat}號</span>
          </div>
          ${renderCartContentHtml(ctx)}
        </div>
      </aside>`;

    return `
      ${banners}
      ${myTodayCard}
      <div class="desktop-order-split">
        <div>${menuColumnHtml}</div>
        ${desktopCartColumn}
      </div>`;
  }

  /* ===== 頁面 2：菜單總覽（含即時關鍵字搜尋） ===== */
  function renderMenusOverviewPage(db) {
    if (!state.menuOverviewRestId && db.restaurants.length) {
      state.menuOverviewRestId = "ALL";
    }
    const q = state.menuOverviewSearch.trim().toLowerCase();
    const targetRests = state.menuOverviewRestId === "ALL"
      ? db.restaurants
      : db.restaurants.filter((r) => r.id === state.menuOverviewRestId);

    let totalHits = 0;
    const renderedRests = targetRests.map((r) => {
      const cats = (r.categories || []).map((c) => {
        const items = (c.items || []).filter((it) => {
          if (!q) return true;
          return `${r.name} ${c.name} ${it.name} ${(it.options || []).join(" ")}`.toLowerCase().includes(q);
        });
        totalHits += items.length;
        return { name: c.name, items };
      }).filter((c) => c.items.length > 0);
      return { rest: r, cats };
    }).filter((x) => x.cats.length > 0);

    return `
      <div class="card">
        <div class="card-title">
          <span>📖 餐廳菜單總覽（檢視模式）</span>
          <button type="button" class="btn btn-sm" data-jump-order="propose">✍️ 推薦新菜單</button>
        </div>
        <div class="search-wrap" style="margin-bottom:10px;">
          <span class="search-icon">🔍</span>
          <input type="text" id="overviewMenuSearch" class="input" placeholder="搜尋任意餐廳或餐點名稱（例如：焗烤、雞排、紅茶）..." value="${S.escapeHtml(state.menuOverviewSearch)}" />
          ${state.menuOverviewSearch ? `<button type="button" id="btnClearOverviewSearch" class="search-clear">×</button>` : ""}
        </div>
        <div class="pill-bar" style="margin-bottom:12px;">
          <button type="button" class="pill ${state.menuOverviewRestId === "ALL" ? "active" : ""}" data-ov-rest="ALL">全部餐廳 (${db.restaurants.length})</button>
          ${db.restaurants.map((r) => `<button type="button" class="pill ${state.menuOverviewRestId === r.id ? "active" : ""}" data-ov-rest="${S.escapeHtml(r.id)}">${S.escapeHtml(r.name)}</button>`).join("")}
        </div>
        ${q ? `<div style="font-size:12px;color:var(--muted);margin-bottom:10px;">符合「${S.escapeHtml(state.menuOverviewSearch)}」共 <strong>${totalHits}</strong> 項</div>` : ""}

        ${renderedRests.length ? renderedRests.map(({ rest, cats }) => `
          <div class="card" style="background:var(--surface-soft);padding:14px;margin-top:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="font-size:15px;">${S.escapeHtml(rest.name)}</strong>
              ${rest.phone ? `<span class="mono muted" style="font-size:12px;">📞 ${S.escapeHtml(rest.phone)}</span>` : ""}
            </div>
            ${cats.map((c) => `
              <div style="margin-top:8px;">
                <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:5px;">${S.escapeHtml(c.name)}</div>
                <div class="menu-grid" style="display:grid;gap:8px;">
                  ${c.items.map((it) => `
                    <div class="schedule-row" style="margin-top:0;background:var(--surface);">
                      <div>
                        <div style="font-weight:600;font-size:13.5px;">${highlightKeyword(it.name, state.menuOverviewSearch)}</div>
                        ${it.options?.length ? `<div style="font-size:11.5px;color:var(--muted);">${S.escapeHtml(it.options.join("、"))}</div>` : ""}
                      </div>
                      <span class="mono" style="font-weight:700;">$${S.safeInt(it.price)}</span>
                    </div>`).join("")}
                </div>
              </div>`).join("")}
          </div>`).join("") : `
          <div class="empty-state">
            查無符合「${S.escapeHtml(state.menuOverviewSearch)}」的餐廳或品項<br/>
            <button type="button" class="btn btn-sm" style="margin-top:8px;" id="btnResetOverviewSearch">清除搜尋條件</button>
          </div>`}
      </div>`;
  }

  /* ===== 頁面 3：個人歷史紀錄與分析（16 色圓餅＋四區間折線＋詳細篩選＋星等連動） ===== */
  function renderHistoryPage(db) {
    const allMyOrders = db.orders
      .filter((o) => S.safeInt(o.seat) === state.seat)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const restCountMap = new Map();
    allMyOrders.forEach((o) => {
      const rn = String(o.restaurantName || "未命名");
      restCountMap.set(rn, (restCountMap.get(rn) || 0) + 1);
    });
    const restOptions = Array.from(restCountMap.entries()).sort((a, b) => b[1] - a[1]);

    // 篩選交集（餐廳＋關鍵字＋狀態）
    const q = state.historySearch.trim().toLowerCase();
    const filtered = allMyOrders.filter((o) => {
      if (state.historyRestFilter !== "ALL" && o.restaurantName !== state.historyRestFilter) return false;
      const st = getOrderStatusMeta(o);
      if (state.historyStatusFilter !== "all" && st.key !== state.historyStatusFilter) return false;
      if (q) {
        const hay = [
          o.date,
          o.restaurantName,
          o.modifiedReason || "",
          o.status === "void" ? "作廢 退款" : "",
          st.delta < 0 ? "溢繳 退款 應退" : "",
          st.delta > 0 ? "未付 差額" : "",
          ...(o.items || []).map((i) => `${i.name} ${(i.options || []).join(" ")} ${i.note || ""}`)
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const validFiltered = filtered.filter((o) => o.status !== "void" && !o.isAdjustment);
    const validSum = validFiltered.reduce((s, o) => s + S.safeInt(o.total, 0), 0);
    const validAvg = validFiltered.length ? Math.round(validSum / validFiltered.length) : 0;
    const globalBalance = getStudentGlobalBalance(db, state.seat);
    const balText = globalBalance === 0
      ? "$0（已結清）"
      : (globalBalance > 0 ? `+$${globalBalance}（待退）` : `-$${Math.abs(globalBalance)}（尚欠）`);
    const balClass = globalBalance < 0 ? "text-bad" : (globalBalance > 0 ? "text-warn" : "text-ok");

    // 統計卡片：單店篩選 vs 全站總覽
    const isSingleRest = state.historyRestFilter !== "ALL";
    let statBoxesHtml = "";
    if (isSingleRest) {
      const latestDate = validFiltered[0]?.date || "—";
      statBoxesHtml = `
        <div class="stat-box"><div class="stat-label">單店篩選累積花費</div><div class="stat-value mono">$${validSum}</div></div>
        <div class="stat-box"><div class="stat-label">該店有效點餐次數</div><div class="stat-value mono">${validFiltered.length} 次</div></div>
        <div class="stat-box"><div class="stat-label">該店平均單價</div><div class="stat-value mono">$${validAvg}</div></div>
        <div class="stat-box"><div class="stat-label">全站個人總帳戶餘額</div><div class="stat-value mono ${balClass}" style="font-size:15px;">${balText}</div></div>
        <div style="grid-column:1 / -1;font-size:11.5px;color:var(--muted);">目前為「${S.escapeHtml(state.historyRestFilter)}」單店篩選統計（最近點餐：${latestDate}）；帳戶餘額維持全站帳務計算。</div>`;
    } else {
      const curMonth = getTodayStr().slice(0, 7);
      const validAll = allMyOrders.filter((o) => o.status !== "void" && !o.isAdjustment);
      const monthSum = validAll.filter((o) => String(o.date).startsWith(curMonth)).reduce((s, o) => s + S.safeInt(o.total, 0), 0);
      const allAvg = validAll.length ? Math.round(validAll.reduce((s, o) => s + S.safeInt(o.total, 0), 0) / validAll.length) : 0;
      const favRest = restOptions[0] ? `${restOptions[0][0]} (${restOptions[0][1]}次)` : "—";
      statBoxesHtml = `
        <div class="stat-box"><div class="stat-label">本月累積花費</div><div class="stat-value mono">$${monthSum}</div></div>
        <div class="stat-box"><div class="stat-label">每餐平均花費</div><div class="stat-value mono">$${allAvg}</div></div>
        <div class="stat-box"><div class="stat-label">最愛吃的餐廳</div><div class="stat-value" style="font-size:14px;">${S.escapeHtml(favRest)}</div></div>
        <div class="stat-box"><div class="stat-label">全站個人總帳戶餘額</div><div class="stat-value mono ${balClass}" style="font-size:15px;">${balText}</div></div>`;
    }

    const trendData = S.buildSpendingTrendSeries(validFiltered, state.trendRange);

    const hasActiveFilter = isSingleRest || Boolean(q) || state.historyStatusFilter !== "all";
    const summaryLine = `目前顯示：${isSingleRest ? state.historyRestFilter : "全部餐廳"}${q ? ` · 關鍵字「${state.historySearch}」` : ""} · 共 ${filtered.length} 筆紀錄（有效 ${validFiltered.length} 筆、累計 $${validSum}）`;

    return `
      <div class="card">
        <div class="card-title">
          <span>📊 個人消費總覽（${state.seat}號）</span>
          ${hasActiveFilter ? `<button type="button" id="btnClearAllHistoryFilters" class="btn btn-xs">↺ 一鍵清除篩選</button>` : ""}
        </div>
        <div class="stat-grid">${statBoxesHtml}</div>
      </div>

      <div class="tablet-grid-2" style="margin-top:12px;">
        <div class="card" style="margin-top:0;">
          <div class="card-title">🥧 餐廳比例分析（16 色辨識）</div>
          <div class="card-sub">點擊下方餐廳圖例可暫時隱藏或還原該店家比例。</div>
          <div id="historyPieChart"></div>
          <div id="historyPieLegend"></div>
        </div>

        <div class="card" style="margin-top:0;">
          <div class="card-title">
            <span>📈 花費趨勢</span>
            <span class="mono muted" style="font-size:12px;">區間總計 $${trendData.totalSpent} · 均 $${trendData.avgSpent}</span>
          </div>
          <div class="subtab-bar" style="margin-bottom:10px;">
            <button type="button" class="subtab-btn ${state.trendRange === "1w" ? "active" : ""}" data-trend-range="1w">一週</button>
            <button type="button" class="subtab-btn ${state.trendRange === "1m" ? "active" : ""}" data-trend-range="1m">一個月</button>
            <button type="button" class="subtab-btn ${state.trendRange === "6m" ? "active" : ""}" data-trend-range="6m">半年</button>
            <button type="button" class="subtab-btn ${state.trendRange === "1y" ? "active" : ""}" data-trend-range="1y">一年</button>
          </div>
          <div id="historyTrendChart"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">🗂️ 歷史訂單明細與篩選</div>
        <div class="tablet-grid-2" style="margin-bottom:10px;">
          <select id="historyRestSelect" class="select">
            <option value="ALL">全部餐廳 (${allMyOrders.length}次)</option>
            ${restOptions.map(([rn, cnt]) => `<option value="${S.escapeHtml(rn)}" ${state.historyRestFilter === rn ? "selected" : ""}>${S.escapeHtml(rn)} (${cnt}次)</option>`).join("")}
          </select>
          <div class="search-wrap">
            <span class="search-icon">🔍</span>
            <input type="text" id="historySearchInput" class="input" placeholder="搜尋餐點、去冰、微辣、作廢、退款..." value="${S.escapeHtml(state.historySearch)}" />
            ${state.historySearch ? `<button type="button" id="btnClearHistorySearch" class="search-clear">×</button>` : ""}
          </div>
        </div>

        <div class="pill-bar" style="margin-bottom:8px;">
          <button type="button" class="pill ${state.historyStatusFilter === "all" ? "active" : ""}" data-hist-status="all">全部</button>
          <button type="button" class="pill ${state.historyStatusFilter === "settled" ? "active" : ""}" data-hist-status="settled">已結清</button>
          <button type="button" class="pill ${state.historyStatusFilter === "pending" ? "active" : ""}" data-hist-status="pending">未付 / 差額 / 應退</button>
          <button type="button" class="pill ${state.historyStatusFilter === "void" ? "active" : ""}" data-hist-status="void">已作廢</button>
        </div>

        <div style="font-size:12px;color:var(--muted);margin-bottom:10px;padding:6px 10px;background:var(--surface-soft);border-radius:var(--radius-sm);border:1px solid var(--line);">
          ${S.escapeHtml(summaryLine)}
        </div>

        ${filtered.length ? filtered.map((o) => {
          const st = getOrderStatusMeta(o);
          const itemStr = (o.items || []).map((i) => {
            const opts = [...(i.options || []), i.note].filter(Boolean).join("、");
            return `${i.name}×${i.qty}${opts ? `（${opts}）` : ""}`;
          }).join(" ＋ ");
          const firstDish = o.items?.[0]?.name || "";
          const myRate = db.ratings.find((r) => S.safeInt(r.seat) === state.seat && r.restaurantName === o.restaurantName && (!firstDish || r.itemName === firstDish));

          return `
            <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                  <span class="mono" style="font-weight:700;font-size:13px;">${S.escapeHtml(o.date)}</span>
                  <span class="badge" style="margin-left:4px;">${highlightKeyword(o.restaurantName, state.historySearch)}</span>
                  ${myRate ? `<span class="badge badge-info" style="margin-left:4px;">★ ${myRate.stars}</span>` : ""}
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="mono" style="font-weight:700;">$${o.status === "void" ? 0 : S.safeInt(o.total)}</span>
                  ${st.badge}
                </div>
              </div>
              <div style="font-size:13.5px;${o.status === "void" ? "text-decoration:line-through;color:var(--muted);" : ""}">
                ${highlightKeyword(itemStr, state.historySearch)}
              </div>
              ${o.modifiedReason ? `<div style="font-size:12px;color:var(--warn);">異動備註：${highlightKeyword(o.modifiedReason, state.historySearch)}</div>` : ""}
              ${o.status !== "void" && firstDish ? `
                <div style="text-align:right;">
                  <button type="button" class="btn btn-xs" data-quick-rate="${S.escapeHtml(o.restaurantName)}||${S.escapeHtml(firstDish)}">
                    ${myRate ? "修改評分" : "★ 幫這道菜評分"}
                  </button>
                </div>` : ""}
            </div>`;
        }).join("") : `
          <div class="empty-state">
            找不到符合目前篩選條件的歷史紀錄<br/>
            <button type="button" class="btn btn-sm" style="margin-top:8px;" id="btnResetHistoryEmpty">重設所有篩選</button>
          </div>`}
      </div>`;
  }

  /* ===== 頁面 4：推薦餐廳菜單（新增／修改 ＋ 審核進度追蹤） ===== */
  function renderProposePage(db) {
    const myProps = db.proposals
      .filter((p) => S.safeInt(p.proposerSeat) === state.seat)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const statusBadge = (st) => {
      if (st === "approved") return `<span class="badge badge-ok">已採納上架</span>`;
      if (st === "rejected") return `<span class="badge badge-bad">已退回</span>`;
      return `<span class="badge badge-warn">審核中</span>`;
    };

    return `
      <div class="card">
        <div class="card-title">✍️ 推薦餐廳菜單（送至後台接收站審核）</div>
        <div class="subtab-bar">
          <button type="button" class="subtab-btn ${state.proposeMode === "new" ? "active" : ""}" data-prop-mode="new">推薦新增餐廳</button>
          <button type="button" class="subtab-btn ${state.proposeMode === "edit" ? "active" : ""}" data-prop-mode="edit">建議修改現有餐廳</button>
        </div>

        ${state.proposeMode === "edit" ? `
          <div class="field">
            <label for="propTargetRestSelect">選擇要建議修改的現有餐廳（選取後自動帶入目前菜單）</label>
            <select id="propTargetRestSelect" class="select">
              <option value="">— 請選擇餐廳 —</option>
              ${db.restaurants.map((r) => `<option value="${S.escapeHtml(r.id)}" ${state.proposeTargetRestId === r.id ? "selected" : ""}>${S.escapeHtml(r.name)}</option>`).join("")}
            </select>
          </div>` : ""}

        <div class="tablet-grid-2">
          <div class="field">
            <label for="propRestNameInput">餐廳名稱</label>
            <input id="propRestNameInput" class="input" placeholder="例如：老街麵館" value="${S.escapeHtml(state.proposeRestName)}" />
          </div>
          <div class="field">
            <label for="propPhoneInput">店家電話（選填）</label>
            <input id="propPhoneInput" class="input" placeholder="例如：03-521-4455" value="${S.escapeHtml(state.proposePhone)}" />
          </div>
        </div>

        <div class="field">
          <label for="propNoteInput">推薦理由或修改說明</label>
          <input id="propNoteInput" class="input" placeholder="例如：品項價格有調漲，或推薦大家吃這家的乾麵" value="${S.escapeHtml(state.proposeNote)}" />
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0 8px;">
          <strong style="font-size:13.5px;">品項清單（分類 / 名稱 / 價格 / 客製化選項）</strong>
          <button type="button" id="btnAddProposeRow" class="btn btn-xs">＋ 新增一列</button>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
          ${state.proposeRows.map((row, idx) => `
            <div class="schedule-row" style="flex-wrap:wrap;gap:6px;margin-top:0;">
              <input class="input prop-row-field" data-ridx="${idx}" data-field="category" placeholder="分類" value="${S.escapeHtml(row.category)}" style="flex:1 1 84px;" />
              <input class="input prop-row-field" data-ridx="${idx}" data-field="name" placeholder="餐點名稱" value="${S.escapeHtml(row.name)}" style="flex:2 1 130px;" />
              <input type="number" min="0" class="input mono prop-row-field" data-ridx="${idx}" data-field="price" placeholder="價格" value="${S.escapeHtml(row.price)}" style="width:82px;" />
              <input class="input prop-row-field" data-ridx="${idx}" data-field="options" placeholder="客製化(頓號分隔)" value="${S.escapeHtml(row.options)}" style="flex:2 1 150px;" />
              <button type="button" class="btn btn-xs btn-bad" data-del-propose-row="${idx}" ${state.proposeRows.length <= 1 ? "disabled" : ""}>✕</button>
            </div>`).join("")}
        </div>

        <button type="button" id="btnSubmitProposal" class="btn btn-primary">📤 送出推薦菜單提案（${state.seat}號）</button>
      </div>

      <div class="card">
        <div class="card-title">
          <span>📋 我的推薦審核進度</span>
          <span class="badge mono">${myProps.length} 筆</span>
        </div>
        ${myProps.length ? myProps.map((p) => `
          <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <span class="badge badge-info">${p.type === "edit" ? "建議修改" : "推薦新店"}</span>
                <strong style="margin-left:6px;">${S.escapeHtml(p.restaurantName)}</strong>
                <span class="muted mono" style="font-size:12px;margin-left:6px;">${S.escapeHtml(p.createdAt)}</span>
              </div>
              ${statusBadge(p.status)}
            </div>
            ${p.adminReply ? `<div style="font-size:12.5px;color:var(--ink-2);">負責人回覆：${S.escapeHtml(p.adminReply)}</div>` : ""}
          </div>`).join("") : `<div class="empty-state">你目前還沒有送出過推薦菜單</div>`}
      </div>`;
  }

  /* ===== 頁面 5：歷代排行榜（定了幾天）與餐點評分 ===== */
  function renderRankingsPage(db) {
    const sub = state.rankingSubtab;
    let bodyHtml = "";

    if (sub === "days") {
      const rankings = S.computeDaysOrderedRankings(db.orders, db.restaurants.map((r) => r.name));
      bodyHtml = `
        <div class="tablet-grid-2">
          <div class="card">
            <div class="card-title">🏆 熱門餐點排行（單位：定了幾天）</div>
            <div class="card-sub">統計實際訂購天數，同天不重複灌水，亦不混入餐廳名稱。</div>
            ${rankings.dishes.length ? rankings.dishes.slice(0, 12).map((d, idx) => `
              <div class="rank-row">
                <div class="rank-name"><span class="mono muted" style="margin-right:6px;">#${idx + 1}</span>${S.escapeHtml(d.name)}</div>
                <span class="rank-metric mono">${d.days} 天</span>
              </div>`).join("") : `<div class="empty-state">尚無訂餐排行資料</div>`}
          </div>

          <div class="card">
            <div class="card-title">🏪 人氣餐廳排行（單位：定了幾天）</div>
            <div class="card-sub">統計全班各餐廳實際開團訂購天數。</div>
            ${rankings.restaurants.length ? rankings.restaurants.slice(0, 12).map((r, idx) => `
              <div class="rank-row">
                <div class="rank-name"><span class="mono muted" style="margin-right:6px;">#${idx + 1}</span>${S.escapeHtml(r.name)}</div>
                <span class="rank-metric mono">${r.days} 天</span>
              </div>`).join("") : `<div class="empty-state">尚無餐廳排行資料</div>`}
          </div>
        </div>`;
    } else {
      const ratings = [...db.ratings].sort((a, b) => String(b.date).localeCompare(String(a.date)));
      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>⭐ 班級餐點評分牆</span>
            <button type="button" id="btnOpenNewRatingModal" class="btn btn-primary btn-sm">＋ 寫下餐點評分</button>
          </div>
          ${ratings.length ? ratings.map((r) => `
            <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:4px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <strong>${S.escapeHtml(r.itemName)}</strong>
                  <span class="badge" style="margin-left:5px;">${S.escapeHtml(r.restaurantName)}</span>
                </div>
                <span class="badge badge-info">★ ${S.safeInt(r.stars, 5)} / 5</span>
              </div>
              <div style="font-size:13px;color:var(--ink-2);">${S.escapeHtml(r.comment || "（未填寫心得）")}</div>
              <div style="font-size:11.5px;color:var(--muted);">${S.escapeHtml(r.seat)}號 · ${S.escapeHtml(r.date)}</div>
            </div>`).join("") : `<div class="empty-state">目前還沒有任何餐點評分</div>`}
        </div>`;
    }

    return `
      <div class="subtab-bar">
        <button type="button" class="subtab-btn ${sub === "days" ? "active" : ""}" data-rank-sub="days">🏆 歷代排行榜（定了幾天）</button>
        <button type="button" class="subtab-btn ${sub === "ratings" ? "active" : ""}" data-rank-sub="ratings">⭐ 餐點評分牆</button>
      </div>
      ${bodyHtml}`;
  }

  /* ===== 頁面 6：許願池 ===== */
  function renderWishesPage(db) {
    const wishes = [...db.wishes].sort((a, b) => S.safeInt(b.votes) - S.safeInt(a.votes));
    return `
      <div class="card">
        <div class="card-title">🌠 班級午餐許願池</div>
        <div class="card-sub">想吃什麼新店或特別餐盒？留言並為喜歡的願望按讚附議！</div>
        <div style="display:flex;gap:8px;margin-bottom:14px;">
          <input type="text" id="wishTextInput" class="input" placeholder="輸入你想吃的餐廳或餐點..." />
          <button type="button" id="btnAddWish" class="btn btn-primary" style="flex:0 0 auto;">許願</button>
        </div>
        ${wishes.length ? wishes.map((w) => `
          <div class="schedule-row">
            <div>
              <div style="font-weight:600;">${S.escapeHtml(w.text)}</div>
              <div style="font-size:11.5px;color:var(--muted);">${S.escapeHtml(w.seat)}號 · ${S.escapeHtml(w.createdAt)}</div>
            </div>
            <button type="button" class="btn btn-sm" data-vote-wish="${S.escapeHtml(w.id)}">👍 ${S.safeInt(w.votes)}</button>
          </div>`).join("") : `<div class="empty-state">許願池目前是空的，搶先許下第一個願望吧！</div>`}
      </div>`;
  }

  /* ===== 頁面 7：提醒（06:00~11:00 自訂）與四款風格設定 ===== */
  function renderPrefsPage(db) {
    const pref = S.getNotifyPreference();
    const ctx = getTodayContext(db);
    const perm = "Notification" in window ? Notification.permission : "unsupported";
    const permLabel = perm === "granted" ? "已允許通知" : (perm === "denied" ? "已被瀏覽器封鎖" : (perm === "unsupported" ? "此裝置不支援" : "尚未授權"));
    const curTheme = S.getStyleTheme();
    const curBg = S.getBgPreset();

    return `
      <div class="card">
        <div class="card-title">
          <span>🔔 可調整式未訂餐提醒（App 專用）</span>
          <span class="badge ${perm === "granted" ? "badge-ok" : "badge-warn"}">${permLabel}</span>
        </div>
        <div class="card-sub">
          僅在後台開啟「今日發送通知」且尚未訂餐時才提醒，並會於通知中顯示今日餐廳名稱（目前今日後台開關：<strong>${ctx.sched ? (ctx.sched.allowNotify ? "🔔 開啟" : "🔕 關閉") : "未排程"}</strong>）。
        </div>

        <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--surface-soft);margin-bottom:10px;cursor:pointer;">
          <input type="checkbox" id="notifyEnabledCheck" ${pref.enabled ? "checked" : ""} />
          <span style="font-size:13.5px;font-weight:600;">開啟未訂餐通知提醒</span>
        </label>

        <div class="tablet-grid-2">
          <div class="field">
            <label for="notifyTimeInput">自訂提醒時間（限 06:00 ～ 11:00，預設 10:05）</label>
            <input type="time" id="notifyTimeInput" class="input mono" min="06:00" max="11:00" value="${S.escapeHtml(pref.time)}" />
          </div>
          <div class="field">
            <label>權限授權與測試</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="btnReqNotifyPerm" class="btn btn-sm">🔑 授權通知權限</button>
              <button type="button" id="btnTestNotify" class="btn btn-primary btn-sm">📨 發送測試通知</button>
            </div>
          </div>
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px;">
          提示：iPhone / iPad 需先透過 Safari「加入主畫面」安裝為桌面 App 並允許通知，提醒才會正常跳出。
        </div>
      </div>

      <div class="card">
        <div class="card-title">🎨 介面風格主題（預設：極簡精品風）</div>
        <div class="tablet-grid-2">
          ${S.STYLE_THEMES.map((t) => `
            <button type="button" class="schedule-row" data-order-theme="${t.id}"
              style="text-align:left;${curTheme === t.id ? "border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft);" : ""}">
              <div>
                <div style="font-weight:700;">${S.escapeHtml(t.name)} ${curTheme === t.id ? "✓" : ""}</div>
                <div style="font-size:12px;color:var(--muted);">${S.escapeHtml(t.desc)}</div>
              </div>
            </button>`).join("")}
        </div>
        <div style="margin-top:14px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px;">背景紋理</div>
          <div class="pill-bar">
            ${S.BG_PRESETS.map((b) => `<button type="button" class="pill ${curBg === b.id ? "active" : ""}" data-order-bg="${b.id}">${S.escapeHtml(b.name)}</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">版本更新紀錄（v2.0.0 ～ v3.1.0）</div>
        ${S.CHANGELOG.map((log) => `
          <div style="padding:10px 0;border-bottom:1px solid var(--line);">
            <div style="font-weight:700;">${S.escapeHtml(log.version)} <span class="muted" style="font-size:12px;font-weight:400;">(${S.escapeHtml(log.date)})</span></div>
            <ul style="margin:6px 0 0;padding-left:18px;font-size:13px;color:var(--ink-2);">
              ${log.highlights.map((h) => `<li style="margin-bottom:4px;">${S.escapeHtml(h)}</li>`).join("")}
            </ul>
          </div>`).join("")}
      </div>`;
  }

  /* ===== 彈窗：客製化選購、購物車確認、餐點評分 ===== */
  function openItemCustomizeModal(item) {
    const opts = Array.isArray(item.options) ? item.options : [];
    openModal(`${item.name}（$${S.safeInt(item.price)}）`, `
      ${opts.length ? `
        <div class="field">
          <label>客製化選項（可複選）</label>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${opts.map((opt) => `
              <label class="pill" style="cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
                <input type="checkbox" class="cust-opt-chk" value="${S.escapeHtml(opt)}" />
                <span>${S.escapeHtml(opt)}</span>
              </label>`).join("")}
          </div>
        </div>` : ""}
      <div class="tablet-grid-2">
        <div class="field">
          <label for="custQtyInput">數量</label>
          <input type="number" id="custQtyInput" class="input mono" min="1" max="10" value="1" />
        </div>
        <div class="field">
          <label for="custNoteInput">額外備註（選填）</label>
          <input type="text" id="custNoteInput" class="input" placeholder="例如：醬汁分開" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
        <button type="button" class="btn" onclick="document.getElementById('btnCloseOrderModal').click()">取消</button>
        <button type="button" id="btnConfirmAddCart" class="btn btn-primary">加入購物車</button>
      </div>
    `, (body) => {
      body.querySelector("#btnConfirmAddCart").onclick = () => {
        const chosen = Array.from(body.querySelectorAll(".cust-opt-chk:checked")).map((c) => c.value);
        const qty = Math.max(1, Math.min(10, S.safeInt(body.querySelector("#custQtyInput").value, 1)));
        const note = body.querySelector("#custNoteInput").value.trim();
        state.cart.push({
          uid: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          price: S.safeInt(item.price, 0),
          qty,
          options: chosen,
          note
        });
        closeModal();
        S.showToast(`已加入：${item.name} ×${qty}`);
        renderAll();
      };
    });
  }

  function openRatingModal(db, presetRest = "", presetDish = "") {
    openModal("⭐ 餐點評分", `
      <div class="field">
        <label for="rateRestSelect">餐廳名稱</label>
        <select id="rateRestSelect" class="select">
          ${db.restaurants.map((r) => `<option value="${S.escapeHtml(r.name)}" ${r.name === presetRest ? "selected" : ""}>${S.escapeHtml(r.name)}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="rateDishInput">餐點名稱</label>
        <input id="rateDishInput" class="input" value="${S.escapeHtml(presetDish)}" placeholder="例如：香酥雞腿飯" />
      </div>
      <div class="field">
        <label for="rateStarsSelect">評分星等</label>
        <select id="rateStarsSelect" class="select">
          <option value="5">★★★★★ 5 分（必點推薦）</option>
          <option value="4">★★★★☆ 4 分（很好吃）</option>
          <option value="3">★★★☆☆ 3 分（普通可吃）</option>
          <option value="2">★★☆☆☆ 2 分（不太合胃口）</option>
          <option value="1">★☆☆☆☆ 1 分（踩雷筆記）</option>
        </select>
      </div>
      <div class="field">
        <label for="rateCommentInput">簡短心得</label>
        <input id="rateCommentInput" class="input" placeholder="例如：雞腿很酥、份量剛好" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn" onclick="document.getElementById('btnCloseOrderModal').click()">取消</button>
        <button type="button" id="btnSaveRatingModal" class="btn btn-primary">送出評分</button>
      </div>
    `, (body) => {
      body.querySelector("#btnSaveRatingModal").onclick = () => {
        const restaurantName = body.querySelector("#rateRestSelect").value;
        const itemName = body.querySelector("#rateDishInput").value.trim();
        const stars = S.safeInt(body.querySelector("#rateStarsSelect").value, 5);
        const comment = body.querySelector("#rateCommentInput").value.trim();
        if (!itemName) return S.showToast("請輸入餐點名稱");
        db.ratings.push({
          id: `r_${Date.now()}`,
          date: getTodayStr(),
          seat: state.seat,
          restaurantName,
          itemName,
          stars,
          comment
        });
        saveDb(db);
        closeModal();
        S.showToast("已儲存餐點評分");
        renderAll();
      };
    });
  }

  function submitCurrentCart(db) {
    const ctx = getTodayContext(db);
    if (!ctx.isOpen || !ctx.rest) return S.showToast("目前未開放點餐");
    if (!state.cart.length) return S.showToast("購物車是空的");
    const { amount } = getCartTotals();
    db.orders.push({
      id: `ord_${Date.now()}_${state.seat}`,
      date: ctx.today,
      seat: state.seat,
      studentName: `${state.seat}號`,
      restaurantId: ctx.rest.id,
      restaurantName: ctx.rest.name,
      items: state.cart.map((c) => ({ name: c.name, price: c.price, qty: c.qty, options: c.options || [], note: c.note || "" })),
      originalTotal: amount,
      total: amount,
      paid: 0,
      status: "active",
      isAdjustment: false,
      modifiedReason: "",
      createdAt: `${ctx.today} ${S.getNowHHMM()}`
    });
    saveDb(db);
    state.cart = [];
    closeModal();
    S.showToast(`✅ ${state.seat}號 點餐成功！金額 $${amount}`);
    renderAll();
  }

  function bindCartActions(rootEl, db) {
    rootEl.querySelectorAll("[data-cart-inc]").forEach((btn) => {
      btn.onclick = () => {
        const it = state.cart.find((c) => c.uid === btn.getAttribute("data-cart-inc"));
        if (it) { it.qty = Math.min(10, S.safeInt(it.qty, 1) + 1); renderAll(); }
      };
    });
    rootEl.querySelectorAll("[data-cart-dec]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute("data-cart-dec");
        const it = state.cart.find((c) => c.uid === uid);
        if (!it) return;
        if (it.qty <= 1) state.cart = state.cart.filter((c) => c.uid !== uid);
        else it.qty -= 1;
        renderAll();
      };
    });
    rootEl.querySelectorAll("[data-cart-del]").forEach((btn) => {
      btn.onclick = () => {
        const uid = btn.getAttribute("data-cart-del");
        state.cart = state.cart.filter((c) => c.uid !== uid);
        renderAll();
      };
    });
    const clr = rootEl.querySelector("[data-cart-clear]");
    if (clr) clr.onclick = () => { state.cart = []; closeModal(); renderAll(); };
    const sub = rootEl.querySelector("[data-cart-submit]");
    if (sub) sub.onclick = () => submitCurrentCart(db);
  }

  /* ===== 渲染並保留搜尋框輸入焦點 ===== */
  function renderPreserveFocus() {
    const active = document.activeElement;
    const id = active?.id || "";
    const pos = typeof active?.selectionStart === "number" ? active.selectionStart : null;
    renderAll();
    if (id) {
      const nextEl = document.getElementById(id);
      if (nextEl) {
        nextEl.focus();
        if (pos !== null && typeof nextEl.setSelectionRange === "function") {
          nextEl.setSelectionRange(pos, pos);
        }
      }
    }
  }

  /* ===== 主畫面事件綁定 ===== */
  function bindMainEvents(db) {
    const main = document.getElementById("orderMainView");
    const ctx = getTodayContext(db);

    main.querySelectorAll("[data-jump-order]").forEach((btn) => {
      btn.onclick = () => { state.activePage = btn.getAttribute("data-jump-order"); renderAll(); };
    });

    // 今日點餐事件
    const todaySearch = main.querySelector("#todayMenuSearch");
    if (todaySearch) todaySearch.oninput = () => { state.todaySearch = todaySearch.value; renderPreserveFocus(); };

    ["#btnClearTodaySearch", "#btnClearTodaySearchInline"].forEach((sel) => {
      const el = main.querySelector(sel);
      if (el) el.onclick = () => { state.todaySearch = ""; renderAll(); };
    });
    const resetToday = main.querySelector("#btnResetTodayFilter");
    if (resetToday) resetToday.onclick = () => { state.todaySearch = ""; state.todayCategory = "ALL"; renderAll(); };

    main.querySelectorAll("[data-today-cat]").forEach((btn) => {
      btn.onclick = () => { state.todayCategory = btn.getAttribute("data-today-cat"); renderAll(); };
    });

    main.querySelectorAll("[data-pick-item]").forEach((btn) => {
      btn.onclick = () => {
        const itemId = btn.getAttribute("data-pick-item");
        let found = null;
        (ctx.rest?.categories || []).forEach((c) => {
          (c.items || []).forEach((it) => { if (it.id === itemId) found = it; });
        });
        if (found) openItemCustomizeModal(found);
      };
    });

    main.querySelectorAll("[data-cancel-my-order]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-cancel-my-order");
        const ord = db.orders.find((o) => o.id === id);
        if (!ord || !confirm("確定取消這筆今日訂單並重新點餐嗎？")) return;
        ord.status = "void";
        ord.modifiedReason = "學生自行取消重訂";
        saveDb(db);
        S.showToast("已取消該筆訂單");
        renderAll();
      };
    });

    bindCartActions(main, db);

    // 菜單總覽事件
    const ovSearch = main.querySelector("#overviewMenuSearch");
    if (ovSearch) ovSearch.oninput = () => { state.menuOverviewSearch = ovSearch.value; renderPreserveFocus(); };
    ["#btnClearOverviewSearch", "#btnResetOverviewSearch"].forEach((sel) => {
      const el = main.querySelector(sel);
      if (el) el.onclick = () => { state.menuOverviewSearch = ""; renderAll(); };
    });
    main.querySelectorAll("[data-ov-rest]").forEach((btn) => {
      btn.onclick = () => { state.menuOverviewRestId = btn.getAttribute("data-ov-rest"); renderAll(); };
    });

    // 個人歷史紀錄與圖表事件
    if (state.activePage === "history") {
      const allMyValid = db.orders.filter((o) => S.safeInt(o.seat) === state.seat && o.status !== "void" && !o.isAdjustment);
      const pieMap = new Map();
      allMyValid.forEach((o) => {
        if (state.historyRestFilter !== "ALL" && o.restaurantName !== state.historyRestFilter) return;
        const rn = o.restaurantName || "未命名";
        pieMap.set(rn, (pieMap.get(rn) || 0) + 1);
      });
      const pieItems = Array.from(pieMap.entries()).map(([label, value]) => ({ label, value }));
      S.renderPieChartWithLegend("historyPieChart", "historyPieLegend", pieItems, state.hiddenPieLabels);

      const filteredValid = allMyValid.filter((o) => state.historyRestFilter === "ALL" || o.restaurantName === state.historyRestFilter);
      const trend = S.buildSpendingTrendSeries(filteredValid, state.trendRange);
      S.renderTrendLineSvg("historyTrendChart", trend.points);
    }

    const histRestSel = main.querySelector("#historyRestSelect");
    if (histRestSel) histRestSel.onchange = () => { state.historyRestFilter = histRestSel.value; renderAll(); };

    const histSearch = main.querySelector("#historySearchInput");
    if (histSearch) histSearch.oninput = () => { state.historySearch = histSearch.value; renderPreserveFocus(); };

    const btnClrHistSearch = main.querySelector("#btnClearHistorySearch");
    if (btnClrHistSearch) btnClrHistSearch.onclick = () => { state.historySearch = ""; renderAll(); };

    ["#btnClearAllHistoryFilters", "#btnResetHistoryEmpty"].forEach((sel) => {
      const el = main.querySelector(sel);
      if (el) el.onclick = () => {
        state.historyRestFilter = "ALL";
        state.historySearch = "";
        state.historyStatusFilter = "all";
        state.hiddenPieLabels.clear();
        renderAll();
      };
    });

    main.querySelectorAll("[data-hist-status]").forEach((btn) => {
      btn.onclick = () => { state.historyStatusFilter = btn.getAttribute("data-hist-status"); renderAll(); };
    });
    main.querySelectorAll("[data-trend-range]").forEach((btn) => {
      btn.onclick = () => { state.trendRange = btn.getAttribute("data-trend-range"); renderAll(); };
    });
    main.querySelectorAll("[data-quick-rate]").forEach((btn) => {
      btn.onclick = () => {
        const [rn, dn] = btn.getAttribute("data-quick-rate").split("||");
        openRatingModal(db, rn, dn);
      };
    });

    // 推薦餐廳菜單事件
    main.querySelectorAll("[data-prop-mode]").forEach((btn) => {
      btn.onclick = () => {
        state.proposeMode = btn.getAttribute("data-prop-mode");
        if (state.proposeMode === "new") {
          state.proposeTargetRestId = "";
          state.proposeRestName = "";
          state.proposePhone = "";
          state.proposeRows = [{ category: "主餐", name: "", price: "", options: "不辣、微辣、飯少" }];
        }
        renderAll();
      };
    });

    const propTargetSel = main.querySelector("#propTargetRestSelect");
    if (propTargetSel) {
      propTargetSel.onchange = () => {
        state.proposeTargetRestId = propTargetSel.value;
        const target = db.restaurants.find((r) => r.id === state.proposeTargetRestId);
        if (target) {
          state.proposeRestName = target.name;
          state.proposePhone = target.phone || "";
          const rows = [];
          (target.categories || []).forEach((c) => {
            (c.items || []).forEach((it) => {
              rows.push({ category: c.name, name: it.name, price: String(S.safeInt(it.price)), options: (it.options || []).join("、") });
            });
          });
          state.proposeRows = rows.length ? rows : [{ category: "主餐", name: "", price: "", options: "" }];
        }
        renderAll();
      };
    }

    const bindInputState = (id, key) => {
      const el = main.querySelector(id);
      if (el) el.oninput = () => { state[key] = el.value; };
    };
    bindInputState("#propRestNameInput", "proposeRestName");
    bindInputState("#propPhoneInput", "proposePhone");
    bindInputState("#propNoteInput", "proposeNote");

    main.querySelectorAll(".prop-row-field").forEach((inp) => {
      inp.oninput = () => {
        const idx = Number(inp.getAttribute("data-ridx"));
        const f = inp.getAttribute("data-field");
        if (state.proposeRows[idx]) state.proposeRows[idx][f] = inp.value;
      };
    });

    const btnAddRow = main.querySelector("#btnAddProposeRow");
    if (btnAddRow) {
      btnAddRow.onclick = () => {
        state.proposeRows.push({ category: "主餐", name: "", price: "", options: "" });
        renderAll();
      };
    }

    main.querySelectorAll("[data-del-propose-row]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.getAttribute("data-del-propose-row"));
        if (state.proposeRows.length > 1) {
          state.proposeRows.splice(idx, 1);
          renderAll();
        }
      };
    });

    const btnSubmitProp = main.querySelector("#btnSubmitProposal");
    if (btnSubmitProp) {
      btnSubmitProp.onclick = () => {
        const rName = state.proposeRestName.trim();
        if (!rName) return S.showToast("請輸入餐廳名稱");
        const catMap = new Map();
        for (const row of state.proposeRows) {
          const name = String(row.name || "").trim();
          const price = Number(row.price);
          if (!name) return S.showToast("請補齊所有品項名稱（或刪除空白列）");
          if (!Number.isFinite(price) || price < 0) return S.showToast(`「${name}」價格不可空白或為負數`);
          const cat = String(row.category || "主餐").trim() || "主餐";
          const opts = String(row.options || "").split(/[、,，/]/).map((x) => x.trim()).filter(Boolean);
          if (!catMap.has(cat)) catMap.set(cat, []);
          catMap.get(cat).push({ name, price: Math.round(price), options: opts });
        }
        db.proposals.push({
          id: `prop_${Date.now()}`,
          type: state.proposeMode,
          targetRestaurantId: state.proposeTargetRestId,
          restaurantName: rName,
          phone: state.proposePhone.trim(),
          proposerSeat: state.seat,
          note: state.proposeNote.trim(),
          categories: Array.from(catMap.entries()).map(([name, items]) => ({ name, items })),
          status: "pending",
          adminReply: "",
          createdAt: getTodayStr()
        });
        saveDb(db);
        state.proposeRestName = "";
        state.proposePhone = "";
        state.proposeNote = "";
        state.proposeRows = [{ category: "主餐", name: "", price: "", options: "不辣、微辣、飯少" }];
        S.showToast("已送出推薦菜單，負責人審核中！");
        renderAll();
      };
    }

    // 排行榜與評分事件
    main.querySelectorAll("[data-rank-sub]").forEach((btn) => {
      btn.onclick = () => { state.rankingSubtab = btn.getAttribute("data-rank-sub"); renderAll(); };
    });
    const btnNewRate = main.querySelector("#btnOpenNewRatingModal");
    if (btnNewRate) btnNewRate.onclick = () => openRatingModal(db);

    // 許願池事件
    const btnAddWish = main.querySelector("#btnAddWish");
    if (btnAddWish) {
      btnAddWish.onclick = () => {
        const text = main.querySelector("#wishTextInput").value.trim();
        if (!text) return S.showToast("請輸入許願內容");
        db.wishes.unshift({ id: `w_${Date.now()}`, seat: state.seat, text, votes: 1, createdAt: getTodayStr() });
        saveDb(db);
        S.showToast("已投進許願池！");
        renderAll();
      };
    }
    main.querySelectorAll("[data-vote-wish]").forEach((btn) => {
      btn.onclick = () => {
        const w = db.wishes.find((x) => x.id === btn.getAttribute("data-vote-wish"));
        if (!w) return;
        w.votes = S.safeInt(w.votes, 0) + 1;
        saveDb(db);
        S.showToast("已附議這個願望！");
        renderAll();
      };
    });

    // 提醒與風格設定事件
    const notifyChk = main.querySelector("#notifyEnabledCheck");
    if (notifyChk) {
      notifyChk.onchange = () => {
        S.saveNotifyPreference({ enabled: notifyChk.checked });
        S.showToast(notifyChk.checked ? "已開啟未訂餐通知提醒" : "已關閉未訂餐提醒");
      };
    }
    const notifyTime = main.querySelector("#notifyTimeInput");
    if (notifyTime) {
      notifyTime.onchange = () => {
        const clamped = S.clampNotifyTime(notifyTime.value);
        notifyTime.value = clamped;
        S.saveNotifyPreference({ time: clamped });
        S.showToast(`已設定每日提醒時間為 ${clamped}（限定 06:00~11:00）`);
      };
    }
    const btnReqPerm = main.querySelector("#btnReqNotifyPerm");
    if (btnReqPerm) {
      btnReqPerm.onclick = async () => {
        const res = await S.requestNotificationPermission();
        S.showToast(res.permission === "granted" ? "已成功開啟通知權限！" : `目前權限狀態：${res.permission}`);
        renderAll();
      };
    }
    const btnTestNotify = main.querySelector("#btnTestNotify");
    if (btnTestNotify) {
      btnTestNotify.onclick = async () => {
        const res = await S.requestNotificationPermission();
        if (res.permission !== "granted") return S.showToast("請先允許瀏覽器通知權限");
        const restName = ctx.rest?.name || "青虎食堂（範例）";
        const ok = await S.sendLocalLunchNotification({
          title: "🍱 217 午餐提醒（測試通知）",
          body: `今日餐廳：【${restName}】｜記得在 ${db.settings.cutoffTime} 前完成點餐！`,
          tag: "lunch217-test"
        });
        S.showToast(ok ? "已發送測試通知" : "此環境無法顯示系統通知");
      };
    }

    main.querySelectorAll("[data-order-theme]").forEach((btn) => {
      btn.onclick = () => {
        S.applyVisualPreferences(btn.getAttribute("data-order-theme"), null);
        S.showToast("已套用介面風格");
        renderAll();
      };
    });
    main.querySelectorAll("[data-order-bg]").forEach((btn) => {
      btn.onclick = () => {
        S.applyVisualPreferences(null, btn.getAttribute("data-order-bg"));
        S.showToast("已切換背景紋理");
        renderAll();
      };
    });
  }

  /* ===== 背景定期檢查未訂餐通知 ===== */
  function runReminderCheck() {
    const db = loadDb();
    const ctx = getTodayContext(db);
    S.evaluateAndFireLunchReminder({
      dateStr: ctx.today,
      restaurantName: ctx.rest?.name || "",
      adminAllowNotify: Boolean(ctx.sched?.allowNotify),
      isOrderingOpen: ctx.isOpen,
      cutoffTime: db.settings.cutoffTime || "11:00",
      hasValidOrderToday: ctx.myTodayOrders.length > 0
    });
  }

  /* ===== 主渲染入口 ===== */
  function renderAll() {
    const db = loadDb();
    renderNavigation(db);
    const main = document.getElementById("orderMainView");

    switch (state.activePage) {
      case "today": main.innerHTML = renderTodayPage(db); break;
      case "menus": main.innerHTML = renderMenusOverviewPage(db); break;
      case "history": main.innerHTML = renderHistoryPage(db); break;
      case "propose": main.innerHTML = renderProposePage(db); break;
      case "rankings": main.innerHTML = renderRankingsPage(db); break;
      case "wishes": main.innerHTML = renderWishesPage(db); break;
      case "prefs": main.innerHTML = renderPrefsPage(db); break;
      default: main.innerHTML = renderTodayPage(db);
    }
    bindMainEvents(db);
  }

  /* ===== 初始化 ===== */
  function init() {
    S.registerServiceWorker();
    S.applyVisualPreferences();

    const savedSeat = S.safeInt(localStorage.getItem(SEAT_KEY), 3);
    state.seat = savedSeat >= 1 && savedSeat <= 45 ? savedSeat : 3;

    document.getElementById("orderVersionBadge").textContent = `v${S.APP_VERSION}`;
    const seatSel = document.getElementById("seatSelector");
    seatSel.innerHTML = Array.from({ length: 40 }, (_, i) => {
      const n = i + 1;
      return `<option value="${n}" ${n === state.seat ? "selected" : ""}>${n}號</option>`;
    }).join("");
    seatSel.onchange = () => {
      state.seat = S.safeInt(seatSel.value, 3);
      localStorage.setItem(SEAT_KEY, String(state.seat));
      state.cart = [];
      S.showToast(`已切換為 ${state.seat}號`);
      renderAll();
    };

    document.getElementById("btnOpenOrderDrawer").onclick = openDrawer;
    document.getElementById("btnCloseOrderDrawer").onclick = closeDrawer;
    document.getElementById("orderDrawerBackdrop").onclick = closeDrawer;
    document.getElementById("btnCloseOrderModal").onclick = closeModal;
    document.getElementById("orderModalBackdrop").onclick = (e) => {
      if (e.target === e.currentTarget) closeModal();
    };

    document.getElementById("btnQuickNotifyHeader").onclick = () => {
      state.activePage = "prefs";
      renderAll();
    };

    document.getElementById("btnOpenMobileCart").onclick = () => {
      const db = loadDb();
      const ctx = getTodayContext(db);
      openModal(`🛒 已選餐點（${state.seat}號）`, renderCartContentHtml(ctx), (body) => {
        bindCartActions(body, db);
      });
    };

    window.addEventListener("storage", (e) => {
      if (e.key === DB_KEY) renderAll();
    });

    renderAll();
    runReminderCheck();
    setInterval(runReminderCheck, 30000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
