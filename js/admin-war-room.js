/**
 * 217 午餐訂購系統 v3.2.0 - 後台當日戰情、突發應變、分單彙總與操作紀錄模組
 * 路徑：js/admin-war-room.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 * 原則：只增不減，保留既有後台所有功能與 Firebase 讀寫接口
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const AUDIT_STORAGE_KEY = 'admin_audit_log_v320';
  const MEMO_STORAGE_PREFIX = 'admin_handover_memo_';
  const PICKUP_STORAGE_PREFIX = 'admin_pickup_map_';
  const MAX_AUDIT_ENTRIES = 200;

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  function formatMoney(n) {
    return Lunch217.Money ? Lunch217.Money.format(n) : '$' + Number(n || 0);
  }

  function getNowHHMM() {
    return Lunch217.Time ? Lunch217.Time.getHHMM() : new Date().toTimeString().slice(0, 5);
  }

  function getTodayKey() {
    return Lunch217.Time ? Lunch217.Time.getTodayKey() : new Date().toISOString().slice(0, 10);
  }

  /* =========================================================================
   * 1. 操作紀錄輕量時間軸 (Audit Log)（定案第 31 項）
   * ========================================================================= */
  let _auditRemoteSaver = null;

  function getAuditLogs(dateKey) {
    const list = Lunch217.Safe ? Lunch217.Safe.storageGet(AUDIT_STORAGE_KEY, []) : [];
    const arr = Array.isArray(list) ? list : [];
    if (!dateKey) return arr;
    return arr.filter(function (item) { return item && item.dateKey === dateKey; });
  }

  function recordAudit(actionType, detail, extra) {
    const entry = Object.assign({
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      dateKey: (extra && extra.dateKey) || getTodayKey(),
      hhmm: getNowHHMM(),
      timestamp: new Date().toISOString(),
      actionType: String(actionType || '一般操作'),
      detail: String(detail || ''),
      operator: (extra && extra.operator) || '後台管理員'
    }, extra || {});

    const list = getAuditLogs();
    list.unshift(entry);
    const trimmed = list.slice(0, MAX_AUDIT_ENTRIES);
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(AUDIT_STORAGE_KEY, trimmed);
    }
    if (typeof _auditRemoteSaver === 'function') {
      try {
        _auditRemoteSaver(entry);
      } catch (err) {
        console.warn('[Lunch217.AdminWarRoom] remote audit save failed:', err);
      }
    }
    if (Lunch217.Events) {
      Lunch217.Events.emit('admin:audit-logged', entry);
    }
    return entry;
  }

  function clearAuditLogs(dateKey) {
    if (!dateKey) {
      if (Lunch217.Safe) Lunch217.Safe.storageSet(AUDIT_STORAGE_KEY, []);
      return;
    }
    const kept = getAuditLogs().filter(function (item) { return item.dateKey !== dateKey; });
    if (Lunch217.Safe) Lunch217.Safe.storageSet(AUDIT_STORAGE_KEY, kept);
  }

  /* =========================================================================
   * 2. 發餐進度勾選 & 負責人交接備忘錄（本機即時暫存，可對接遠端）
   * ========================================================================= */
  function getPickupMap(dateKey) {
    const key = PICKUP_STORAGE_PREFIX + String(dateKey || getTodayKey());
    const saved = Lunch217.Safe ? Lunch217.Safe.storageGet(key, {}) : {};
    return saved && typeof saved === 'object' ? saved : {};
  }

  function setSeatPickedUp(dateKey, seatNo, picked) {
    const map = getPickupMap(dateKey);
    map[String(seatNo)] = Boolean(picked);
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(PICKUP_STORAGE_PREFIX + String(dateKey || getTodayKey()), map);
    }
    return map;
  }

  function getHandoverMemo(dateKey) {
    const key = MEMO_STORAGE_PREFIX + String(dateKey || getTodayKey());
    return Lunch217.Safe ? String(Lunch217.Safe.storageGet(key, '') || '') : '';
  }

  function saveHandoverMemo(dateKey, text) {
    const clean = Lunch217.Safe ? Lunch217.Safe.sanitizeText(text, 500) : String(text || '');
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(MEMO_STORAGE_PREFIX + String(dateKey || getTodayKey()), clean);
    }
    return clean;
  }

  /* =========================================================================
   * 3. 戰情指標計算、未訂名單、餐廳分單與品項彙總 (Pivot)
   * ========================================================================= */
  function normalizeAdminOrders(rawOrders) {
    return (rawOrders || []).filter(Boolean).map(function (o, idx) {
      const items = Array.isArray(o.items) && o.items.length
        ? o.items
        : [{
            name: o.itemName || o.dishName || o.meal || '未命名餐點',
            qty: Number(o.qty || o.quantity || 1),
            unitPrice: Number(o.unitPrice !== undefined ? o.unitPrice : (o.price || o.totalAmount || o.amount || 0)),
            optionsText: Array.isArray(o.options) ? o.options.join('、') : String(o.optionsText || o.custom || ''),
            note: String(o.note || o.remark || '')
          }];

      const totalQty = items.reduce(function (acc, it) { return acc + Math.max(1, Number(it.qty || 1)); }, 0);
      const calcAmount = Lunch217.Money
        ? Lunch217.Money.sum(items.map(function (it) {
            return Lunch217.Money.multiply(it.unitPrice || it.price || 0, Math.max(1, Number(it.qty || 1)));
          }))
        : items.reduce(function (acc, it) { return acc + Number(it.unitPrice || it.price || 0) * Math.max(1, Number(it.qty || 1)); }, 0);

      const amount = o.totalAmount !== undefined ? Number(o.totalAmount) : (o.amount !== undefined ? Number(o.amount) : calcAmount);
      const paidAmount = o.paidAmount !== undefined ? Number(o.paidAmount) : (o.isPaid ? amount : 0);
      const diff = Lunch217.Money ? Lunch217.Money.subtract(amount, paidAmount) : (amount - paidAmount);

      return {
        id: String(o.id || ('ord_' + idx)),
        seatNo: String(o.seatNo || o.seat || '').trim(),
        studentName: String(o.studentName || o.name || '').trim(),
        restaurantName: String(o.restaurantName || o.restaurant || '未分類餐廳').trim(),
        items: items,
        totalQty: totalQty,
        amount: amount,
        paidAmount: paidAmount,
        isPaid: Boolean(o.isPaid) && diff <= 0,
        diffAmount: diff,
        hasDiff: (paidAmount > 0 && diff !== 0) || Boolean(o.hasDiff),
        notifiedLeaderAt: String(o.notifiedLeaderAt || ''),
        status: String(o.status || 'normal'), // 'normal' | 'backup' | 'late_add' | 'cancelled'
        createdAt: String(o.createdAt || o.submittedAt || ''),
        updatedAt: String(o.updatedAt || ''),
        raw: o
      };
    });
  }

  function computeWarRoomStats(orders, totalSeats) {
    const seatCap = Math.max(1, Number(totalSeats || 40));
    const activeOrders = orders.filter(function (o) { return o.status !== 'cancelled'; });
    const orderedSeatSet = new Set();

    let totalPortions = 0;
    let paidCount = 0;
    let unpaidCount = 0;
    let diffCount = 0;
    let pendingNoticeCount = 0;
    let totalExpected = 0;
    let totalReceived = 0;

    activeOrders.forEach(function (o) {
      if (o.seatNo) orderedSeatSet.add(String(Number(o.seatNo) || o.seatNo));
      totalPortions += o.totalQty;
      totalExpected = Lunch217.Money ? Lunch217.Money.add(totalExpected, o.amount) : (totalExpected + o.amount);
      totalReceived = Lunch217.Money ? Lunch217.Money.add(totalReceived, o.paidAmount) : (totalReceived + o.paidAmount);

      if (o.hasDiff) diffCount += 1;
      if (o.isPaid) paidCount += 1;
      else unpaidCount += 1;
      if (o.notifiedLeaderAt && !o.isPaid) pendingNoticeCount += 1;
    });

    const unorderedSeats = [];
    for (let i = 1; i <= seatCap; i++) {
      if (!orderedSeatSet.has(String(i))) {
        unorderedSeats.push(String(i));
      }
    }

    return {
      totalSeats: seatCap,
      orderedPeople: orderedSeatSet.size,
      totalPortions: totalPortions,
      unorderedSeats: unorderedSeats,
      unorderedCount: unorderedSeats.length,
      paidCount: paidCount,
      unpaidCount: unpaidCount,
      diffCount: diffCount,
      pendingNoticeCount: pendingNoticeCount,
      totalExpected: totalExpected,
      totalReceived: totalReceived,
      totalOutstanding: Lunch217.Money ? Lunch217.Money.subtract(totalExpected, totalReceived) : (totalExpected - totalReceived)
    };
  }

  /**
   * 產生「餐廳 → 品項 → 客製／備註 → 份數與座號」彙總結構（Pivot 視圖）
   */
  function buildRestaurantPivot(orders) {
    const restMap = Object.create(null);

    orders.filter(function (o) { return o.status !== 'cancelled'; }).forEach(function (order) {
      const rName = order.restaurantName || '未分類餐廳';
      if (!restMap[rName]) {
        restMap[rName] = {
          restaurantName: rName,
          totalQty: 0,
          totalAmount: 0,
          orders: [],
          dishGroups: Object.create(null)
        };
      }
      const bucket = restMap[rName];
      bucket.orders.push(order);
      bucket.totalQty += order.totalQty;
      bucket.totalAmount = Lunch217.Money ? Lunch217.Money.add(bucket.totalAmount, order.amount) : (bucket.totalAmount + order.amount);

      order.items.forEach(function (it) {
        const qty = Math.max(1, Number(it.qty || 1));
        const unit = Number(it.unitPrice !== undefined ? it.unitPrice : (it.price || 0));
        const sub = Lunch217.Money ? Lunch217.Money.multiply(unit, qty) : (unit * qty);
        const opt = String(it.optionsText || '').trim();
        const note = String(it.note || '').trim();
        const specText = [opt, note].filter(Boolean).join(' / ');
        const groupKey = String(it.name || '未命名') + '||' + specText;

        if (!bucket.dishGroups[groupKey]) {
          bucket.dishGroups[groupKey] = {
            dishName: String(it.name || '未命名'),
            specText: specText,
            qty: 0,
            subtotal: 0,
            seats: []
          };
        }
        const g = bucket.dishGroups[groupKey];
        g.qty += qty;
        g.subtotal = Lunch217.Money ? Lunch217.Money.add(g.subtotal, sub) : (g.subtotal + sub);
        if (order.seatNo) {
          g.seats.push(order.seatNo + (qty > 1 ? '×' + qty : ''));
        }
      });
    });

    return Object.keys(restMap).sort().map(function (rName) {
      const b = restMap[rName];
      const groups = Object.keys(b.dishGroups).map(function (k) { return b.dishGroups[k]; })
        .sort(function (a, c) { return a.dishName.localeCompare(c.dishName, 'zh-Hant') || c.qty - a.qty; });
      return {
        restaurantName: b.restaurantName,
        totalQty: b.totalQty,
        totalAmount: b.totalAmount,
        orders: b.orders,
        groups: groups
      };
    });
  }

  /**
   * 產生方便打電話訂餐或貼群組的純文字「餐廳分單」
   */
  function formatRestaurantCallText(dateKey, pivotEntry) {
    if (!pivotEntry) return '';
    const lines = [
      '【217 班級訂餐清單 - ' + pivotEntry.restaurantName + '】',
      '日期：' + dateKey + '｜總份數：' + pivotEntry.totalQty + ' 份｜總金額：' + formatMoney(pivotEntry.totalAmount),
      '------------------------------'
    ];
    pivotEntry.groups.forEach(function (g, idx) {
      const spec = g.specText ? '（' + g.specText + '）' : '';
      lines.push((idx + 1) + '. ' + g.dishName + spec + ' × ' + g.qty + ' 份');
    });
    return lines.join('\n');
  }

  /* =========================================================================
   * 4. 「完全清除所選日期的所有訂單」含後台通知訊息彈窗（v3.2.0 定案第 2 項）
   * ========================================================================= */
  async function promptFullClearOrders(dateKey, onExecuteClear) {
    const targetDate = String(dateKey || getTodayKey());
    const hhmm = getNowHHMM();

    return new Promise(function (resolve) {
      const overlay = document.createElement('div');
      overlay.className = 'l217-modal-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;';

      overlay.innerHTML =
        '<div style="width:100%;max-width:460px;background:#fff;color:#0f172a;border-radius:18px;padding:20px;box-shadow:0 22px 50px rgba(15,23,42,0.3);">' +
          '<h3 style="margin:0 0 8px;font-size:17px;font-weight:800;color:#b91c1c;">⚠️ 完全清除所選日期的所有訂單</h3>' +
          '<p style="margin:0 0 12px;font-size:13.5px;line-height:1.6;color:#475569;">' +
            '此動作將清除 <strong>' + esc(targetDate) + '</strong> 的全部訂單，並立即在前台顯示取消橫幅，同時推播通知給已開啟通知的同學。' +
          '</p>' +

          '<div style="margin-bottom:12px;">' +
            '<label for="l217-clear-notice-input" style="display:block;font-size:13px;font-weight:700;margin-bottom:6px;color:#0f172a;">後台通知訊息（必填，將即時顯示於前台與推播）</label>' +
            '<textarea id="l217-clear-notice-input" rows="3" maxlength="120" ' +
              'placeholder="例如：今日配合學校活動統一改吃餐盒，午餐取消，已繳費同學中午退費。" ' +
              'style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1.5px solid #cbd5e1;font-size:14px;line-height:1.5;resize:vertical;"></textarea>' +
          '</div>' +

          '<div style="padding:10px 12px;border-radius:10px;background:#fee2e2;color:#b91c1c;font-size:12.5px;line-height:1.55;margin-bottom:12px;">' +
            '<div style="font-weight:700;margin-bottom:2px;">前台即時顯示預覽：</div>' +
            '<div class="l217-clear-preview">今日訂單已於 ' + esc(hhmm) + ' 被後台取消 後台通知：（請輸入通知訊息）</div>' +
          '</div>' +

          '<label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:#334155;cursor:pointer;margin-bottom:16px;">' +
            '<input type="checkbox" class="l217-clear-confirm-chk" style="width:17px;height:17px;">' +
            '<span>我已確認要完全清除 ' + esc(targetDate) + ' 的所有訂單並發送通知</span>' +
          '</label>' +

          '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
            '<button type="button" class="l217-btn l217-clear-cancel">取消</button>' +
            '<button type="button" class="l217-btn l217-btn-danger l217-clear-submit" disabled style="opacity:0.45;">確認全清並通知全班</button>' +
          '</div>' +
        '</div>';

      const msgEl = overlay.querySelector('#l217-clear-notice-input');
      const previewEl = overlay.querySelector('.l217-clear-preview');
      const chkEl = overlay.querySelector('.l217-clear-confirm-chk');
      const cancelBtn = overlay.querySelector('.l217-clear-cancel');
      const submitBtn = overlay.querySelector('.l217-clear-submit');

      function syncState() {
        const msg = msgEl.value.trim();
        const curHHMM = getNowHHMM();
        previewEl.textContent = '今日訂單已於 ' + curHHMM + ' 被後台取消\u3000後台通知：' + (msg || '（請輸入通知訊息）');
        const ready = Boolean(msg) && chkEl.checked;
        submitBtn.disabled = !ready;
        submitBtn.style.opacity = ready ? '1' : '0.45';
      }

      function close(result) {
        if (Lunch217.UI) Lunch217.UI.lockBodyScroll(false);
        overlay.remove();
        resolve(result);
      }

      msgEl.addEventListener('input', syncState);
      chkEl.addEventListener('change', syncState);
      cancelBtn.addEventListener('click', function () { close({ confirmed: false }); });

      submitBtn.addEventListener('click', async function () {
        if (submitBtn.disabled) return;
        const finalMsg = Lunch217.Safe ? Lunch217.Safe.sanitizeText(msgEl.value, 120) : msgEl.value.trim();
        const finalHHMM = getNowHHMM();
        const bannerText = '今日訂單已於 ' + finalHHMM + ' 被後台取消\u3000後台通知：' + finalMsg;
        const payload = {
          dateKey: targetDate,
          hhmm: finalHHMM,
          cancelledAt: new Date().toISOString(),
          message: finalMsg,
          bannerText: bannerText,
          pushTitle: '217 午餐訂單已取消',
          pushBody: bannerText
        };

        const execute = async function () {
          if (typeof onExecuteClear === 'function') {
            await onExecuteClear(payload);
          }
          recordAudit('全清訂單並通知', '清除 ' + targetDate + ' 全部訂單；通知內容：' + finalMsg, { dateKey: targetDate });
          if (Lunch217.Events) Lunch217.Events.emit('admin:orders-cleared', payload);
          if (Lunch217.UI) Lunch217.UI.toast('已完成全清訂單，前台取消公告與推播已觸發', 'success', 3800);
          close({ confirmed: true, payload: payload });
        };

        if (Lunch217.Guard) {
          await Lunch217.Guard.withSubmitLock('full_clear_' + targetDate, submitBtn, execute, {
            loadingText: '執行全清與通知中...',
            errorText: '全清訂單執行失敗，請檢查連線後重試'
          });
        } else {
          await execute();
        }
      });

      if (Lunch217.UI) {
        Lunch217.UI.bindModalDismiss(overlay, function () { close({ confirmed: false }); });
        Lunch217.UI.lockBodyScroll(true);
      }
      document.body.appendChild(overlay);
      msgEl.focus();
    });
  }

  /* =========================================================================
   * 5. 掛載完整「後台當日戰情與應變工作台」（只增不減，定案第 14 項）
   * ========================================================================= */
  function renderWarRoom(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      dateKey: getTodayKey(),
      totalSeats: (Lunch217.Env && Lunch217.Env.totalSeats) || 40,
      orders: [],
      restaurants: [], // [{ id, name, isClosedToday, closedReason }]
      dayState: {
        isCutoff: false,
        isBackupMode: false,
        isCancelledAll: false,
        cancelBannerText: '',
        announcement: ''
      },
      quickAnchors: [
        // 對應既有後台區塊 ID，可由整合層依實際 DOM ID 傳入
        { label: '戰情總覽', selector: '#l217-war-room-root' },
        { label: '訂單管理', selector: '#orders-section' },
        { label: '帳務對帳', selector: '#l217-finance-root' },
        { label: '排程與通知', selector: '#l217-schedule-root' }
      ],
      // 外部既有邏輯與 Firebase 回呼掛鉤（只增不減）
      onToggleCutoff: null,          // async (nextCutoffBoolean) => void
      onToggleRestaurantClosed: null,// async (restaurantId, nextClosed, reason) => void
      onToggleBackupMode: null,      // async (nextBackupBoolean) => void
      onFullClearOrders: null,       // async (payload) => void
      onSendUnorderedNotify: null,   // async (unorderedSeats[]) => { sent, skipped }
      onSaveAnnouncement: null,      // async (text) => void
      onBatchMarkPaid: null,         // async (orderIds[], isPaid) => void
      onAuditRemoteSave: null
    }, config || {});

    if (typeof cfg.onAuditRemoteSave === 'function') {
      _auditRemoteSaver = cfg.onAuditRemoteSave;
    }

    const uiState = {
      activeTab: 'overview', // 'overview' | 'orders' | 'pivot' | 'audit' | 'handover'
      searchKeyword: '',
      statusFilter: 'all',
      payFilter: 'all',
      restFilter: 'all',
      selectedOrderIds: new Set()
    };

    function getFilteredOrders(normOrders) {
      return normOrders.filter(function (o) {
        if (uiState.restFilter !== 'all' && o.restaurantName !== uiState.restFilter) return false;
        if (uiState.payFilter === 'paid' && !o.isPaid) return false;
        if (uiState.payFilter === 'unpaid' && o.isPaid) return false;
        if (uiState.payFilter === 'diff' && !o.hasDiff) return false;
        if (uiState.statusFilter === 'note') {
          const hasNote = o.items.some(function (it) { return Boolean(String(it.note || '').trim()); });
          if (!hasNote) return false;
        } else if (uiState.statusFilter === 'multi') {
          if (o.totalQty < 2) return false;
        } else if (uiState.statusFilter !== 'all' && o.status !== uiState.statusFilter) {
          return false;
        }
        if (uiState.searchKeyword) {
          const kw = uiState.searchKeyword.toLowerCase();
          const itemStr = o.items.map(function (i) { return i.name + ' ' + i.optionsText + ' ' + i.note; }).join(' ');
          const hay = (o.seatNo + ' ' + o.studentName + ' ' + o.restaurantName + ' ' + itemStr).toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      }).sort(function (a, b) {
        return (Number(a.seatNo) || 999) - (Number(b.seatNo) || 999);
      });
    }

    function buildStatusBadgesHtml() {
      const ds = cfg.dayState || {};
      const badges = [];
      if (ds.isCancelledAll) {
        badges.push('<span class="l217-badge is-danger">已全清取消</span>');
      } else if (ds.isCutoff) {
        badges.push('<span class="l217-badge is-warn">已截單</span>');
      } else {
        badges.push('<span class="l217-badge is-success">正常接單中</span>');
      }
      if (ds.isBackupMode) {
        badges.push('<span class="l217-badge is-info">備案模式啟用</span>');
      }
      const closedCount = (cfg.restaurants || []).filter(function (r) { return r.isClosedToday; }).length;
      if (closedCount > 0) {
        badges.push('<span class="l217-badge is-danger">' + closedCount + ' 家店家公休</span>');
      }
      return badges.join(' ');
    }

    function buildHandoverSummaryText(stats, pivots) {
      const ds = cfg.dayState || {};
      const memo = getHandoverMemo(cfg.dateKey);
      const restLines = pivots.map(function (p) {
        return '  - ' + p.restaurantName + '：' + p.totalQty + ' 份（' + formatMoney(p.totalAmount) + '）';
      });
      return [
        '【217 午餐後台交接摘要】',
        '日期：' + cfg.dateKey + '（' + (Lunch217.Time ? Lunch217.Time.getWeekdayInfo(cfg.dateKey + 'T12:00:00+08:00').label : '') + '）',
        '當日狀態：' + (ds.isCancelledAll ? '已全清取消' : (ds.isCutoff ? '已截單' : '接單中')) + (ds.isBackupMode ? ' / 備案運作中' : ''),
        '訂餐統計：已訂 ' + stats.orderedPeople + ' 人（共 ' + stats.totalPortions + ' 份）／未訂 ' + stats.unorderedCount + ' 人',
        '未訂座號：' + (stats.unorderedSeats.length ? stats.unorderedSeats.join('、') : '全班皆已訂餐'),
        '帳務統計：應收 ' + formatMoney(stats.totalExpected) + '｜已收 ' + formatMoney(stats.totalReceived) + '｜待收 ' + formatMoney(stats.totalOutstanding),
        '各餐廳小計：\n' + (restLines.length ? restLines.join('\n') : '  （無訂單）'),
        '交接備忘：' + (memo || '無特別備忘')
      ].join('\n');
    }

    function render() {
      const normOrders = normalizeAdminOrders(cfg.orders);
      const stats = computeWarRoomStats(normOrders, cfg.totalSeats);
      const pivots = buildRestaurantPivot(normOrders);
      const pickupMap = getPickupMap(cfg.dateKey);
      const pickedCount = normOrders.filter(function (o) {
        return o.status !== 'cancelled' && pickupMap[o.seatNo];
      }).length;
      const activeOrderCount = normOrders.filter(function (o) { return o.status !== 'cancelled'; }).length;

      const todayKey = getTodayKey();
      const nonTodayNotice = cfg.dateKey !== todayKey
        ? '<div style="margin-bottom:10px;padding:8px 12px;border-radius:10px;background:var(--l217-warn-bg);color:var(--l217-warn);font-size:13px;font-weight:700;">' +
            '📅 注意：目前檢視的日期為 ' + esc(cfg.dateKey) + '（非今日 ' + esc(todayKey) + '）' +
          '</div>'
        : '';

      const anchorsHtml = (cfg.quickAnchors || []).length
        ? '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">' +
            cfg.quickAnchors.map(function (a) {
              return '<button type="button" class="l217-btn l217-anchor-jump" data-target="' + esc(a.selector) + '" style="padding:5px 11px;font-size:12.5px;">↘ ' + esc(a.label) + '</button>';
            }).join('') +
          '</div>'
        : '';

      const cancelNoticeHtml = cfg.dayState && cfg.dayState.cancelBannerText
        ? '<div class="l217-cancel-banner" style="margin:0 0 12px;">' + esc(cfg.dayState.cancelBannerText) + '</div>'
        : '';

      const tabBarHtml =
        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 12px;border-bottom:1px solid var(--l217-border);padding-bottom:10px;">' +
          [
            { id: 'overview', label: '⚡ 應變與通知' },
            { id: 'orders',   label: '📋 訂單快篩與發餐 (' + activeOrderCount + ')' },
            { id: 'pivot',    label: '🍱 餐廳分單與彙總 (' + pivots.length + ')' },
            { id: 'audit',    label: '🕒 操作紀錄 (' + getAuditLogs(cfg.dateKey).length + ')' },
            { id: 'handover', label: '📝 交接備忘' }
          ].map(function (t) {
            const active = uiState.activeTab === t.id;
            return '<button type="button" class="l217-cat-pill l217-wr-tab' + (active ? ' is-active' : '') + '" data-tab="' + t.id + '" style="padding:7px 13px;font-size:13px;">' + esc(t.label) + '</button>';
          }).join('') +
        '</div>';

      let tabBodyHtml = '';

      if (uiState.activeTab === 'overview') {
        const restClosureList = (cfg.restaurants || []).map(function (r) {
          return (
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:10px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);">' +
              '<div style="font-size:13.5px;font-weight:600;">' + esc(r.name) +
                (r.isClosedToday ? ' <span class="l217-badge is-danger">今日公休</span>' : ' <span class="l217-badge is-success">接單中</span>') +
              '</div>' +
              '<button type="button" class="l217-btn l217-btn-toggle-rest-close" data-rest-id="' + esc(r.id) + '" data-rest-name="' + esc(r.name) + '" data-closed="' + (r.isClosedToday ? '1' : '0') + '" style="padding:5px 10px;font-size:12.5px;">' +
                (r.isClosedToday ? '恢復營業' : '標記臨時公休') +
              '</button>' +
            '</div>'
          );
        }).join('');

        tabBodyHtml =
          '<div class="l217-emergency-zone">' +
            '<button type="button" class="l217-btn l217-btn-toggle-cutoff">' + (cfg.dayState.isCutoff ? '🔓 解除今日截單' : '🔒 一鍵立即截單') + '</button>' +
            '<button type="button" class="l217-btn l217-btn-toggle-backup">' + (cfg.dayState.isBackupMode ? '✅ 關閉備案模式' : '🛟 切換備案模式') + '</button>' +
            '<button type="button" class="l217-btn l217-btn-copy-unordered">📋 複製未訂餐座號 (' + stats.unorderedCount + ')</button>' +
            '<button type="button" class="l217-btn l217-btn-primary l217-btn-notify-unordered">🔔 發送提醒給尚未訂餐者</button>' +
            '<button type="button" class="l217-btn l217-btn-danger l217-btn-full-clear">🗑️ 完全清除所選日期的所有訂單</button>' +
          '</div>' +

          '<div style="margin-top:12px;padding:12px;border-radius:12px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);">' +
            '<div style="font-size:13px;font-weight:700;margin-bottom:6px;">📣 當日重點公告（即時同步前台置頂）</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
              '<input type="text" class="l217-announce-input" value="' + esc(cfg.dayState.announcement || '') + '" placeholder="例如：今日 10:15 準時截單，便當 11:50 到達教室外..." ' +
                'style="flex:1 1 220px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
              '<button type="button" class="l217-btn l217-btn-primary l217-btn-save-announce">發布／更新公告</button>' +
              (cfg.dayState.announcement ? '<button type="button" class="l217-btn l217-btn-clear-announce">清除公告</button>' : '') +
            '</div>' +
          '</div>' +

          (restClosureList
            ? '<div style="margin-top:12px;">' +
                '<div style="font-size:13px;font-weight:700;margin-bottom:6px;">🏪 店家臨時公休一鍵切換</div>' +
                '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;">' + restClosureList + '</div>' +
              '</div>'
            : '');
      } else if (uiState.activeTab === 'orders') {
        const filtered = getFilteredOrders(normOrders);
        const restNames = Array.from(new Set(normOrders.map(function (o) { return o.restaurantName; }))).sort();

        const rowsHtml = filtered.length
          ? filtered.map(function (o) {
              const checked = uiState.selectedOrderIds.has(o.id);
              const picked = Boolean(pickupMap[o.seatNo]);
              const itemsText = o.items.map(function (it) {
                const spec = [it.optionsText, it.note].filter(Boolean).join(' / ');
                return esc(it.name) + (spec ? '（' + esc(spec) + '）' : '') + ' ×' + Number(it.qty || 1);
              }).join('<br>');

              const payBadge = o.isPaid
                ? '<span class="l217-badge is-success">已繳</span>'
                : (o.hasDiff
                  ? '<span class="l217-badge is-warn">差額 ' + esc(formatMoney(o.diffAmount)) + '</span>'
                  : '<span class="l217-badge is-danger">未繳</span>');

              const noticeTag = o.notifiedLeaderAt && !o.isPaid
                ? '<span class="l217-badge is-info">🔔 ' + esc(o.notifiedLeaderAt) + ' 回報已繳</span>'
                : '';

              return (
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-bottom:1px solid var(--l217-border);">' +
                  '<div style="display:flex;align-items:flex-start;gap:10px;flex:1 1 240px;min-width:0;">' +
                    '<input type="checkbox" class="l217-ord-select" data-id="' + esc(o.id) + '"' + (checked ? ' checked' : '') + ' style="width:17px;height:17px;margin-top:3px;">' +
                    '<div style="min-width:0;">' +
                      '<div style="font-weight:700;font-size:14.5px;">' + esc(o.seatNo || '?') + ' 號' + (o.studentName ? ' ' + esc(o.studentName) : '') +
                        ' · <span style="color:var(--l217-text-secondary);font-weight:600;">' + esc(o.restaurantName) + '</span> ' + payBadge + ' ' + noticeTag +
                      '</div>' +
                      '<div style="font-size:13px;color:var(--l217-text-secondary);margin-top:3px;line-height:1.5;">' + itemsText + '</div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;align-items:center;gap:10px;">' +
                    '<strong>' + esc(formatMoney(o.amount)) + '</strong>' +
                    '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;cursor:pointer;padding:4px 8px;border-radius:8px;background:var(--l217-surface-muted);">' +
                      '<input type="checkbox" class="l217-pickup-chk" data-seat="' + esc(o.seatNo) + '"' + (picked ? ' checked' : '') + '>' +
                      '<span>已領餐</span>' +
                    '</label>' +
                  '</div>' +
                '</div>'
              );
            }).join('')
          : '<div style="padding:22px;text-align:center;color:var(--l217-text-secondary);font-size:13.5px;">查無符合篩選條件的訂單</div>';

        tabBodyHtml =
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
            '<input type="search" class="l217-wr-search" value="' + esc(uiState.searchKeyword) + '" placeholder="快搜座號、姓名、餐點或備註..." ' +
              'style="flex:1 1 180px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
            '<select class="l217-wr-rest-filter" style="padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13px;">' +
              '<option value="all">全部餐廳</option>' +
              restNames.map(function (rn) { return '<option value="' + esc(rn) + '"' + (uiState.restFilter === rn ? ' selected' : '') + '>' + esc(rn) + '</option>'; }).join('') +
            '</select>' +
            '<select class="l217-wr-pay-filter" style="padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13px;">' +
              '<option value="all"' + (uiState.payFilter === 'all' ? ' selected' : '') + '>全部付款狀態</option>' +
              '<option value="unpaid"' + (uiState.payFilter === 'unpaid' ? ' selected' : '') + '>僅看未繳費</option>' +
              '<option value="diff"' + (uiState.payFilter === 'diff' ? ' selected' : '') + '>僅看差額異常</option>' +
              '<option value="paid"' + (uiState.payFilter === 'paid' ? ' selected' : '') + '>僅看已繳清</option>' +
            '</select>' +
            '<select class="l217-wr-status-filter" style="padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13px;">' +
              '<option value="all"' + (uiState.statusFilter === 'all' ? ' selected' : '') + '>全部訂單類型</option>' +
              '<option value="note"' + (uiState.statusFilter === 'note' ? ' selected' : '') + '>有特殊備註</option>' +
              '<option value="multi"' + (uiState.statusFilter === 'multi' ? ' selected' : '') + '>多份餐點 (≥2份)</option>' +
              '<option value="backup"' + (uiState.statusFilter === 'backup' ? ' selected' : '') + '>備案訂單</option>' +
              '<option value="late_add"' + (uiState.statusFilter === 'late_add' ? ' selected' : '') + '>截單後補單</option>' +
            '</select>' +
            '<button type="button" class="l217-btn l217-wr-reset-filter" style="padding:7px 11px;font-size:13px;">重置篩選</button>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--l217-surface-muted);margin-bottom:8px;font-size:13px;">' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">' +
              '<button type="button" class="l217-btn l217-batch-toggle-all" style="padding:5px 10px;font-size:12.5px;">全選／取消全選 (' + uiState.selectedOrderIds.size + ')</button>' +
              (typeof cfg.onBatchMarkPaid === 'function'
                ? '<button type="button" class="l217-btn l217-btn-primary l217-batch-paid" style="padding:5px 10px;font-size:12.5px;">批次標記已繳</button>'
                : '') +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<span>發餐進度：<strong>' + pickedCount + ' / ' + activeOrderCount + '</strong></span>' +
              '<button type="button" class="l217-btn l217-copy-unpicked" style="padding:5px 10px;font-size:12.5px;">複製未領餐座號</button>' +
            '</div>' +
          '</div>' +

          '<div style="border:1px solid var(--l217-border);border-radius:12px;overflow:hidden;">' + rowsHtml + '</div>';
      } else if (uiState.activeTab === 'pivot') {
        tabBodyHtml = pivots.length
          ? '<div style="display:flex;flex-direction:column;gap:12px;">' + pivots.map(function (p, idx) {
              const itemsRows = p.groups.map(function (g) {
                return (
                  '<div style="display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px dashed var(--l217-border);font-size:13.5px;">' +
                    '<div><strong>' + esc(g.dishName) + '</strong>' +
                      (g.specText ? ' <span style="color:var(--l217-text-secondary);">（' + esc(g.specText) + '）</span>' : '') +
                      '<div style="font-size:12px;color:var(--l217-text-secondary);">座號：' + esc(g.seats.join('、')) + '</div>' +
                    '</div>' +
                    '<div style="text-align:right;white-space:nowrap;"><strong>× ' + g.qty + ' 份</strong><div style="font-size:12px;color:var(--l217-text-secondary);">' + esc(formatMoney(g.subtotal)) + '</div></div>' +
                  '</div>'
                );
              }).join('');

              return (
                '<article style="border:1px solid var(--l217-border);border-radius:14px;padding:14px;background:var(--l217-surface);">' +
                  '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
                    '<div><strong style="font-size:15.5px;">' + esc(p.restaurantName) + '</strong> · 共 ' + p.totalQty + ' 份 · ' + esc(formatMoney(p.totalAmount)) + '</div>' +
                    '<button type="button" class="l217-btn l217-copy-rest-call" data-pivot-idx="' + idx + '" style="padding:6px 11px;font-size:12.5px;">📞 複製訂餐分單文字</button>' +
                  '</div>' +
                  itemsRows +
                '</article>'
              );
            }).join('') + '</div>'
          : '<div style="padding:22px;text-align:center;color:var(--l217-text-secondary);font-size:13.5px;">今日尚無可彙總的餐廳訂單</div>';
      } else if (uiState.activeTab === 'audit') {
        const logs = getAuditLogs(cfg.dateKey);
        tabBodyHtml =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
            '<span style="font-size:13px;color:var(--l217-text-secondary);">記錄 ' + esc(cfg.dateKey) + ' 之關鍵後台動作時間軸</span>' +
            '<button type="button" class="l217-btn l217-export-audit-csv" style="padding:5px 10px;font-size:12.5px;">匯出操作紀錄 CSV</button>' +
          '</div>' +
          (logs.length
            ? '<div style="display:flex;flex-direction:column;gap:8px;">' + logs.map(function (lg) {
                return (
                  '<div style="display:flex;gap:10px;align-items:flex-start;padding:9px 12px;border-radius:10px;background:var(--l217-surface-muted);border-left:3px solid var(--l217-accent);font-size:13px;">' +
                    '<strong style="font-variant-numeric:tabular-nums;white-space:nowrap;">' + esc(lg.hhmm) + '</strong>' +
                    '<div><span class="l217-badge is-info" style="margin-right:6px;">' + esc(lg.actionType) + '</span>' + esc(lg.detail) + '</div>' +
                  '</div>'
                );
              }).join('') + '</div>'
            : '<div style="padding:20px;text-align:center;color:var(--l217-text-secondary);font-size:13.5px;">此日期尚無後台異動紀錄</div>');
      } else if (uiState.activeTab === 'handover') {
        const memoVal = getHandoverMemo(cfg.dateKey);
        tabBodyHtml =
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
            '<label style="font-size:13.5px;font-weight:700;">負責人交接備忘錄（記錄特殊收款、店家交代或退費提醒）</label>' +
            '<textarea class="l217-memo-input" rows="4" placeholder="例如：12 號明天補交 20 元差額、阿婆便當說 11:55 送到側門..." ' +
              'style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' + esc(memoVal) + '</textarea>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
              '<button type="button" class="l217-btn l217-btn-primary l217-save-memo">儲存備忘錄</button>' +
              '<button type="button" class="l217-btn l217-copy-handover">📋 一鍵複製完整交接清單</button>' +
            '</div>' +
          '</div>';
      }

      host.innerHTML =
        '<section id="l217-war-room-root" class="l217-war-room" aria-label="後台當日戰情與應變工作台">' +
          nonTodayNotice +
          anchorsHtml +
          '<div class="l217-war-room-head">' +
            '<div>' +
              '<h3 style="margin:0;font-size:18px;font-weight:800;">🎯 當日戰情與應變工作台</h3>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">日期：' + esc(cfg.dateKey) + ' · 下方保留所有既有後台管理功能</div>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' + buildStatusBadgesHtml() + '</div>' +
          '</div>' +

          cancelNoticeHtml +

          '<div class="l217-kpi-grid">' +
            '<div class="l217-kpi-box">' +
              '<div class="l217-kpi-label">已訂份數 / 人數</div>' +
              '<div class="l217-kpi-value">' + stats.totalPortions + ' <span style="font-size:13px;font-weight:600;color:var(--l217-text-secondary);">份 (' + stats.orderedPeople + '人)</span></div>' +
            '</div>' +
            '<div class="l217-kpi-box">' +
              '<div class="l217-kpi-label">尚未訂餐人數</div>' +
              '<div class="l217-kpi-value" style="color:' + (stats.unorderedCount > 0 ? 'var(--l217-warn)' : 'var(--l217-success)') + ';">' + stats.unorderedCount + ' <span style="font-size:13px;font-weight:600;">人</span></div>' +
            '</div>' +
            '<div class="l217-kpi-box">' +
              '<div class="l217-kpi-label">已繳 / 未繳 / 差額</div>' +
              '<div class="l217-kpi-value" style="font-size:18px;margin-top:7px;">' +
                '<span style="color:var(--l217-success);">' + stats.paidCount + '</span> / ' +
                '<span style="color:var(--l217-danger);">' + stats.unpaidCount + '</span> / ' +
                '<span style="color:var(--l217-warn);">' + stats.diffCount + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="l217-kpi-box">' +
              '<div class="l217-kpi-label">待核對繳費回報</div>' +
              '<div class="l217-kpi-value" style="color:' + (stats.pendingNoticeCount > 0 ? 'var(--l217-info)' : 'var(--l217-text)') + ';">' + stats.pendingNoticeCount + ' <span style="font-size:13px;font-weight:600;">筆</span></div>' +
            '</div>' +
          '</div>' +

          tabBarHtml +
          tabBodyHtml +
        '</section>';

      bindEvents(normOrders, stats, pivots);
    }

    function bindEvents(normOrders, stats, pivots) {
      // 分區快速跳轉
      host.querySelectorAll('.l217-anchor-jump').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const target = document.querySelector(btn.getAttribute('data-target'));
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          else if (Lunch217.UI) Lunch217.UI.toast('此區塊目前未展開或尚未載入', 'info');
        });
      });

      // 分頁切換
      host.querySelectorAll('.l217-wr-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          uiState.activeTab = btn.getAttribute('data-tab') || 'overview';
          render();
        });
      });

      // --- Tab 1: 應變與通知 ---
      const cutoffBtn = host.querySelector('.l217-btn-toggle-cutoff');
      if (cutoffBtn) {
        cutoffBtn.addEventListener('click', async function () {
          const nextState = !cfg.dayState.isCutoff;
          const run = async function () {
            if (typeof cfg.onToggleCutoff === 'function') await cfg.onToggleCutoff(nextState);
            cfg.dayState.isCutoff = nextState;
            recordAudit(nextState ? '立即截單' : '解除截單', '變更 ' + cfg.dateKey + ' 截單狀態為：' + (nextState ? '已截單' : '開放點餐'), { dateKey: cfg.dateKey });
            if (Lunch217.UI) Lunch217.UI.toast(nextState ? '已立即截單' : '已解除截單並重新開放點餐', 'success');
            render();
          };
          if (Lunch217.Guard) await Lunch217.Guard.withSubmitLock('wr_cutoff', cutoffBtn, run);
          else await run();
        });
      }

      const backupBtn = host.querySelector('.l217-btn-toggle-backup');
      if (backupBtn) {
        backupBtn.addEventListener('click', async function () {
          const nextState = !cfg.dayState.isBackupMode;
          const run = async function () {
            if (typeof cfg.onToggleBackupMode === 'function') await cfg.onToggleBackupMode(nextState);
            cfg.dayState.isBackupMode = nextState;
            recordAudit('備案切換', (nextState ? '啟用' : '關閉') + ' ' + cfg.dateKey + ' 備案模式', { dateKey: cfg.dateKey });
            if (Lunch217.UI) Lunch217.UI.toast(nextState ? '已切換為備案模式' : '已關閉備案模式', 'info');
            render();
          };
          if (Lunch217.Guard) await Lunch217.Guard.withSubmitLock('wr_backup', backupBtn, run);
          else await run();
        });
      }

      const copyUnorderedBtn = host.querySelector('.l217-btn-copy-unordered');
      if (copyUnorderedBtn) {
        copyUnorderedBtn.addEventListener('click', function () {
          const text = stats.unorderedSeats.length
            ? '【217 尚未訂餐提醒】(' + cfg.dateKey + ')\n尚未訂餐座號：' + stats.unorderedSeats.join('、') + '（共 ' + stats.unorderedCount + ' 人），請於截單前完成點餐！'
            : '今天（' + cfg.dateKey + '）全班都已完成訂餐！';
          if (Lunch217.UI) Lunch217.UI.copyText(text, '已複製未訂餐座號清單');
        });
      }

      const notifyUnorderedBtn = host.querySelector('.l217-btn-notify-unordered');
      if (notifyUnorderedBtn) {
        notifyUnorderedBtn.addEventListener('click', async function () {
          if (!stats.unorderedSeats.length) {
            if (Lunch217.UI) Lunch217.UI.toast('目前全班皆已訂餐，無需發送提醒', 'info');
            return;
          }
          const run = async function () {
            let res = { sent: stats.unorderedSeats.length, skipped: 0 };
            if (typeof cfg.onSendUnorderedNotify === 'function') {
              res = (await cfg.onSendUnorderedNotify(stats.unorderedSeats.slice())) || res;
            }
            recordAudit('未訂餐通知', '針對未訂餐 ' + stats.unorderedCount + ' 人發送提醒（成功 ' + (res.sent || 0) + '，略過 ' + (res.skipped || 0) + '）', { dateKey: cfg.dateKey });
            if (Lunch217.UI) Lunch217.UI.toast('已發送提醒給尚未訂餐者（成功 ' + (res.sent || 0) + ' 筆）', 'success');
          };
          if (Lunch217.Guard) await Lunch217.Guard.withSubmitLock('wr_notify_unordered', notifyUnorderedBtn, run, { loadingText: '發送中...' });
          else await run();
        });
      }

      const fullClearBtn = host.querySelector('.l217-btn-full-clear');
      if (fullClearBtn) {
        fullClearBtn.addEventListener('click', async function () {
          const res = await promptFullClearOrders(cfg.dateKey, cfg.onFullClearOrders);
          if (res && res.confirmed && res.payload) {
            cfg.dayState.isCancelledAll = true;
            cfg.dayState.cancelBannerText = res.payload.bannerText;
            cfg.orders = [];
            render();
          }
        });
      }

      const saveAnnBtn = host.querySelector('.l217-btn-save-announce');
      if (saveAnnBtn) {
        saveAnnBtn.addEventListener('click', async function () {
          const input = host.querySelector('.l217-announce-input');
          const txt = input ? input.value.trim() : '';
          if (typeof cfg.onSaveAnnouncement === 'function') await cfg.onSaveAnnouncement(txt);
          cfg.dayState.announcement = txt;
          recordAudit('重點公告', txt ? '發布公告：' + txt : '清除當日公告', { dateKey: cfg.dateKey });
          if (Lunch217.UI) Lunch217.UI.toast(txt ? '已發布當日重點公告' : '已清除當日公告', 'success');
          render();
        });
      }

      const clearAnnBtn = host.querySelector('.l217-btn-clear-announce');
      if (clearAnnBtn) {
        clearAnnBtn.addEventListener('click', async function () {
          if (typeof cfg.onSaveAnnouncement === 'function') await cfg.onSaveAnnouncement('');
          cfg.dayState.announcement = '';
          recordAudit('重點公告', '清除當日重點公告', { dateKey: cfg.dateKey });
          if (Lunch217.UI) Lunch217.UI.toast('已清除當日公告', 'info');
          render();
        });
      }

      host.querySelectorAll('.l217-btn-toggle-rest-close').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const rid = btn.getAttribute('data-rest-id');
          const rname = btn.getAttribute('data-rest-name');
          const curClosed = btn.getAttribute('data-closed') === '1';
          let reason = '';
          if (!curClosed && Lunch217.Guard) {
            const ans = await Lunch217.Guard.confirmAction({
              title: '標記「' + rname + '」今日臨時公休？',
              message: '標記後前台點餐頁會同步顯示公休公告並禁止新下單。若有既有訂單請記得切換備案或通知同學。',
              confirmText: '確認公休',
              cancelText: '取消',
              danger: true,
              withInput: true,
              inputLabel: '公休原因（選填，將顯示於前台）',
              inputPlaceholder: '例如：店家臨時休假、外送人力不足'
            });
            if (!ans.confirmed) return;
            reason = ans.inputValue;
          }
          if (typeof cfg.onToggleRestaurantClosed === 'function') {
            await cfg.onToggleRestaurantClosed(rid, !curClosed, reason);
          }
          const targetRest = (cfg.restaurants || []).find(function (r) { return String(r.id) === String(rid); });
          if (targetRest) {
            targetRest.isClosedToday = !curClosed;
            targetRest.closedReason = reason;
          }
          recordAudit('店家公休切換', rname + ' → ' + (!curClosed ? '今日臨時公休' + (reason ? '（' + reason + '）' : '') : '恢復營業'), { dateKey: cfg.dateKey });
          if (Lunch217.UI) Lunch217.UI.toast(rname + (!curClosed ? ' 已標記今日公休' : ' 已恢復營業'), 'success');
          render();
        });
      });

      // --- Tab 2: 訂單快篩與發餐 ---
      const searchEl = host.querySelector('.l217-wr-search');
      if (searchEl) searchEl.addEventListener('change', function () { uiState.searchKeyword = searchEl.value.trim(); render(); });

      const restSel = host.querySelector('.l217-wr-rest-filter');
      if (restSel) restSel.addEventListener('change', function () { uiState.restFilter = restSel.value; render(); });

      const paySel = host.querySelector('.l217-wr-pay-filter');
      if (paySel) paySel.addEventListener('change', function () { uiState.payFilter = paySel.value; render(); });

      const stSel = host.querySelector('.l217-wr-status-filter');
      if (stSel) stSel.addEventListener('change', function () { uiState.statusFilter = stSel.value; render(); });

      const resetFilterBtn = host.querySelector('.l217-wr-reset-filter');
      if (resetFilterBtn) {
        resetFilterBtn.addEventListener('click', function () {
          uiState.searchKeyword = '';
          uiState.restFilter = 'all';
          uiState.payFilter = 'all';
          uiState.statusFilter = 'all';
          render();
        });
      }

      host.querySelectorAll('.l217-ord-select').forEach(function (chk) {
        chk.addEventListener('change', function () {
          const id = chk.getAttribute('data-id');
          if (chk.checked) uiState.selectedOrderIds.add(id);
          else uiState.selectedOrderIds.delete(id);
          const btn = host.querySelector('.l217-batch-toggle-all');
          if (btn) btn.textContent = '全選／取消全選 (' + uiState.selectedOrderIds.size + ')';
        });
      });

      const batchToggleBtn = host.querySelector('.l217-batch-toggle-all');
      if (batchToggleBtn) {
        batchToggleBtn.addEventListener('click', function () {
          const filtered = getFilteredOrders(normOrders);
          const allSelected = filtered.length > 0 && filtered.every(function (o) { return uiState.selectedOrderIds.has(o.id); });
          if (allSelected) uiState.selectedOrderIds.clear();
          else filtered.forEach(function (o) { uiState.selectedOrderIds.add(o.id); });
          render();
        });
      }

      const batchPaidBtn = host.querySelector('.l217-batch-paid');
      if (batchPaidBtn) {
        batchPaidBtn.addEventListener('click', async function () {
          const ids = Array.from(uiState.selectedOrderIds);
          if (!ids.length) {
            if (Lunch217.UI) Lunch217.UI.toast('請先勾選要批次處理的訂單', 'warn');
            return;
          }
          await cfg.onBatchMarkPaid(ids, true);
          recordAudit('批次標記已繳', '一次標記 ' + ids.length + ' 筆訂單為已繳費', { dateKey: cfg.dateKey });
          uiState.selectedOrderIds.clear();
          if (Lunch217.UI) Lunch217.UI.toast('已批次標記 ' + ids.length + ' 筆訂單為已繳費', 'success');
          render();
        });
      }

      host.querySelectorAll('.l217-pickup-chk').forEach(function (chk) {
        chk.addEventListener('change', function () {
          setSeatPickedUp(cfg.dateKey, chk.getAttribute('data-seat'), chk.checked);
          render();
        });
      });

      const copyUnpickedBtn = host.querySelector('.l217-copy-unpicked');
      if (copyUnpickedBtn) {
        copyUnpickedBtn.addEventListener('click', function () {
          const pMap = getPickupMap(cfg.dateKey);
          const unpicked = normOrders
            .filter(function (o) { return o.status !== 'cancelled' && !pMap[o.seatNo]; })
            .map(function (o) { return o.seatNo; })
            .filter(Boolean);
          const msg = unpicked.length
            ? '【217 尚未領餐座號】' + unpicked.join('、') + '（共 ' + unpicked.length + ' 人），請盡快領取午餐！'
            : '今日所有訂餐同學皆已領餐完畢！';
          if (Lunch217.UI) Lunch217.UI.copyText(msg, '已複製未領餐座號清單');
        });
      }

      // --- Tab 3: 餐廳分單與彙總 ---
      host.querySelectorAll('.l217-copy-rest-call').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const p = pivots[Number(btn.getAttribute('data-pivot-idx'))];
          if (p && Lunch217.UI) {
            Lunch217.UI.copyText(formatRestaurantCallText(cfg.dateKey, p), '已複製「' + p.restaurantName + '」訂餐分單文字');
          }
        });
      });

      // --- Tab 4: 操作紀錄 ---
      const expAuditBtn = host.querySelector('.l217-export-audit-csv');
      if (expAuditBtn) {
        expAuditBtn.addEventListener('click', function () {
          const logs = getAuditLogs(cfg.dateKey);
          if (!logs.length) {
            if (Lunch217.UI) Lunch217.UI.toast('目前沒有可匯出的操作紀錄', 'info');
            return;
          }
          if (Lunch217.UI) {
            Lunch217.UI.downloadCSV(
              '217-audit-' + cfg.dateKey + '.csv',
              ['日期', '時間', '操作類型', '操作詳情', '操作者'],
              logs.map(function (l) { return [l.dateKey, l.hhmm, l.actionType, l.detail, l.operator]; })
            );
          }
        });
      }

      // --- Tab 5: 交接備忘 ---
      const saveMemoBtn = host.querySelector('.l217-save-memo');
      if (saveMemoBtn) {
        saveMemoBtn.addEventListener('click', function () {
          const ta = host.querySelector('.l217-memo-input');
          saveHandoverMemo(cfg.dateKey, ta ? ta.value : '');
          if (Lunch217.UI) Lunch217.UI.toast('已儲存當日交接備忘錄', 'success');
        });
      }

      const copyHandoverBtn = host.querySelector('.l217-copy-handover');
      if (copyHandoverBtn) {
        copyHandoverBtn.addEventListener('click', function () {
          const ta = host.querySelector('.l217-memo-input');
          if (ta) saveHandoverMemo(cfg.dateKey, ta.value);
          if (Lunch217.UI) Lunch217.UI.copyText(buildHandoverSummaryText(stats, pivots), '已複製完整交接清單');
        });
      }
    }

    render();
    return {
      refresh: function (nextCfg) {
        Object.assign(cfg, nextCfg || {});
        if (nextCfg && nextCfg.dayState) {
          cfg.dayState = Object.assign({}, cfg.dayState, nextCfg.dayState);
        }
        render();
      },
      recordAudit: recordAudit,
      promptFullClearOrders: function () {
        return promptFullClearOrders(cfg.dateKey, cfg.onFullClearOrders);
      }
    };
  }

  Lunch217.AdminWarRoom = {
    getAuditLogs: getAuditLogs,
    recordAudit: recordAudit,
    clearAuditLogs: clearAuditLogs,
    getPickupMap: getPickupMap,
    setSeatPickedUp: setSeatPickedUp,
    getHandoverMemo: getHandoverMemo,
    saveHandoverMemo: saveHandoverMemo,
    normalizeAdminOrders: normalizeAdminOrders,
    computeWarRoomStats: computeWarRoomStats,
    buildRestaurantPivot: buildRestaurantPivot,
    formatRestaurantCallText: formatRestaurantCallText,
    promptFullClearOrders: promptFullClearOrders,
    renderWarRoom: renderWarRoom
  };
})(window);
