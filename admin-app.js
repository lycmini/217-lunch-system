(function () {
  "use strict";

  const S = window.Lunch217Shared;
  if (!S) return;

  const DB_KEY = "lunch217_v31_db";

  const NAV_ITEMS = [
    { id: "dashboard", label: "系統主控台", icon: "🛡️" },
    { id: "schedule", label: "排程與時間設定", icon: "📅" },
    { id: "orders", label: "訂單即時看板", icon: "📋" },
    { id: "reports", label: "統計報表與合併總表", icon: "📊" },
    { id: "crisis", label: "危機處理：啟動備案機制", icon: "✳️" },
    { id: "proposals", label: "推薦菜單接收站", icon: "📥", showPendingBadge: true },
    { id: "menus", label: "餐廳與菜單管理", icon: "🍱" },
    { id: "settings", label: "風格與系統設定", icon: "⚙️" }
  ];

  const state = {
    workDate: S.formatDateStr(new Date()),
    activePage: "dashboard",
    subtabs: {
      schedule: "single",   // single | weekly | overview
      orders: "board",      // board | billing | diff
      reports: "summary"    // summary | ranking | ledger
    },
    billingFilter: "all",   // all | unpaid | refund | settled
    orderSearch: "",
    summaryMode: "compact", // compact | detail
    proposalFilter: "pending",
    weeklyDraft: null
  };

  /* ===== 統一資料庫層（前後台共用 lunch217_v31_db） ===== */
  function createDefaultSeedDb() {
    const today = S.formatDateStr(new Date());
    const d1 = S.addDays(today, -1);
    const d2 = S.addDays(today, -2);
    const d3 = S.addDays(today, 1);

    return {
      settings: {
        className: "217",
        openTime: "07:00",
        cutoffTime: "11:00",
        crisisLocked: false,
        crisisNote: ""
      },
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
        },
        {
          id: "rest_bento88",
          name: "八八自助便當（備案）",
          phone: "03-531-0088",
          categories: [
            {
              name: "快速餐盒",
              items: [
                { id: "b8_1", name: "招牌控肉便當", price: 85, available: true, options: ["飯少", "加辣菜脯"] },
                { id: "b8_2", name: "酥炸雞排便當", price: 90, available: true, options: ["切", "不切", "微辣"] }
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
          id: "ord_seed_1",
          date: today,
          seat: 3,
          studentName: "3號",
          restaurantId: "rest_qinghu",
          restaurantName: "青虎食堂",
          items: [
            { name: "香酥雞腿飯", price: 105, qty: 1, options: ["微辣"], note: "" },
            { name: "古早味紅茶", price: 25, qty: 1, options: ["去冰", "微糖"], note: "" }
          ],
          originalTotal: 130,
          total: 130,
          paid: 130,
          status: "active",
          isAdjustment: false,
          modifiedReason: "",
          createdAt: `${today} 08:15`
        },
        {
          id: "ord_seed_2",
          date: today,
          seat: 12,
          studentName: "12號",
          restaurantId: "rest_qinghu",
          restaurantName: "青虎食堂",
          items: [{ name: "炙燒排骨飯", price: 95, qty: 1, options: ["不辣", "飯少"], note: "" }],
          originalTotal: 110,
          total: 95,
          paid: 110,
          status: "active",
          isAdjustment: false,
          modifiedReason: "鯖魚售完改點排骨飯",
          createdAt: `${today} 08:30`
        },
        {
          id: "ord_seed_3",
          date: today,
          seat: 19,
          studentName: "19號",
          restaurantId: "rest_qinghu",
          restaurantName: "青虎食堂",
          items: [{ name: "香酥雞腿飯", price: 105, qty: 1, options: ["不辣"], note: "" }],
          originalTotal: 105,
          total: 105,
          paid: 0,
          status: "active",
          isAdjustment: false,
          modifiedReason: "",
          createdAt: `${today} 09:05`
        },
        {
          id: "ord_seed_4",
          date: d1,
          seat: 3,
          studentName: "3號",
          restaurantId: "rest_pangju",
          restaurantName: "胖焗廚房",
          items: [{ name: "奶油培根焗烤飯", price: 115, qty: 1, options: [], note: "" }],
          originalTotal: 115,
          total: 115,
          paid: 115,
          status: "active",
          isAdjustment: false,
          modifiedReason: "",
          createdAt: `${d1} 09:10`
        },
        {
          id: "ord_seed_5",
          date: d2,
          seat: 3,
          studentName: "3號",
          restaurantId: "rest_qinghu",
          restaurantName: "青虎食堂",
          items: [{ name: "香酥雞腿飯", price: 105, qty: 1, options: ["微辣"], note: "" }],
          originalTotal: 105,
          total: 105,
          paid: 105,
          status: "active",
          isAdjustment: false,
          modifiedReason: "",
          createdAt: `${d2} 09:22`
        }
      ],
      proposals: [
        {
          id: "prop_seed_1",
          type: "new",
          targetRestaurantId: "",
          restaurantName: "老街麵館",
          phone: "03-521-4455",
          proposerSeat: 8,
          note: "同學推薦這家乾麵份量夠、出餐很快",
          categories: [
            {
              name: "主食麵類",
              items: [
                { name: "古早味乾麵", price: 55, options: ["不蔥", "加辣"] },
                { name: "餛飩湯麵", price: 75, options: ["不芹菜", "加辣"] }
              ]
            }
          ],
          status: "pending",
          adminReply: "",
          createdAt: today
        }
      ],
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
      if (!raw) {
        const seed = createDefaultSeedDb();
        saveDb(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.restaurants)) {
        const seed = createDefaultSeedDb();
        saveDb(seed);
        return seed;
      }
      parsed.settings = Object.assign({ className: "217", openTime: "07:00", cutoffTime: "11:00", crisisLocked: false, crisisNote: "" }, parsed.settings || {});
      parsed.schedule = parsed.schedule || {};
      parsed.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
      parsed.proposals = Array.isArray(parsed.proposals) ? parsed.proposals : [];
      parsed.ratings = Array.isArray(parsed.ratings) ? parsed.ratings : [];
      parsed.wishes = Array.isArray(parsed.wishes) ? parsed.wishes : [];
      return parsed;
    } catch (_) {
      const seed = createDefaultSeedDb();
      saveDb(seed);
      return seed;
    }
  }

  function saveDb(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  function getOrderDiffInfo(ord) {
    const orig = S.safeInt(ord.originalTotal ?? ord.total, 0);
    const curr = ord.status === "void" ? 0 : S.safeInt(ord.total, 0);
    const paid = S.safeInt(ord.paid, 0);
    const delta = curr - paid; // > 0 需補收/未付；< 0 需退款；0 已結清
    let category = "settled";
    let badgeClass = "badge-ok";
    let label = "已結清";
    let directionText = "已平衡／免補退";

    if (delta > 0) {
      category = "unpaid";
      badgeClass = "badge-bad";
      label = paid > 0 ? `差額 $${delta}` : `未付 $${delta}`;
      directionText = paid > 0 ? `需向學生補收 $${delta}` : `尚未繳費 $${delta}`;
    } else if (delta < 0) {
      category = "refund";
      badgeClass = "badge-warn";
      label = `應退 $${Math.abs(delta)}`;
      directionText = `需退還學生 $${Math.abs(delta)}`;
    } else if (ord.status === "void") {
      label = "已作廢（已結清）";
      badgeClass = "badge";
    }

    return { orig, curr, paid, delta, category, badgeClass, label, directionText };
  }

  function getOrdersForDate(db, dateStr) {
    return db.orders
      .filter((o) => String(o.date || "").slice(0, 10) === dateStr)
      .sort((a, b) => S.safeInt(a.seat) - S.safeInt(b.seat));
  }

  function aggregateDateOrders(orders) {
    const activeOrders = orders.filter((o) => o.status !== "void" && !o.isAdjustment);
    const itemMap = new Map();
    let totalQty = 0;
    let totalAmount = 0;

    activeOrders.forEach((ord) => {
      totalAmount += S.safeInt(ord.total, 0);
      (ord.items || []).forEach((it) => {
        const name = String(it.name || "未命名品項").trim();
        const qty = Math.max(1, S.safeInt(it.qty, 1));
        const optLabel = [
          ...(Array.isArray(it.options) ? it.options : []),
          it.note ? `備註:${it.note}` : ""
        ].filter(Boolean).join(" / ") || "標準做法";

        totalQty += qty;
        if (!itemMap.has(name)) {
          itemMap.set(name, { name, qty: 0, variantMap: new Map() });
        }
        const entry = itemMap.get(name);
        entry.qty += qty;
        if (!entry.variantMap.has(optLabel)) {
          entry.variantMap.set(optLabel, { label: optLabel, qty: 0, seats: [] });
        }
        const vEntry = entry.variantMap.get(optLabel);
        vEntry.qty += qty;
        vEntry.seats.push(`${ord.seat}號${qty > 1 ? `×${qty}` : ""}`);
      });
    });

    const aggregatedItems = Array.from(itemMap.values())
      .map((e) => ({
        name: e.name,
        qty: e.qty,
        variants: Array.from(e.variantMap.values()).sort((a, b) => b.qty - a.qty)
      }))
      .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "zh-Hant"));

    return { activeOrders, aggregatedItems, totalQty, totalAmount };
  }

  /* ===== 彈窗與抽屜 ===== */
  function openModal(title, html, onReady) {
    document.getElementById("adminModalTitle").textContent = title;
    const body = document.getElementById("adminModalBody");
    body.innerHTML = html;
    document.getElementById("adminModalBackdrop").classList.add("open");
    if (typeof onReady === "function") onReady(body);
  }

  function closeModal() {
    document.getElementById("adminModalBackdrop").classList.remove("open");
  }

  function openDrawer() {
    document.getElementById("drawerBackdrop").classList.add("open");
    document.getElementById("mobileDrawer").classList.add("open");
  }

  function closeDrawer() {
    document.getElementById("drawerBackdrop").classList.remove("open");
    document.getElementById("mobileDrawer").classList.remove("open");
  }

  /* ===== 導覽列渲染 ===== */
  function renderNavigation(db) {
    const pendingCount = db.proposals.filter((p) => p.status === "pending").length;
    const html = NAV_ITEMS.map((item) => {
      const active = state.activePage === item.id ? "active" : "";
      const badge = item.showPendingBadge && pendingCount > 0
        ? `<span class="nav-badge">${pendingCount}</span>`
        : "";
      return `
        <button type="button" class="nav-item ${active}" data-nav-id="${item.id}">
          <span>${item.icon} ${S.escapeHtml(item.label)}</span>
          ${badge}
        </button>`;
    }).join("");

    document.getElementById("desktopNavList").innerHTML = html;
    document.getElementById("mobileNavList").innerHTML = html;
    document.getElementById("sidebarDateHint").textContent = `${state.workDate} (${S.formatWeekdayZh(state.workDate)})`;

    document.querySelectorAll("[data-nav-id]").forEach((btn) => {
      btn.onclick = () => {
        state.activePage = btn.getAttribute("data-nav-id");
        closeDrawer();
        renderAll();
      };
    });
  }

  /* ===== 頁面 1：系統主控台 ===== */
  function renderDashboard(db) {
    const todaySched = db.schedule[state.workDate];
    const orders = getOrdersForDate(db, state.workDate);
    const agg = aggregateDateOrders(orders);
    const pendingProps = db.proposals.filter((p) => p.status === "pending").length;

    let unpaidCount = 0;
    let unpaidSum = 0;
    let refundCount = 0;
    let refundSum = 0;
    orders.forEach((o) => {
      const d = getOrderDiffInfo(o);
      if (d.delta > 0) { unpaidCount++; unpaidSum += d.delta; }
      if (d.delta < 0) { refundCount++; refundSum += Math.abs(d.delta); }
    });

    return `
      <section class="card">
        <div class="card-title">
          <span>今日控台總覽（${S.escapeHtml(state.workDate)} ${S.formatWeekdayZh(state.workDate)}）</span>
          ${db.settings.crisisLocked ? `<span class="badge badge-bad">備案鎖定中</span>` : `<span class="badge badge-ok">系統正常開放</span>`}
        </div>
        <div class="stat-grid">
          <div class="stat-box">
            <div class="stat-label">今日排定餐廳</div>
            <div class="stat-value" style="font-size:15px;">${todaySched ? S.escapeHtml(todaySched.restaurantName) : "尚未排程"}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">有效份數 / 總額</div>
            <div class="stat-value mono">${agg.totalQty} 份 / $${agg.totalAmount}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">尚未繳清（${unpaidCount}人）</div>
            <div class="stat-value mono ${unpaidSum > 0 ? "text-bad" : "text-ok"}">$${unpaidSum}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">溢繳待退（${refundCount}人）</div>
            <div class="stat-value mono ${refundSum > 0 ? "text-warn" : ""}">$${refundSum}</div>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" data-jump="orders" data-sub="billing">💸 前往帳務與催繳</button>
          <button type="button" class="btn btn-sm" data-jump="reports" data-sub="summary">📞 開啟叫餐緊湊總表</button>
          <button type="button" class="btn btn-sm" data-jump="schedule" data-sub="weekly">📅 每週課表排程</button>
          ${pendingProps > 0 ? `<button type="button" class="btn btn-warn btn-sm" data-jump="proposals">📥 ${pendingProps} 筆推薦菜單待審核</button>` : ""}
        </div>
      </section>

      <section class="card">
        <div class="card-title">
          <span>今日通知權限狀態</span>
          ${todaySched
            ? (todaySched.allowNotify ? `<span class="badge badge-ok">🔔 今日允許發送未訂餐提醒</span>` : `<span class="badge">🔕 今日關閉提醒</span>`)
            : `<span class="badge badge-warn">未排餐廳（不發送）</span>`}
        </div>
        <div class="card-sub" style="margin-top:0;">
          後台僅決定「該日是否發送通知」，學生可於前台在 <strong>06:00～11:00</strong> 自由調整提醒時刻（預設 10:05），通知將自動帶出今日餐廳名稱。
        </div>
        ${todaySched ? `
          <button type="button" id="btnToggleTodayNotifyQuick" class="btn btn-sm">
            ${todaySched.allowNotify ? "🔕 改為今日關閉通知" : "🔔 改為今日開啟通知"}
          </button>` : `<button type="button" class="btn btn-sm" data-jump="schedule" data-sub="single">立即排定今日餐廳</button>`}
      </section>
    `;
  }

  /* ===== 頁面 2：排程與時間設定（獨立三子分頁） ===== */
  function getNextWeekMonday(baseDateStr) {
    const d = new Date(`${baseDateStr}T00:00:00`);
    const day = d.getDay(); // 0 Sun..6 Sat
    const diffToNextMon = day === 0 ? 1 : (8 - day);
    d.setDate(d.getDate() + diffToNextMon);
    return S.formatDateStr(d);
  }

  function getMondayOfWeek(baseDateStr) {
    const d = new Date(`${baseDateStr}T00:00:00`);
    const day = d.getDay();
    const diff = day === 0 ? -6 : (1 - day);
    d.setDate(d.getDate() + diff);
    return S.formatDateStr(d);
  }

  function renderSchedulePage(db) {
    const sub = state.subtabs.schedule;
    const restOpts = db.restaurants.map((r) => `<option value="${S.escapeHtml(r.id)}">${S.escapeHtml(r.name)}</option>`).join("");
    const currentSched = db.schedule[state.workDate];
    const defaultNotify = currentSched ? Boolean(currentSched.allowNotify) : S.isWeekdayDate(state.workDate);

    let bodyHtml = "";

    if (sub === "single") {
      bodyHtml = `
        <div class="tablet-grid-2">
          <div class="card">
            <div class="card-title">單日餐廳排程</div>
            <div class="card-sub">設定指定日期的餐廳，並決定這一天是否允許發送未訂餐提醒。</div>
            <div class="field">
              <label for="schedDateInput">排程日期</label>
              <input type="date" id="schedDateInput" class="input" value="${S.escapeHtml(state.workDate)}" />
            </div>
            <div class="field">
              <label for="schedRestSelect">指定餐廳</label>
              <select id="schedRestSelect" class="select">
                <option value="">— 請選擇餐廳 —</option>
                ${db.restaurants.map((r) => `<option value="${S.escapeHtml(r.id)}" ${currentSched?.restaurantId === r.id ? "selected" : ""}>${S.escapeHtml(r.name)}</option>`).join("")}
              </select>
            </div>
            <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:var(--radius-sm);border:1px solid var(--line);background:var(--surface-soft);margin-bottom:12px;cursor:pointer;">
              <input type="checkbox" id="schedAllowNotify" ${defaultNotify ? "checked" : ""} />
              <span style="font-size:13px;font-weight:600;">允許這一天發送「未訂餐通知」<span class="muted" style="font-weight:400;">（發送時間由學生於 06:00~11:00 自訂）</span></span>
            </label>
            <div style="display:flex;gap:8px;">
              <button type="button" id="btnSaveSingleSchedule" class="btn btn-primary">儲存此日排程</button>
              ${currentSched ? `<button type="button" id="btnDeleteSingleSchedule" class="btn btn-bad">移除此日排程</button>` : ""}
            </div>
          </div>

          <div class="card">
            <div class="card-title">每日點餐開放時段</div>
            <div class="card-sub">統一控制全班點餐系統開放與自動收單時間（不覆蓋學生的提醒時間）。</div>
            <div class="field">
              <label for="openTimeInput">開放點餐時間</label>
              <input type="time" id="openTimeInput" class="input" value="${S.escapeHtml(db.settings.openTime)}" />
            </div>
            <div class="field">
              <label for="cutoffTimeInput">自動截止收單時間</label>
              <input type="time" id="cutoffTimeInput" class="input" value="${S.escapeHtml(db.settings.cutoffTime)}" />
            </div>
            <button type="button" id="btnSaveTimeSettings" class="btn btn-primary">儲存時段設定</button>
          </div>
        </div>`;
    } else if (sub === "weekly") {
      const nextMon = getNextWeekMonday(state.workDate);
      const days = [0, 1, 2, 3, 4].map((offset) => {
        const dt = S.addDays(nextMon, offset);
        const existing = db.schedule[dt];
        return { offset, date: dt, weekday: S.formatWeekdayZh(dt), existing };
      });
      if (!state.weeklyDraft) {
        state.weeklyDraft = days.map((d) => ({
          restaurantId: d.existing?.restaurantId || (db.restaurants[d.offset % db.restaurants.length]?.id || ""),
          allowNotify: d.existing ? Boolean(d.existing.allowNotify) : true
        }));
      }

      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>每週課表循環排程（目標週：${nextMon} 起 週一～週五）</span>
          </div>
          <div class="card-sub">一次設定週一到週五的餐廳與通知開關，或直接一鍵複製上週排程。</div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;padding:10px 12px;border-radius:var(--radius-md);background:var(--surface-soft);border:1px solid var(--line);">
            <span style="font-size:12.5px;font-weight:600;">遇到目標日已有排程時：</span>
            <select id="weeklyConflictMode" class="select" style="width:auto;padding:5px 10px;font-size:12.5px;">
              <option value="skip">僅填入空白日（保留既有排程）</option>
              <option value="overwrite">覆蓋既有排程</option>
            </select>
            <button type="button" id="btnCopyLastWeek" class="btn btn-sm">📋 一鍵複製本週／上週排程至下週</button>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${days.map((d, idx) => `
              <div class="schedule-row" style="flex-wrap:wrap;">
                <div style="min-width:128px;">
                  <div class="mono" style="font-weight:700;font-size:13.5px;">${d.date}</div>
                  <div style="font-size:12px;color:var(--muted);">${d.weekday} ${d.existing ? `· 目前：${S.escapeHtml(d.existing.restaurantName)}` : "· 目前空白"}</div>
                </div>
                <select class="select weekly-rest-select" data-widx="${idx}" style="flex:1 1 180px;">
                  <option value="">（不排餐）</option>
                  ${db.restaurants.map((r) => `<option value="${S.escapeHtml(r.id)}" ${state.weeklyDraft[idx]?.restaurantId === r.id ? "selected" : ""}>${S.escapeHtml(r.name)}</option>`).join("")}
                </select>
                <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;cursor:pointer;">
                  <input type="checkbox" class="weekly-notify-check" data-widx="${idx}" ${state.weeklyDraft[idx]?.allowNotify ? "checked" : ""} />
                  <span>發通知</span>
                </label>
              </div>`).join("")}
          </div>

          <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btnApplyWeeklySchedule" class="btn btn-primary">✅ 套用至未來一週（週一～週五）</button>
          </div>
        </div>`;
    } else {
      const entries = Object.entries(db.schedule).sort((a, b) => a[0].localeCompare(b[0]));
      // 檢查未來 5 個上課日是否空白
      const missingWeekdays = [];
      let cursor = state.workDate;
      for (let i = 0; i < 10 && missingWeekdays.length < 5; i++) {
        if (S.isWeekdayDate(cursor) && !db.schedule[cursor]) {
          missingWeekdays.push(`${cursor} (${S.formatWeekdayZh(cursor)})`);
        }
        cursor = S.addDays(cursor, 1);
      }

      bodyHtml = `
        ${missingWeekdays.length ? `
          <div class="card" style="border-color:color-mix(in srgb, var(--warn) 35%, var(--line));background:var(--warn-bg);">
            <div style="font-size:13px;font-weight:700;color:var(--warn);">⚠️ 尚有未排定餐廳的上課日</div>
            <div style="font-size:12.5px;color:var(--ink-2);margin-top:4px;">${missingWeekdays.join("、")}</div>
          </div>` : ""}
        <div class="card">
          <div class="card-title">
            <span>已排程餐廳與通知開關總覽</span>
            <span class="badge mono">${entries.length} 天</span>
          </div>
          <div class="card-sub">點擊右側鈴鐺即可即時切換該日是否發送未訂餐通知（適合段考週、校慶或補課日微調）。</div>
          ${entries.length ? entries.map(([dt, info]) => `
            <div class="schedule-row">
              <div>
                <div style="font-weight:700;font-size:14px;">
                  <span class="mono">${S.escapeHtml(dt)}</span>
                  <span class="badge" style="margin-left:4px;">${S.formatWeekdayZh(dt)}</span>
                  <span style="margin-left:6px;">${S.escapeHtml(info.restaurantName)}</span>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" class="btn btn-xs ${info.allowNotify ? "btn-ok" : ""}" data-toggle-sched-notify="${S.escapeHtml(dt)}">
                  ${info.allowNotify ? "🔔 提醒已開" : "🔕 提醒關閉"}
                </button>
                <button type="button" class="btn btn-xs btn-bad" data-del-sched="${S.escapeHtml(dt)}">刪除</button>
              </div>
            </div>`).join("") : `<div class="empty-state">目前沒有任何已排程的日期</div>`}
        </div>`;
    }

    return `
      <div class="subtab-bar">
        <button type="button" class="subtab-btn ${sub === "single" ? "active" : ""}" data-subtab="schedule:single">單日排程與時間</button>
        <button type="button" class="subtab-btn ${sub === "weekly" ? "active" : ""}" data-subtab="schedule:weekly">每週課表循環排程</button>
        <button type="button" class="subtab-btn ${sub === "overview" ? "active" : ""}" data-subtab="schedule:overview">已排程與通知總覽</button>
      </div>
      ${bodyHtml}
    `;
  }

  /* ===== 頁面 3：訂單即時看板（看板 / 帳務催繳 / 四欄差額對帳） ===== */
  function renderOrdersPage(db) {
    const sub = state.subtabs.orders;
    const orders = getOrdersForDate(db, state.workDate);
    const todaySched = db.schedule[state.workDate];
    let bodyHtml = "";

    if (sub === "board") {
      const q = state.orderSearch.trim().toLowerCase();
      const filtered = orders.filter((o) => {
        if (!q) return true;
        const text = `${o.seat}號 ${o.studentName} ${(o.items || []).map((i) => `${i.name} ${(i.options || []).join(" ")}`).join(" ")}`.toLowerCase();
        return text.includes(q);
      });

      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>今日訂單即時看板（${S.escapeHtml(state.workDate)}）</span>
            <span class="badge mono">${filtered.length} 筆</span>
          </div>
          <div class="search-wrap" style="margin-bottom:12px;">
            <span class="search-icon">🔍</span>
            <input type="text" id="orderSearchInput" class="input" placeholder="搜尋座號、餐點或客製化..." value="${S.escapeHtml(state.orderSearch)}" />
            ${state.orderSearch ? `<button type="button" id="btnClearOrderSearch" class="search-clear">×</button>` : ""}
          </div>
          ${filtered.length ? filtered.map((o) => {
            const diff = getOrderDiffInfo(o);
            const itemText = (o.items || []).map((it) => {
              const opts = (it.options || []).length ? `（${it.options.join("、")}）` : "";
              return `${it.name}×${S.safeInt(it.qty, 1)}${opts}`;
            }).join(" ＋ ");
            return `
              <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="font-weight:700;">
                    <span class="badge mono">${S.escapeHtml(o.seat)}號</span>
                    <span style="margin-left:6px;${o.status === "void" ? "text-decoration:line-through;color:var(--muted);" : ""}">${S.escapeHtml(itemText)}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span class="mono" style="font-weight:700;">$${diff.curr}</span>
                    <span class="badge ${diff.badgeClass}">${S.escapeHtml(diff.label)}</span>
                  </div>
                </div>
                ${o.modifiedReason ? `<div style="font-size:12px;color:var(--warn);">調整紀錄：${S.escapeHtml(o.modifiedReason)}</div>` : ""}
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${diff.delta > 0 ? `<button type="button" class="btn btn-xs btn-ok" data-settle-order="${S.escapeHtml(o.id)}">✓ 標記收清 ($${diff.curr})</button>` : ""}
                  ${diff.delta < 0 ? `<button type="button" class="btn btn-xs btn-warn" data-settle-order="${S.escapeHtml(o.id)}">↩ 標記已退款 ($${Math.abs(diff.delta)})</button>` : ""}
                  <button type="button" class="btn btn-xs" data-edit-order="${S.escapeHtml(o.id)}">修改金額／已繳</button>
                  ${o.status !== "void" ? `<button type="button" class="btn btn-xs btn-bad" data-void-order="${S.escapeHtml(o.id)}">作廢此單</button>` : ""}
                </div>
              </div>`;
          }).join("") : `<div class="empty-state">查無符合條件的訂單</div>`}
        </div>`;
    } else if (sub === "billing") {
      const enriched = orders.map((o) => ({ order: o, diff: getOrderDiffInfo(o) }));
      const filtered = enriched.filter((x) => state.billingFilter === "all" || x.diff.category === state.billingFilter);
      const unpaidList = enriched.filter((x) => x.diff.delta > 0).map((x) => ({
        seat: x.order.seat,
        total: x.diff.curr,
        paid: x.diff.paid,
        diff: x.diff.delta
      }));

      const sumCollect = filtered.reduce((s, x) => s + (x.diff.delta > 0 ? x.diff.delta : 0), 0);
      const sumRefund = filtered.reduce((s, x) => s + (x.diff.delta < 0 ? Math.abs(x.diff.delta) : 0), 0);

      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>帳務篩選與催繳清單</span>
            <button type="button" id="btnCopyUnpaidList" class="btn btn-primary btn-sm" ${unpaidList.length ? "" : "disabled"}>
              📋 一鍵複製催繳名單（${unpaidList.length}人）
            </button>
          </div>
          <div class="pill-bar" style="margin-bottom:10px;">
            <button type="button" class="pill ${state.billingFilter === "all" ? "active" : ""}" data-bill-filter="all">全部 (${enriched.length})</button>
            <button type="button" class="pill ${state.billingFilter === "unpaid" ? "active" : ""}" data-bill-filter="unpaid">尚未繳清 (${unpaidList.length})</button>
            <button type="button" class="pill ${state.billingFilter === "refund" ? "active" : ""}" data-bill-filter="refund">溢繳待退 (${enriched.filter((x) => x.diff.category === "refund").length})</button>
            <button type="button" class="pill ${state.billingFilter === "settled" ? "active" : ""}" data-bill-filter="settled">已結清 (${enriched.filter((x) => x.diff.category === "settled").length})</button>
          </div>
          <div class="total-footer-bar" style="margin-top:0;margin-bottom:12px;font-size:13px;">
            <span>目前檢視：${filtered.length} 人</span>
            <span class="mono">待收合計 <strong class="text-bad">$${sumCollect}</strong> ｜ 應退合計 <strong class="text-warn">$${sumRefund}</strong></span>
          </div>
          ${filtered.length ? filtered.map(({ order: o, diff }) => `
            <div class="schedule-row">
              <div>
                <div style="font-weight:700;">
                  <span class="mono">${S.escapeHtml(o.seat)}號</span>
                  <span style="margin-left:8px;font-size:13px;color:var(--ink-2);">應付 $${diff.curr} · 已繳 $${diff.paid}</span>
                </div>
                <div style="font-size:12px;color:var(--muted);">${S.escapeHtml(diff.directionText)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="badge ${diff.badgeClass}">${S.escapeHtml(diff.label)}</span>
                ${diff.delta !== 0 ? `<button type="button" class="btn btn-xs btn-ok" data-settle-order="${S.escapeHtml(o.id)}">${diff.delta > 0 ? "收清" : "已退"}</button>` : ""}
              </div>
            </div>`).join("") : `<div class="empty-state">此篩選分類下目前沒有名單</div>`}
        </div>`;
    } else {
      const diffOrders = orders.filter((o) => {
        const d = getOrderDiffInfo(o);
        return d.orig !== d.curr || d.delta !== 0 || Boolean(o.modifiedReason) || o.status === "void";
      });

      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>改單／備案四欄差額對帳明細</span>
            <span class="badge mono">${diffOrders.length} 筆異動</span>
          </div>
          <div class="card-sub">清楚拆解每筆改單、退補或備案切換的原價、已繳、新金額與補退方向。</div>
          ${diffOrders.length ? diffOrders.map((o) => {
            const d = getOrderDiffInfo(o);
            return `
              <div class="card" style="padding:12px;margin-top:10px;background:var(--surface-soft);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <div style="font-weight:700;">${S.escapeHtml(o.seat)}號 · ${S.escapeHtml(o.restaurantName)}</div>
                  <span class="badge ${d.badgeClass}">${S.escapeHtml(d.directionText)}</span>
                </div>
                ${o.modifiedReason ? `<div style="font-size:12px;color:var(--muted);margin-top:4px;">原因：${S.escapeHtml(o.modifiedReason)}</div>` : ""}
                <div class="diff-grid">
                  <div><div class="diff-cell-label">原訂單金額</div><div class="diff-cell-val mono">$${d.orig}</div></div>
                  <div><div class="diff-cell-label">目前已繳金額</div><div class="diff-cell-val mono">$${d.paid}</div></div>
                  <div><div class="diff-cell-label">調整後新金額</div><div class="diff-cell-val mono">$${d.curr}</div></div>
                  <div><div class="diff-cell-label">差額結論</div><div class="diff-cell-val ${d.delta > 0 ? "text-bad" : (d.delta < 0 ? "text-warn" : "text-ok")}">${S.escapeHtml(d.directionText)}</div></div>
                </div>
                ${d.delta !== 0 ? `
                  <div style="margin-top:8px;text-align:right;">
                    <button type="button" class="btn btn-xs btn-ok" data-settle-order="${S.escapeHtml(o.id)}">✓ 標記差額已結清</button>
                  </div>` : ""}
              </div>`;
          }).join("") : `<div class="empty-state">今日目前沒有改單、備案或差額異動紀錄</div>`}
        </div>`;
    }

    return `
      <div class="subtab-bar">
        <button type="button" class="subtab-btn ${sub === "board" ? "active" : ""}" data-subtab="orders:board">今日訂單看板</button>
        <button type="button" class="subtab-btn ${sub === "billing" ? "active" : ""}" data-subtab="orders:billing">帳務篩選與催繳</button>
        <button type="button" class="subtab-btn ${sub === "diff" ? "active" : ""}" data-subtab="orders:diff">改單／備案差額對帳</button>
      </div>
      ${bodyHtml}
    `;
  }

  /* ===== 頁面 4：統計報表與合併總表（雙模式＋底列共幾份＋定了幾天排行） ===== */
  function renderReportsPage(db) {
    const sub = state.subtabs.reports;
    const orders = getOrdersForDate(db, state.workDate);
    const agg = aggregateDateOrders(orders);
    const restName = db.schedule[state.workDate]?.restaurantName || (agg.activeOrders[0]?.restaurantName || "今日餐廳");
    let bodyHtml = "";

    if (sub === "summary") {
      bodyHtml = `
        <div class="card">
          <div class="card-title">
            <span>叫餐合併總表（${S.escapeHtml(restName)}）</span>
            <div style="display:flex;gap:6px;">
              <button type="button" id="btnCopyStoreOrder" class="btn btn-primary btn-sm" ${agg.totalQty ? "" : "disabled"}>📋 複製給店家（含共幾份）</button>
            </div>
          </div>

          <div class="subtab-bar" style="margin-bottom:12px;">
            <button type="button" class="subtab-btn ${state.summaryMode === "compact" ? "active" : ""}" data-summary-mode="compact">⚡ 一目了然緊湊總覽（電話叫餐專用）</button>
            <button type="button" class="subtab-btn ${state.summaryMode === "detail" ? "active" : ""}" data-summary-mode="detail">📑 詳細列表（發餐核對座號）</button>
          </div>

          ${agg.aggregatedItems.length ? (
            state.summaryMode === "compact"
              ? `<div class="compact-summary-grid">
                  ${agg.aggregatedItems.map((it) => `
                    <div class="compact-summary-item">
                      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
                        <strong style="font-size:14.5px;">${S.escapeHtml(it.name)}</strong>
                        <span class="badge badge-info mono">× ${it.qty}</span>
                      </div>
                      <div style="font-size:12px;color:var(--ink-2);margin-top:5px;">
                        ${it.variants.map((v) => `${S.escapeHtml(v.label)} ×${v.qty}`).join(" ｜ ")}
                      </div>
                    </div>`).join("")}
                </div>`
              : `<div style="display:flex;flex-direction:column;gap:8px;">
                  ${agg.aggregatedItems.map((it) => `
                    <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:6px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;">
                        <strong style="font-size:14.5px;">${S.escapeHtml(it.name)}</strong>
                        <span class="badge badge-info mono">小計 ${it.qty} 份</span>
                      </div>
                      ${it.variants.map((v) => `
                        <div style="font-size:12.5px;color:var(--ink-2);padding-left:8px;border-left:2px solid var(--line-strong);">
                          <strong>${S.escapeHtml(v.label)} ×${v.qty}</strong>
                          <span class="muted"> — ${S.escapeHtml(v.seats.join("、"))}</span>
                        </div>`).join("")}
                    </div>`).join("")}
                </div>`
          ) : `<div class="empty-state">今日尚無有效訂購紀錄</div>`}

          <div class="total-footer-bar">
            <span>總計：共 <span class="mono" style="font-size:17px;">${agg.totalQty}</span> 份</span>
            <span class="mono">總金額：$${agg.totalAmount}</span>
          </div>
        </div>`;
    } else if (sub === "ranking") {
      const rankings = S.computeDaysOrderedRankings(db.orders, db.restaurants.map((r) => r.name));
      bodyHtml = `
        <div class="tablet-grid-2">
          <div class="card">
            <div class="card-title">🏆 熱門餐點排行（單位：定了幾天）</div>
            <div class="card-sub">精準統計不重複訂購天數，已排除餐廳名稱誤算。</div>
            ${rankings.dishes.length ? rankings.dishes.slice(0, 12).map((d, idx) => `
              <div class="rank-row">
                <div class="rank-name"><span class="mono muted" style="margin-right:6px;">#${idx + 1}</span>${S.escapeHtml(d.name)}</div>
                <span class="rank-metric mono">${d.days} 天</span>
              </div>`).join("") : `<div class="empty-state">尚無歷史餐點紀錄</div>`}
          </div>

          <div class="card">
            <div class="card-title">🏪 人氣餐廳排行（單位：定了幾天）</div>
            <div class="card-sub">統計各家餐廳實際開團訂餐天數。</div>
            ${rankings.restaurants.length ? rankings.restaurants.slice(0, 12).map((r, idx) => `
              <div class="rank-row">
                <div class="rank-name"><span class="mono muted" style="margin-right:6px;">#${idx + 1}</span>${S.escapeHtml(r.name)}</div>
                <span class="rank-metric mono">${r.days} 天</span>
              </div>`).join("") : `<div class="empty-state">尚無歷史餐廳紀錄</div>`}
          </div>
        </div>`;
    } else {
      let expected = 0, collected = 0, toCollect = 0, toRefund = 0, voidCount = 0;
      orders.forEach((o) => {
        if (o.status === "void") voidCount++;
        const d = getOrderDiffInfo(o);
        expected += d.curr;
        collected += d.paid;
        if (d.delta > 0) toCollect += d.delta;
        if (d.delta < 0) toRefund += Math.abs(d.delta);
      });
      bodyHtml = `
        <div class="card">
          <div class="card-title">今日帳務與退補彙整（${S.escapeHtml(state.workDate)}）</div>
          <div class="stat-grid">
            <div class="stat-box"><div class="stat-label">今日應收總額</div><div class="stat-value mono">$${expected}</div></div>
            <div class="stat-box"><div class="stat-label">目前實收現金</div><div class="stat-value mono">$${collected}</div></div>
            <div class="stat-box"><div class="stat-label">尚待補收</div><div class="stat-value mono text-bad">$${toCollect}</div></div>
            <div class="stat-box"><div class="stat-label">尚待退還</div><div class="stat-value mono text-warn">$${toRefund}</div></div>
          </div>
          <div class="total-footer-bar">
            <span>有效訂單：${agg.activeOrders.length} 筆（共 ${agg.totalQty} 份）</span>
            <span class="muted">已作廢訂單：${voidCount} 筆</span>
          </div>
        </div>`;
    }

    return `
      <div class="subtab-bar">
        <button type="button" class="subtab-btn ${sub === "summary" ? "active" : ""}" data-subtab="reports:summary">叫餐合併總表</button>
        <button type="button" class="subtab-btn ${sub === "ranking" ? "active" : ""}" data-subtab="reports:ranking">歷代排行榜（定了幾天）</button>
        <button type="button" class="subtab-btn ${sub === "ledger" ? "active" : ""}" data-subtab="reports:ledger">今日帳務彙整</button>
      </div>
      ${bodyHtml}
    `;
  }

  /* ===== 頁面 5：危機處理：啟動備案機制 ===== */
  function renderCrisisPage(db) {
    const orders = getOrdersForDate(db, state.workDate).filter((o) => o.status !== "void");
    const oldSum = orders.reduce((s, o) => s + S.safeInt(o.total, 0), 0);

    return `
      <div class="card">
        <div class="card-title">
          <span>緊急鎖定點餐與公告</span>
          <span class="badge ${db.settings.crisisLocked ? "badge-bad" : "badge-ok"}">${db.settings.crisisLocked ? "已鎖定" : "正常開放"}</span>
        </div>
        <div class="card-sub">遇到店家臨時公休或爆單時，可先鎖定前台點餐並顯示緊急通知（鎖定期間不會發送未訂餐提醒）。</div>
        <div class="field">
          <label for="crisisNoteInput">前台緊急公告文字</label>
          <input type="text" id="crisisNoteInput" class="input" placeholder="例如：原店家臨時公休，改由八八便當備案供應" value="${S.escapeHtml(db.settings.crisisNote || "")}" />
        </div>
        <button type="button" id="btnToggleCrisisLock" class="btn ${db.settings.crisisLocked ? "btn-ok" : "btn-bad"}">
          ${db.settings.crisisLocked ? "🔓 解除鎖定並恢復點餐" : "🔒 立即鎖定今日點餐"}
        </button>
      </div>

      <div class="card">
        <div class="card-title">批量切換備案餐廳與差額試算</div>
        <div class="card-sub">將今日（${S.escapeHtml(state.workDate)}）有效訂單批量轉換為指定備案餐盒，並自動保留原價供「四欄差額對帳」計算退補。</div>
        <div class="tablet-grid-2">
          <div class="field">
            <label for="crisisRestSelect">備案餐廳</label>
            <select id="crisisRestSelect" class="select">
              ${db.restaurants.map((r) => `<option value="${S.escapeHtml(r.id)}">${S.escapeHtml(r.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="crisisItemName">統一替換備案品項名稱</label>
            <input type="text" id="crisisItemName" class="input" value="備案招牌餐盒" />
          </div>
          <div class="field">
            <label for="crisisUnitPrice">備案單價 ($)</label>
            <input type="number" id="crisisUnitPrice" class="input mono" min="0" value="85" />
          </div>
          <div class="field">
            <label for="crisisReasonInput">異動備註</label>
            <input type="text" id="crisisReasonInput" class="input" value="啟動緊急備案替換" />
          </div>
        </div>
        <div id="crisisPreviewBox" class="total-footer-bar" style="font-size:13px;">
          <span>受影響訂單：${orders.length} 筆（原總額 $${oldSum}）</span>
          <span class="mono" id="crisisPreviewDelta">請調整單價試算差額</span>
        </div>
        <div style="margin-top:12px;">
          <button type="button" id="btnExecuteCrisisSwap" class="btn btn-warn" ${orders.length ? "" : "disabled"}>⚡ 確認啟動備案並同步計算差額</button>
        </div>
      </div>
    `;
  }

  /* ===== 頁面 6：推薦菜單接收站 ===== */
  function renderProposalsPage(db) {
    const list = db.proposals.filter((p) => state.proposalFilter === "all" || p.status === state.proposalFilter);
    const counts = {
      pending: db.proposals.filter((p) => p.status === "pending").length,
      approved: db.proposals.filter((p) => p.status === "approved").length,
      rejected: db.proposals.filter((p) => p.status === "rejected").length
    };

    const statusBadge = (st) => {
      if (st === "approved") return `<span class="badge badge-ok">已採納上架</span>`;
      if (st === "rejected") return `<span class="badge badge-bad">已退回</span>`;
      return `<span class="badge badge-warn">審核中</span>`;
    };

    return `
      <div class="card">
        <div class="card-title">
          <span>📥 推薦菜單接收站</span>
          <span class="badge mono">待審 ${counts.pending} 筆</span>
        </div>
        <div class="card-sub">審核同學送出的新增／修改菜單提案；核准前可直接微調品項價格與客製化選項。</div>
        <div class="pill-bar" style="margin-bottom:12px;">
          <button type="button" class="pill ${state.proposalFilter === "pending" ? "active" : ""}" data-prop-filter="pending">待審核 (${counts.pending})</button>
          <button type="button" class="pill ${state.proposalFilter === "approved" ? "active" : ""}" data-prop-filter="approved">已採納 (${counts.approved})</button>
          <button type="button" class="pill ${state.proposalFilter === "rejected" ? "active" : ""}" data-prop-filter="rejected">已退回 (${counts.rejected})</button>
          <button type="button" class="pill ${state.proposalFilter === "all" ? "active" : ""}" data-prop-filter="all">全部 (${db.proposals.length})</button>
        </div>

        ${list.length ? list.map((p) => {
          const itemCount = (p.categories || []).reduce((s, c) => s + (c.items || []).length, 0);
          return `
            <div class="schedule-row" style="flex-direction:column;align-items:stretch;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                  <span class="badge badge-info">${p.type === "edit" ? "建議修改" : "推薦新店"}</span>
                  <strong style="margin-left:6px;font-size:15px;">${S.escapeHtml(p.restaurantName)}</strong>
                  <span class="muted" style="font-size:12px;margin-left:6px;">由 ${S.escapeHtml(p.proposerSeat)}號 提案 · ${itemCount} 項餐點</span>
                </div>
                ${statusBadge(p.status)}
              </div>
              ${p.note ? `<div style="font-size:13px;color:var(--ink-2);">提案說明：${S.escapeHtml(p.note)}</div>` : ""}
              ${p.adminReply ? `<div style="font-size:12.5px;color:var(--muted);">負責人回覆：${S.escapeHtml(p.adminReply)}</div>` : ""}
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-primary" data-review-prop="${S.escapeHtml(p.id)}">
                  ${p.status === "pending" ? "🔍 檢視／微調並審核" : "👁️ 檢視提案內容"}
                </button>
              </div>
            </div>`;
        }).join("") : `<div class="empty-state">目前沒有符合此狀態的推薦提案</div>`}
      </div>
    `;
  }

  /* ===== 頁面 7：餐廳與菜單管理 ===== */
  function renderMenusPage(db) {
    return `
      <div class="card">
        <div class="card-title">
          <span>餐廳與菜單管理</span>
          <button type="button" id="btnAddRestaurant" class="btn btn-primary btn-sm">＋ 新增餐廳</button>
        </div>
        <div class="card-sub">支援即時開關單一品項供應狀態，並於編輯儲存時自動檢查空白品項與負數價格。</div>

        ${db.restaurants.map((r) => `
          <div class="card" style="padding:14px;background:var(--surface-soft);margin-top:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <div>
                <strong style="font-size:15px;">${S.escapeHtml(r.name)}</strong>
                ${r.phone ? `<span class="mono muted" style="font-size:12px;margin-left:8px;">📞 ${S.escapeHtml(r.phone)}</span>` : ""}
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-xs" data-edit-rest="${S.escapeHtml(r.id)}">✏️ 編輯菜單</button>
                <button type="button" class="btn btn-xs btn-bad" data-del-rest="${S.escapeHtml(r.id)}">刪除</button>
              </div>
            </div>
            ${(r.categories || []).map((cat, cIdx) => `
              <div style="margin-top:6px;">
                <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">${S.escapeHtml(cat.name)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${(cat.items || []).map((it, iIdx) => `
                    <button type="button" class="pill ${it.available !== false ? "" : "muted"}"
                      style="${it.available === false ? "opacity:0.5;text-decoration:line-through;" : ""}"
                      data-toggle-item="${S.escapeHtml(r.id)}:${cIdx}:${iIdx}"
                      title="點擊切換供應狀態">
                      ${S.escapeHtml(it.name)} <span class="mono">$${S.safeInt(it.price)}</span>
                    </button>`).join("")}
                </div>
              </div>`).join("")}
          </div>`).join("")}
      </div>
    `;
  }

  /* ===== 頁面 8：風格與系統設定 ===== */
  function renderSettingsPage() {
    const curTheme = S.getStyleTheme();
    const curBg = S.getBgPreset();

    return `
      <div class="card">
        <div class="card-title">介面風格主題（預設：極簡精品風）</div>
        <div class="tablet-grid-2">
          ${S.STYLE_THEMES.map((t) => `
            <button type="button" class="schedule-row" data-pick-theme="${t.id}"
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
            ${S.BG_PRESETS.map((b) => `<button type="button" class="pill ${curBg === b.id ? "active" : ""}" data-pick-bg="${b.id}">${S.escapeHtml(b.name)}</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">資料備份與還原</div>
        <div class="card-sub">可匯出整份 JSON 資料庫備份，或將備份檔匯入還原。</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" id="btnExportJson" class="btn btn-sm">⬇️ 匯出資料 JSON</button>
          <label class="btn btn-sm" style="cursor:pointer;">
            ⬆️ 匯入資料 JSON
            <input type="file" id="inputImportJson" accept="application/json" style="display:none;" />
          </label>
          <button type="button" id="btnResetDemoData" class="btn btn-sm btn-bad">重置為初始範例資料</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title">系統版本更新紀錄（v2.0.0 ～ v3.1.0）</div>
        ${S.CHANGELOG.map((log) => `
          <div style="padding:10px 0;border-bottom:1px solid var(--line);">
            <div style="font-weight:700;">${S.escapeHtml(log.version)} <span class="muted" style="font-size:12px;font-weight:400;">(${S.escapeHtml(log.date)})</span></div>
            <ul style="margin:6px 0 0;padding-left:18px;font-size:13px;color:var(--ink-2);">
              ${log.highlights.map((h) => `<li style="margin-bottom:4px;">${S.escapeHtml(h)}</li>`).join("")}
            </ul>
          </div>`).join("")}
      </div>
    `;
  }

  /* ===== 互動彈窗：審核與微調推薦菜單 ===== */
  function openProposalReviewModal(db, propId) {
    const prop = db.proposals.find((p) => p.id === propId);
    if (!prop) return;

    const flatItems = [];
    (prop.categories || []).forEach((c) => {
      (c.items || []).forEach((it) => {
        flatItems.push({
          category: c.name || "主餐",
          name: it.name || "",
          price: S.safeInt(it.price, 0),
          options: (it.options || []).join("、")
        });
      });
    });

    const isPending = prop.status === "pending";
    const rowsHtml = flatItems.map((it, idx) => `
      <div class="schedule-row" style="flex-wrap:wrap;gap:6px;" data-prop-row="${idx}">
        <input class="input" data-pf="category" value="${S.escapeHtml(it.category)}" placeholder="分類" style="flex:1 1 90px;" ${isPending ? "" : "disabled"} />
        <input class="input" data-pf="name" value="${S.escapeHtml(it.name)}" placeholder="品項名稱" style="flex:2 1 130px;" ${isPending ? "" : "disabled"} />
        <input type="number" class="input mono" data-pf="price" value="${it.price}" min="0" placeholder="價格" style="width:82px;" ${isPending ? "" : "disabled"} />
        <input class="input" data-pf="options" value="${S.escapeHtml(it.options)}" placeholder="客製化(頓號分隔)" style="flex:2 1 150px;" ${isPending ? "" : "disabled"} />
      </div>`).join("");

    openModal(`審核推薦菜單：${prop.restaurantName}`, `
      <div class="field">
        <label>餐廳名稱（核准前可微調）</label>
        <input id="propEditRestName" class="input" value="${S.escapeHtml(prop.restaurantName)}" ${isPending ? "" : "disabled"} />
      </div>
      <div class="field">
        <label>聯絡電話</label>
        <input id="propEditPhone" class="input" value="${S.escapeHtml(prop.phone || "")}" ${isPending ? "" : "disabled"} />
      </div>
      <div style="font-size:12.5px;font-weight:700;margin:10px 0 6px;">品項與價格清單（可微調）</div>
      <div id="propRowsWrap" style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;">${rowsHtml || `<div class="empty-state">無品項</div>`}</div>
      <div class="field">
        <label>負責人審核回覆（退回時建議填寫原因）</label>
        <input id="propAdminReply" class="input" placeholder="例如：已核准上架！或：目前已有此餐廳" value="${S.escapeHtml(prop.adminReply || "")}" ${isPending ? "" : "disabled"} />
      </div>
      ${isPending ? `
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button type="button" id="btnRejectProp" class="btn btn-bad">退回提案</button>
          <button type="button" id="btnApproveProp" class="btn btn-primary">✓ 核准並正式上架</button>
        </div>` : `<div style="text-align:right;"><button type="button" class="btn" onclick="document.getElementById('btnCloseModal').click()">關閉</button></div>`}
    `, (body) => {
      if (!isPending) return;
      body.querySelector("#btnApproveProp").onclick = () => {
        const restName = body.querySelector("#propEditRestName").value.trim();
        const phone = body.querySelector("#propEditPhone").value.trim();
        const reply = body.querySelector("#propAdminReply").value.trim() || "已審核通過並上架！";
        if (!restName) return S.showToast("餐廳名稱不可為空");

        const catMap = new Map();
        const rows = body.querySelectorAll("[data-prop-row]");
        for (const r of rows) {
          const cat = r.querySelector('[data-pf="category"]').value.trim() || "主餐";
          const name = r.querySelector('[data-pf="name"]').value.trim();
          const price = Number(r.querySelector('[data-pf="price"]').value);
          const optRaw = r.querySelector('[data-pf="options"]').value.trim();
          if (!name) return S.showToast("有品項名稱空白，請補齊後再核准");
          if (!Number.isFinite(price) || price < 0) return S.showToast(`「${name}」價格不可為負數或空白`);
          const options = optRaw ? optRaw.split(/[、,，/]/).map((x) => x.trim()).filter(Boolean) : [];
          if (!catMap.has(cat)) catMap.set(cat, []);
          catMap.get(cat).push({ id: `it_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name, price: Math.round(price), available: true, options });
        }

        const categories = Array.from(catMap.entries()).map(([name, items]) => ({ name, items }));
        if (prop.type === "edit" && prop.targetRestaurantId) {
          const target = db.restaurants.find((r) => r.id === prop.targetRestaurantId);
          if (target) {
            target.name = restName;
            target.phone = phone;
            target.categories = categories;
          } else {
            db.restaurants.push({ id: `rest_${Date.now()}`, name: restName, phone, categories });
          }
        } else {
          db.restaurants.push({ id: `rest_${Date.now()}`, name: restName, phone, categories });
        }

        prop.status = "approved";
        prop.adminReply = reply;
        saveDb(db);
        closeModal();
        S.showToast(`已核准「${restName}」並正式上架`);
        renderAll();
      };

      body.querySelector("#btnRejectProp").onclick = () => {
        const reply = body.querySelector("#propAdminReply").value.trim() || "暫不採用此提案";
        prop.status = "rejected";
        prop.adminReply = reply;
        saveDb(db);
        closeModal();
        S.showToast("已退回該筆推薦菜單");
        renderAll();
      };
    });
  }

  /* ===== 互動彈窗：編輯餐廳菜單（含價格與空白防呆） ===== */
  function openRestaurantEditorModal(db, restId = null) {
    const existing = restId ? db.restaurants.find((r) => r.id === restId) : null;
    const flatLines = [];
    if (existing) {
      (existing.categories || []).forEach((c) => {
        (c.items || []).forEach((it) => {
          flatLines.push(`${c.name} | ${it.name} | ${S.safeInt(it.price)} | ${(it.options || []).join("、")}`);
        });
      });
    } else {
      flatLines.push("主餐 | 招牌便當 | 95 | 不辣、微辣、飯少");
    }

    openModal(existing ? `編輯菜單：${existing.name}` : "新增餐廳與菜單", `
      <div class="field">
        <label>餐廳名稱</label>
        <input id="editRestName" class="input" value="${S.escapeHtml(existing?.name || "")}" placeholder="例如：青虎食堂" />
      </div>
      <div class="field">
        <label>聯絡電話</label>
        <input id="editRestPhone" class="input" value="${S.escapeHtml(existing?.phone || "")}" placeholder="例如：03-522-1820" />
      </div>
      <div class="field">
        <label>菜單品項（每行一項，格式：分類 | 品項名稱 | 價格 | 客製化選項頓號分隔）</label>
        <textarea id="editRestLines" class="textarea mono" style="min-height:180px;font-size:12.5px;">${S.escapeHtml(flatLines.join("\n"))}</textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn" onclick="document.getElementById('btnCloseModal').click()">取消</button>
        <button type="button" id="btnSaveRestaurantModal" class="btn btn-primary">儲存菜單</button>
      </div>
    `, (body) => {
      body.querySelector("#btnSaveRestaurantModal").onclick = () => {
        const name = body.querySelector("#editRestName").value.trim();
        const phone = body.querySelector("#editRestPhone").value.trim();
        const rawLines = body.querySelector("#editRestLines").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!name) return S.showToast("請填寫餐廳名稱");
        if (!rawLines.length) return S.showToast("請至少輸入一筆菜單品項");

        const catMap = new Map();
        for (let i = 0; i < rawLines.length; i++) {
          const parts = rawLines[i].split("|").map((p) => p.trim());
          const cat = parts[0] || "主餐";
          const itemName = parts[1] || "";
          const price = Number(parts[2]);
          const opts = parts[3] ? parts[3].split(/[、,，/]/).map((x) => x.trim()).filter(Boolean) : [];
          if (!itemName) return S.showToast(`第 ${i + 1} 行品項名稱不可為空`);
          if (!Number.isFinite(price) || price < 0) return S.showToast(`第 ${i + 1} 行「${itemName}」價格必須為 0 以上數字`);
          if (!catMap.has(cat)) catMap.set(cat, []);
          catMap.get(cat).push({ id: `it_${Date.now()}_${i}`, name: itemName, price: Math.round(price), available: true, options: opts });
        }

        const categories = Array.from(catMap.entries()).map(([cname, items]) => ({ name: cname, items }));
        if (existing) {
          existing.name = name;
          existing.phone = phone;
          existing.categories = categories;
        } else {
          db.restaurants.push({ id: `rest_${Date.now()}`, name, phone, categories });
        }
        saveDb(db);
        closeModal();
        S.showToast(`已儲存「${name}」菜單`);
        renderAll();
      };
    });
  }

  /* ===== 互動彈窗：修改訂單金額／已繳 ===== */
  function openOrderEditModal(db, orderId) {
    const ord = db.orders.find((o) => o.id === orderId);
    if (!ord) return;
    openModal(`修改帳務：${ord.seat}號`, `
      <div class="field">
        <label>調整後應付金額 ($)</label>
        <input type="number" id="editOrdTotal" class="input mono" min="0" value="${S.safeInt(ord.total, 0)}" />
      </div>
      <div class="field">
        <label>學生目前已繳金額 ($)</label>
        <input type="number" id="editOrdPaid" class="input mono" min="0" value="${S.safeInt(ord.paid, 0)}" />
      </div>
      <div class="field">
        <label>異動／改單備註（將顯示於差額對帳）</label>
        <input type="text" id="editOrdReason" class="input" value="${S.escapeHtml(ord.modifiedReason || "")}" placeholder="例如：加點紅茶、改點排骨飯" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn" onclick="document.getElementById('btnCloseModal').click()">取消</button>
        <button type="button" id="btnSaveOrderEdit" class="btn btn-primary">儲存異動</button>
      </div>
    `, (body) => {
      body.querySelector("#btnSaveOrderEdit").onclick = () => {
        const newTotal = Number(body.querySelector("#editOrdTotal").value);
        const newPaid = Number(body.querySelector("#editOrdPaid").value);
        if (!Number.isFinite(newTotal) || newTotal < 0 || !Number.isFinite(newPaid) || newPaid < 0) {
          return S.showToast("金額不可為負數");
        }
        if (ord.originalTotal === undefined) ord.originalTotal = S.safeInt(ord.total, 0);
        ord.total = Math.round(newTotal);
        ord.paid = Math.round(newPaid);
        ord.modifiedReason = body.querySelector("#editOrdReason").value.trim();
        saveDb(db);
        closeModal();
        S.showToast(`已更新 ${ord.seat}號 帳務`);
        renderAll();
      };
    });
  }

  /* ===== 事件綁定 ===== */
  function bindMainViewEvents(db) {
    const main = document.getElementById("adminMainView");

    main.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.onclick = () => {
        state.activePage = btn.getAttribute("data-jump");
        const sub = btn.getAttribute("data-sub");
        if (sub && state.subtabs[state.activePage] !== undefined) state.subtabs[state.activePage] = sub;
        renderAll();
      };
    });

    main.querySelectorAll("[data-subtab]").forEach((btn) => {
      btn.onclick = () => {
        const [page, sub] = btn.getAttribute("data-subtab").split(":");
        state.subtabs[page] = sub;
        renderAll();
      };
    });

    // Dashboard 快速切換今日通知
    const btnQuickNotify = main.querySelector("#btnToggleTodayNotifyQuick");
    if (btnQuickNotify) {
      btnQuickNotify.onclick = () => {
        const sc = db.schedule[state.workDate];
        if (!sc) return;
        sc.allowNotify = !sc.allowNotify;
        saveDb(db);
        S.showToast(sc.allowNotify ? "已開啟今日未訂餐提醒" : "已關閉今日未訂餐提醒");
        renderAll();
      };
    }

    // 單日排程
    const schedDateInput = main.querySelector("#schedDateInput");
    if (schedDateInput) {
      schedDateInput.onchange = () => {
        state.workDate = schedDateInput.value || state.workDate;
        document.getElementById("globalWorkDate").value = state.workDate;
        renderAll();
      };
    }

    const btnSaveSingle = main.querySelector("#btnSaveSingleSchedule");
    if (btnSaveSingle) {
      btnSaveSingle.onclick = () => {
        const dt = main.querySelector("#schedDateInput").value;
        const restId = main.querySelector("#schedRestSelect").value;
        const allowNotify = main.querySelector("#schedAllowNotify").checked;
        const rest = db.restaurants.find((r) => r.id === restId);
        if (!dt || !rest) return S.showToast("請選擇日期與餐廳");
        db.schedule[dt] = { restaurantId: rest.id, restaurantName: rest.name, allowNotify };
        saveDb(db);
        S.showToast(`已排定 ${dt}：${rest.name}`);
        renderAll();
      };
    }

    const btnDelSingle = main.querySelector("#btnDeleteSingleSchedule");
    if (btnDelSingle) {
      btnDelSingle.onclick = () => {
        delete db.schedule[state.workDate];
        saveDb(db);
        S.showToast(`已移除 ${state.workDate} 排程`);
        renderAll();
      };
    }

    const btnSaveTime = main.querySelector("#btnSaveTimeSettings");
    if (btnSaveTime) {
      btnSaveTime.onclick = () => {
        db.settings.openTime = main.querySelector("#openTimeInput").value || "07:00";
        db.settings.cutoffTime = main.querySelector("#cutoffTimeInput").value || "11:00";
        saveDb(db);
        S.showToast("已更新每日點餐時段");
      };
    }

    // 每週課表排程
    main.querySelectorAll(".weekly-rest-select").forEach((sel) => {
      sel.onchange = () => {
        const idx = Number(sel.getAttribute("data-widx"));
        if (state.weeklyDraft?.[idx]) state.weeklyDraft[idx].restaurantId = sel.value;
      };
    });
    main.querySelectorAll(".weekly-notify-check").forEach((chk) => {
      chk.onchange = () => {
        const idx = Number(chk.getAttribute("data-widx"));
        if (state.weeklyDraft?.[idx]) state.weeklyDraft[idx].allowNotify = chk.checked;
      };
    });

    const btnCopyLastWeek = main.querySelector("#btnCopyLastWeek");
    if (btnCopyLastWeek) {
      btnCopyLastWeek.onclick = () => {
        const thisMon = getMondayOfWeek(state.workDate);
        const nextMon = getNextWeekMonday(state.workDate);
        const mode = main.querySelector("#weeklyConflictMode").value;
        let copied = 0;
        for (let i = 0; i < 5; i++) {
          const src = db.schedule[S.addDays(thisMon, i)];
          const dstDate = S.addDays(nextMon, i);
          if (!src) continue;
          if (mode === "skip" && db.schedule[dstDate]) continue;
          db.schedule[dstDate] = { ...src };
          copied++;
        }
        state.weeklyDraft = null;
        saveDb(db);
        S.showToast(copied ? `已複製 ${copied} 天排程至下週` : "本週沒有可複製的排程或目標日皆已排滿");
        renderAll();
      };
    }

    const btnApplyWeekly = main.querySelector("#btnApplyWeeklySchedule");
    if (btnApplyWeekly) {
      btnApplyWeekly.onclick = () => {
        const nextMon = getNextWeekMonday(state.workDate);
        const mode = main.querySelector("#weeklyConflictMode").value;
        let applied = 0;
        for (let i = 0; i < 5; i++) {
          const dstDate = S.addDays(nextMon, i);
          if (mode === "skip" && db.schedule[dstDate]) continue;
          const draft = state.weeklyDraft?.[i];
          const rest = db.restaurants.find((r) => r.id === draft?.restaurantId);
          if (!rest) continue;
          db.schedule[dstDate] = { restaurantId: rest.id, restaurantName: rest.name, allowNotify: Boolean(draft.allowNotify) };
          applied++;
        }
        saveDb(db);
        S.showToast(`已套用 ${applied} 天至未來一週課表`);
        state.subtabs.schedule = "overview";
        renderAll();
      };
    }

    // 排程總覽切換與刪除
    main.querySelectorAll("[data-toggle-sched-notify]").forEach((btn) => {
      btn.onclick = () => {
        const dt = btn.getAttribute("data-toggle-sched-notify");
        if (!db.schedule[dt]) return;
        db.schedule[dt].allowNotify = !db.schedule[dt].allowNotify;
        saveDb(db);
        S.showToast(`${dt} 通知已${db.schedule[dt].allowNotify ? "開啟" : "關閉"}`);
        renderAll();
      };
    });
    main.querySelectorAll("[data-del-sched]").forEach((btn) => {
      btn.onclick = () => {
        const dt = btn.getAttribute("data-del-sched");
        delete db.schedule[dt];
        saveDb(db);
        S.showToast(`已刪除 ${dt} 排程`);
        renderAll();
      };
    });

    // 訂單看板搜尋與操作
    const ordSearch = main.querySelector("#orderSearchInput");
    if (ordSearch) {
      ordSearch.oninput = () => { state.orderSearch = ordSearch.value; renderAll(); };
    }
    const btnClrOrdSearch = main.querySelector("#btnClearOrderSearch");
    if (btnClrOrdSearch) {
      btnClrOrdSearch.onclick = () => { state.orderSearch = ""; renderAll(); };
    }

    main.querySelectorAll("[data-bill-filter]").forEach((btn) => {
      btn.onclick = () => { state.billingFilter = btn.getAttribute("data-bill-filter"); renderAll(); };
    });

    main.querySelectorAll("[data-settle-order]").forEach((btn) => {
      btn.onclick = () => {
        const ord = db.orders.find((o) => o.id === btn.getAttribute("data-settle-order"));
        if (!ord) return;
        ord.paid = ord.status === "void" ? 0 : S.safeInt(ord.total, 0);
        saveDb(db);
        S.showToast(`已結清 ${ord.seat}號 帳務`);
        renderAll();
      };
    });

    main.querySelectorAll("[data-edit-order]").forEach((btn) => {
      btn.onclick = () => openOrderEditModal(db, btn.getAttribute("data-edit-order"));
    });

    main.querySelectorAll("[data-void-order]").forEach((btn) => {
      btn.onclick = () => {
        const ord = db.orders.find((o) => o.id === btn.getAttribute("data-void-order"));
        if (!ord) return;
        if (!confirm(`確定作廢 ${ord.seat}號 的訂單嗎？（若已繳費將自動轉入應退差額）`)) return;
        if (ord.originalTotal === undefined) ord.originalTotal = S.safeInt(ord.total, 0);
        ord.status = "void";
        ord.modifiedReason = ord.modifiedReason || "後台作廢訂單";
        saveDb(db);
        S.showToast(`已作廢 ${ord.seat}號 訂單`);
        renderAll();
      };
    });

    const btnCopyUnpaid = main.querySelector("#btnCopyUnpaidList");
    if (btnCopyUnpaid) {
      btnCopyUnpaid.onclick = async () => {
        const orders = getOrdersForDate(db, state.workDate);
        const unpaidList = orders.map((o) => ({ o, d: getOrderDiffInfo(o) }))
          .filter((x) => x.d.delta > 0)
          .map((x) => ({ seat: x.o.seat, total: x.d.curr, paid: x.d.paid, diff: x.d.delta }));
        const text = S.formatUnpaidReminderText({
          restaurantName: db.schedule[state.workDate]?.restaurantName || "",
          dateStr: state.workDate,
          unpaidList
        });
        const ok = await S.copyTextToClipboard(text);
        S.showToast(ok ? "已複製催繳名單，可直接貼到班群" : "複製失敗，請手動授權剪貼簿");
      };
    }

    // 叫餐總表模式與複製
    main.querySelectorAll("[data-summary-mode]").forEach((btn) => {
      btn.onclick = () => { state.summaryMode = btn.getAttribute("data-summary-mode"); renderAll(); };
    });

    const btnCopyStore = main.querySelector("#btnCopyStoreOrder");
    if (btnCopyStore) {
      btnCopyStore.onclick = async () => {
        const orders = getOrdersForDate(db, state.workDate);
        const agg = aggregateDateOrders(orders);
        const restName = db.schedule[state.workDate]?.restaurantName || agg.activeOrders[0]?.restaurantName || "";
        const text = S.formatStoreOrderSummaryText({
          restaurantName: restName,
          dateStr: state.workDate,
          aggregatedItems: agg.aggregatedItems,
          totalQty: agg.totalQty,
          totalAmount: agg.totalAmount
        });
        const ok = await S.copyTextToClipboard(text);
        S.showToast(ok ? `已複製叫餐總表（共 ${agg.totalQty} 份）` : "複製失敗");
      };
    }

    // 危機備案
    const btnToggleCrisis = main.querySelector("#btnToggleCrisisLock");
    if (btnToggleCrisis) {
      btnToggleCrisis.onclick = () => {
        db.settings.crisisLocked = !db.settings.crisisLocked;
        db.settings.crisisNote = main.querySelector("#crisisNoteInput").value.trim();
        saveDb(db);
        S.showToast(db.settings.crisisLocked ? "已鎖定今日點餐" : "已解除緊急鎖定");
        renderAll();
      };
    }

    const crisisPriceInput = main.querySelector("#crisisUnitPrice");
    if (crisisPriceInput) {
      const updateCrisisPreview = () => {
        const orders = getOrdersForDate(db, state.workDate).filter((o) => o.status !== "void");
        const oldSum = orders.reduce((s, o) => s + S.safeInt(o.total, 0), 0);
        const unit = Math.max(0, S.safeInt(crisisPriceInput.value, 0));
        const newSum = orders.length * unit;
        const net = newSum - oldSum;
        const el = main.querySelector("#crisisPreviewDelta");
        if (el) {
          el.textContent = `新總額 $${newSum}（淨差額：${net > 0 ? `需補收 $${net}` : (net < 0 ? `需退還 $${Math.abs(net)}` : "無差額")}）`;
        }
      };
      crisisPriceInput.oninput = updateCrisisPreview;
      updateCrisisPreview();
    }

    const btnExecCrisis = main.querySelector("#btnExecuteCrisisSwap");
    if (btnExecCrisis) {
      btnExecCrisis.onclick = () => {
        const restId = main.querySelector("#crisisRestSelect").value;
        const rest = db.restaurants.find((r) => r.id === restId);
        const itemName = main.querySelector("#crisisItemName").value.trim() || "備案餐盒";
        const unitPrice = Math.max(0, S.safeInt(main.querySelector("#crisisUnitPrice").value, 0));
        const reason = main.querySelector("#crisisReasonInput").value.trim() || "啟動緊急備案";
        const orders = getOrdersForDate(db, state.workDate).filter((o) => o.status !== "void");
        if (!rest || !orders.length) return;
        if (!confirm(`確定將今日 ${orders.length} 筆訂單全數切換為「${rest.name} - ${itemName} ($${unitPrice})」嗎？`)) return;

        orders.forEach((o) => {
          if (o.originalTotal === undefined) o.originalTotal = S.safeInt(o.total, 0);
          o.restaurantId = rest.id;
          o.restaurantName = rest.name;
          o.items = [{ name: itemName, price: unitPrice, qty: 1, options: ["備案"], note: "" }];
          o.total = unitPrice;
          o.modifiedReason = reason;
        });
        db.schedule[state.workDate] = { restaurantId: rest.id, restaurantName: rest.name, allowNotify: false };
        saveDb(db);
        S.showToast(`已完成 ${orders.length} 筆備案切換，可至差額對帳核對退補`);
        state.activePage = "orders";
        state.subtabs.orders = "diff";
        renderAll();
      };
    }

    // 推薦菜單接收站
    main.querySelectorAll("[data-prop-filter]").forEach((btn) => {
      btn.onclick = () => { state.proposalFilter = btn.getAttribute("data-prop-filter"); renderAll(); };
    });
    main.querySelectorAll("[data-review-prop]").forEach((btn) => {
      btn.onclick = () => openProposalReviewModal(db, btn.getAttribute("data-review-prop"));
    });

    // 餐廳與菜單管理
    const btnAddRest = main.querySelector("#btnAddRestaurant");
    if (btnAddRest) btnAddRest.onclick = () => openRestaurantEditorModal(db, null);

    main.querySelectorAll("[data-edit-rest]").forEach((btn) => {
      btn.onclick = () => openRestaurantEditorModal(db, btn.getAttribute("data-edit-rest"));
    });
    main.querySelectorAll("[data-del-rest]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-del-rest");
        const r = db.restaurants.find((x) => x.id === id);
        if (!r || !confirm(`確定刪除餐廳「${r.name}」？`)) return;
        db.restaurants = db.restaurants.filter((x) => x.id !== id);
        saveDb(db);
        S.showToast(`已刪除「${r.name}」`);
        renderAll();
      };
    });
    main.querySelectorAll("[data-toggle-item]").forEach((btn) => {
      btn.onclick = () => {
        const [rId, cIdx, iIdx] = btn.getAttribute("data-toggle-item").split(":");
        const r = db.restaurants.find((x) => x.id === rId);
        const item = r?.categories?.[Number(cIdx)]?.items?.[Number(iIdx)];
        if (!item) return;
        item.available = item.available === false ? true : false;
        saveDb(db);
        S.showToast(`${item.name}：${item.available ? "恢復供應" : "已暫停供應"}`);
        renderAll();
      };
    });

    // 風格與系統設定
    main.querySelectorAll("[data-pick-theme]").forEach((btn) => {
      btn.onclick = () => {
        S.applyVisualPreferences(btn.getAttribute("data-pick-theme"), null);
        S.showToast("已套用介面風格");
        renderAll();
      };
    });
    main.querySelectorAll("[data-pick-bg]").forEach((btn) => {
      btn.onclick = () => {
        S.applyVisualPreferences(null, btn.getAttribute("data-pick-bg"));
        S.showToast("已切換背景紋理");
        renderAll();
      };
    });

    const btnExport = main.querySelector("#btnExportJson");
    if (btnExport) {
      btnExport.onclick = () => {
        const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `lunch217-backup-${state.workDate}.json`;
        a.click();
        URL.revokeObjectURL(url);
        S.showToast("已匯出備份檔");
      };
    }

    const inputImport = main.querySelector("#inputImportJson");
    if (inputImport) {
      inputImport.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || "{}"));
            if (!Array.isArray(parsed.restaurants)) throw new Error("格式錯誤");
            saveDb(parsed);
            S.showToast("已成功匯入還原資料");
            renderAll();
          } catch (_) {
            S.showToast("匯入失敗：JSON 格式不正確");
          }
        };
        reader.readAsText(file);
      };
    }

    const btnReset = main.querySelector("#btnResetDemoData");
    if (btnReset) {
      btnReset.onclick = () => {
        if (!confirm("確定重置為初始範例資料嗎？")) return;
        saveDb(createDefaultSeedDb());
        state.weeklyDraft = null;
        S.showToast("已重置初始資料");
        renderAll();
      };
    }
  }

  /* ===== 主渲染入口 ===== */
  function renderAll() {
    const db = loadDb();
    renderNavigation(db);

    const main = document.getElementById("adminMainView");
    switch (state.activePage) {
      case "dashboard": main.innerHTML = renderDashboard(db); break;
      case "schedule": main.innerHTML = renderSchedulePage(db); break;
      case "orders": main.innerHTML = renderOrdersPage(db); break;
      case "reports": main.innerHTML = renderReportsPage(db); break;
      case "crisis": main.innerHTML = renderCrisisPage(db); break;
      case "proposals": main.innerHTML = renderProposalsPage(db); break;
      case "menus": main.innerHTML = renderMenusPage(db); break;
      case "settings": main.innerHTML = renderSettingsPage(); break;
      default: main.innerHTML = renderDashboard(db);
    }
    bindMainViewEvents(db);
  }

  /* ===== 初始化 ===== */
  function init() {
    S.registerServiceWorker();
    S.applyVisualPreferences();

    document.getElementById("adminVersionBadge").textContent = `v${S.APP_VERSION}`;
    const dateInput = document.getElementById("globalWorkDate");
    dateInput.value = state.workDate;
    dateInput.onchange = () => {
      state.workDate = dateInput.value || S.formatDateStr(new Date());
      state.weeklyDraft = null;
      renderAll();
    };

    document.getElementById("btnOpenDrawer").onclick = openDrawer;
    document.getElementById("btnCloseDrawer").onclick = closeDrawer;
    document.getElementById("drawerBackdrop").onclick = closeDrawer;
    document.getElementById("btnCloseModal").onclick = closeModal;
    document.getElementById("adminModalBackdrop").onclick = (e) => {
      if (e.target === e.currentTarget) closeModal();
    };
    document.getElementById("btnQuickStyle").onclick = () => {
      state.activePage = "settings";
      renderAll();
    };

    window.addEventListener("storage", (e) => {
      if (e.key === DB_KEY) renderAll();
    });

    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
