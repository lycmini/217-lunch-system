/**
 * 217 午餐訂購系統 v3.2.0 - 後台帳務對帳、收款矩陣、差額追蹤與報表匯出模組
 * 路徑：js/admin-finance.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 * 選用整合：js/admin-war-room.js (操作紀錄與訂單正規化)
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const RECONCILE_STORAGE_KEY = 'admin_finance_reconciled_v320';
  const REFUND_STORAGE_PREFIX = 'admin_refund_done_';
  const SPECIAL_NOTE_PREFIX = 'admin_finance_special_';

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  function formatMoney(n) {
    return Lunch217.Money ? Lunch217.Money.format(n) : '$' + Number(n || 0);
  }

  function addMoney(a, b) {
    return Lunch217.Money ? Lunch217.Money.add(a, b) : (Number(a || 0) + Number(b || 0));
  }

  function subMoney(a, b) {
    return Lunch217.Money ? Lunch217.Money.subtract(a, b) : (Number(a || 0) - Number(b || 0));
  }

  function getTodayKey() {
    return Lunch217.Time ? Lunch217.Time.getTodayKey() : new Date().toISOString().slice(0, 10);
  }

  function getNowHHMM() {
    return Lunch217.Time ? Lunch217.Time.getHHMM() : new Date().toTimeString().slice(0, 5);
  }

  function logAudit(action, detail, dateKey) {
    if (Lunch217.AdminWarRoom && typeof Lunch217.AdminWarRoom.recordAudit === 'function') {
      Lunch217.AdminWarRoom.recordAudit(action, detail, { dateKey: dateKey || getTodayKey() });
    }
  }

  /* =========================================================================
   * 1. 訂單正規化（優先共用 AdminWarRoom，無依賴時自動降級）
   * ========================================================================= */
  function normalizeOrders(rawOrders) {
    if (Lunch217.AdminWarRoom && typeof Lunch217.AdminWarRoom.normalizeAdminOrders === 'function') {
      return Lunch217.AdminWarRoom.normalizeAdminOrders(rawOrders);
    }
    return (rawOrders || []).filter(Boolean).map(function (o, idx) {
      const amount = Number(o.totalAmount !== undefined ? o.totalAmount : (o.amount || 0));
      const paidAmount = o.paidAmount !== undefined ? Number(o.paidAmount) : (o.isPaid ? amount : 0);
      const diff = subMoney(amount, paidAmount);
      return {
        id: String(o.id || ('ord_' + idx)),
        seatNo: String(o.seatNo || o.seat || '').trim(),
        studentName: String(o.studentName || o.name || '').trim(),
        restaurantName: String(o.restaurantName || o.restaurant || '未分類餐廳').trim(),
        items: Array.isArray(o.items) ? o.items : [],
        totalQty: Number(o.totalQty || o.qty || 1),
        amount: amount,
        paidAmount: paidAmount,
        isPaid: Boolean(o.isPaid) && diff <= 0,
        diffAmount: diff,
        hasDiff: (paidAmount > 0 && diff !== 0) || Boolean(o.hasDiff),
        notifiedLeaderAt: String(o.notifiedLeaderAt || ''),
        status: String(o.status || 'normal'),
        raw: o
      };
    });
  }

  /* =========================================================================
   * 2. 本機輔助狀態（對帳結清標記、退款完成標記、免收／特殊帳務備註）
   * ========================================================================= */
  function getReconciledMap() {
    const map = Lunch217.Safe ? Lunch217.Safe.storageGet(RECONCILE_STORAGE_KEY, {}) : {};
    return map && typeof map === 'object' ? map : {};
  }

  function setDateReconciled(dateKey, isDone) {
    const map = getReconciledMap();
    if (isDone) {
      map[String(dateKey)] = { reconciled: true, at: getNowHHMM(), iso: new Date().toISOString() };
    } else {
      delete map[String(dateKey)];
    }
    if (Lunch217.Safe) Lunch217.Safe.storageSet(RECONCILE_STORAGE_KEY, map);
    return Boolean(isDone);
  }

  function getRefundDoneMap(dateKey) {
    const key = REFUND_STORAGE_PREFIX + String(dateKey || getTodayKey());
    const map = Lunch217.Safe ? Lunch217.Safe.storageGet(key, {}) : {};
    return map && typeof map === 'object' ? map : {};
  }

  function setRefundDone(dateKey, orderId, done) {
    const map = getRefundDoneMap(dateKey);
    map[String(orderId)] = done ? { done: true, at: getNowHHMM() } : false;
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(REFUND_STORAGE_PREFIX + String(dateKey || getTodayKey()), map);
    }
    return map;
  }

  function getSpecialNotesMap(dateKey) {
    const key = SPECIAL_NOTE_PREFIX + String(dateKey || getTodayKey());
    const map = Lunch217.Safe ? Lunch217.Safe.storageGet(key, {}) : {};
    return map && typeof map === 'object' ? map : {};
  }

  function setSpecialNote(dateKey, orderId, noteObj) {
    const map = getSpecialNotesMap(dateKey);
    if (!noteObj || (!noteObj.exempt && !noteObj.note)) {
      delete map[String(orderId)];
    } else {
      map[String(orderId)] = {
        exempt: Boolean(noteObj.exempt),
        note: Lunch217.Safe ? Lunch217.Safe.sanitizeText(noteObj.note || '', 60) : String(noteObj.note || '')
      };
    }
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(SPECIAL_NOTE_PREFIX + String(dateKey || getTodayKey()), map);
    }
    return map;
  }

  /* =========================================================================
   * 3. 帳務核心統計（雙層統計：總額＋各餐廳小計＋多退少補）
   * ========================================================================= */
  function computeFinanceSummary(orders, dateKey) {
    const active = orders.filter(function (o) { return o.status !== 'cancelled'; });
    const refundMap = getRefundDoneMap(dateKey);
    const specialMap = getSpecialNotesMap(dateKey);

    let expectedTotal = 0;
    let receivedTotal = 0;
    let pendingCollectTotal = 0;
    let pendingRefundTotal = 0;
    let refundedTotal = 0;
    let pendingNoticeCount = 0;

    const unpaidOrders = [];
    const needPayDiffOrders = [];
    const needRefundOrders = [];
    const restMap = Object.create(null);
    const seatBucket = Object.create(null);

    active.forEach(function (o) {
      const sp = specialMap[o.id];
      const isExempt = Boolean(sp && sp.exempt);
      const effectiveExpected = isExempt ? 0 : o.amount;
      const effectivePaid = o.paidAmount;
      const diff = subMoney(effectiveExpected, effectivePaid);

      expectedTotal = addMoney(expectedTotal, effectiveExpected);
      receivedTotal = addMoney(receivedTotal, effectivePaid);

      if (diff > 0) {
        pendingCollectTotal = addMoney(pendingCollectTotal, diff);
        unpaidOrders.push(Object.assign({}, o, { outstanding: diff, isExempt: isExempt }));
        if (effectivePaid > 0) {
          needPayDiffOrders.push(Object.assign({}, o, { diffAmount: diff }));
        }
      } else if (diff < 0) {
        const refundAmt = Math.abs(diff);
        const isRefunded = Boolean(refundMap[o.id] && refundMap[o.id].done);
        if (isRefunded) refundedTotal = addMoney(refundedTotal, refundAmt);
        else pendingRefundTotal = addMoney(pendingRefundTotal, refundAmt);
        needRefundOrders.push(Object.assign({}, o, { refundAmt: refundAmt, isRefunded: isRefunded }));
      }

      if (o.notifiedLeaderAt && diff > 0) {
        pendingNoticeCount += 1;
      }

      // 各餐廳小計
      const rName = o.restaurantName || '未分類餐廳';
      if (!restMap[rName]) {
        restMap[rName] = { restaurantName: rName, qty: 0, orderCount: 0, amount: 0, paidCount: 0 };
      }
      restMap[rName].qty += o.totalQty;
      restMap[rName].orderCount += 1;
      restMap[rName].amount = addMoney(restMap[rName].amount, effectiveExpected);
      if (diff <= 0) restMap[rName].paidCount += 1;

      // 座號歸戶（供矩陣表使用）
      const seatKey = String(Number(o.seatNo) || o.seatNo);
      if (seatKey) {
        if (!seatBucket[seatKey]) {
          seatBucket[seatKey] = {
            seatNo: seatKey,
            orders: [],
            expected: 0,
            paid: 0,
            diff: 0,
            hasNotice: false
          };
        }
        seatBucket[seatKey].orders.push(o);
        seatBucket[seatKey].expected = addMoney(seatBucket[seatKey].expected, effectiveExpected);
        seatBucket[seatKey].paid = addMoney(seatBucket[seatKey].paid, effectivePaid);
        seatBucket[seatKey].diff = subMoney(seatBucket[seatKey].expected, seatBucket[seatKey].paid);
        if (o.notifiedLeaderAt && diff > 0) seatBucket[seatKey].hasNotice = true;
      }
    });

    const netOutstanding = subMoney(expectedTotal, receivedTotal);
    const progressPct = expectedTotal > 0
      ? Math.min(100, Math.max(0, Math.round((receivedTotal / expectedTotal) * 100)))
      : (active.length === 0 ? 0 : 100);

    const restaurants = Object.keys(restMap).sort().map(function (k) { return restMap[k]; });

    return {
      orderCount: active.length,
      expectedTotal: expectedTotal,
      receivedTotal: receivedTotal,
      pendingCollectTotal: pendingCollectTotal,
      pendingRefundTotal: pendingRefundTotal,
      refundedTotal: refundedTotal,
      netOutstanding: netOutstanding,
      isOverpaidAnomaly: receivedTotal > expectedTotal && pendingRefundTotal > 0,
      progressPct: progressPct,
      pendingNoticeCount: pendingNoticeCount,
      unpaidOrders: unpaidOrders.sort(function (a, b) { return (Number(a.seatNo) || 999) - (Number(b.seatNo) || 999); }),
      needPayDiffOrders: needPayDiffOrders,
      needRefundOrders: needRefundOrders,
      restaurants: restaurants,
      seatBucket: seatBucket
    };
  }

  /* =========================================================================
   * 4. 跨日／週／月歷史帳務彙整計算（定案第 56、425～429 項）
   * ========================================================================= */
  function aggregateMultiDayHistory(multiDayRecords) {
    const byDate = [];
    const byMonth = Object.create(null);
    let grandExpected = 0;
    let grandReceived = 0;
    let grandOrders = 0;

    (multiDayRecords || []).forEach(function (day) {
      if (!day || !day.dateKey) return;
      const norm = normalizeOrders(day.orders || []);
      const sum = computeFinanceSummary(norm, day.dateKey);
      const rec = getReconciledMap()[day.dateKey];
      byDate.push({
        dateKey: day.dateKey,
        orderCount: sum.orderCount,
        expectedTotal: sum.expectedTotal,
        receivedTotal: sum.receivedTotal,
        outstanding: sum.pendingCollectTotal,
        unpaidCount: sum.unpaidOrders.length,
        isReconciled: Boolean(rec && rec.reconciled)
      });

      grandExpected = addMoney(grandExpected, sum.expectedTotal);
      grandReceived = addMoney(grandReceived, sum.receivedTotal);
      grandOrders += sum.orderCount;

      const ym = String(day.dateKey).slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { month: ym, days: 0, orders: 0, expected: 0, received: 0 };
      byMonth[ym].days += 1;
      byMonth[ym].orders += sum.orderCount;
      byMonth[ym].expected = addMoney(byMonth[ym].expected, sum.expectedTotal);
      byMonth[ym].received = addMoney(byMonth[ym].received, sum.receivedTotal);
    });

    byDate.sort(function (a, b) { return b.dateKey.localeCompare(a.dateKey); });

    return {
      days: byDate,
      months: Object.keys(byMonth).sort().reverse().map(function (k) { return byMonth[k]; }),
      grandOrders: grandOrders,
      grandExpected: grandExpected,
      grandReceived: grandReceived,
      grandOutstanding: subMoney(grandExpected, grandReceived)
    };
  }

  /* =========================================================================
   * 5. 現場收款零錢找零試算彈窗
   * ========================================================================= */
  function openChangeCalculatorModal(initialDue) {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;';

    overlay.innerHTML =
      '<div style="width:100%;max-width:380px;background:#fff;color:#0f172a;border-radius:16px;padding:20px;box-shadow:0 20px 45px rgba(0,0,0,0.25);">' +
        '<h3 style="margin:0 0 12px;font-size:17px;font-weight:800;">🪙 現場收款找零試算</h3>' +
        '<div style="display:flex;flex-direction:column;gap:10px;">' +
          '<label style="font-size:13px;font-weight:700;">餐點應付金額 ($)' +
            '<input type="number" inputmode="numeric" class="l217-chg-due" value="' + esc(initialDue || '') + '" placeholder="例如：115" ' +
              'style="width:100%;box-sizing:border-box;margin-top:4px;padding:9px 11px;border-radius:10px;border:1px solid #cbd5e1;font-size:15px;">' +
          '</label>' +
          '<label style="font-size:13px;font-weight:700;">同學實付金額 ($)' +
            '<input type="number" inputmode="numeric" class="l217-chg-paid" placeholder="例如：200 或 500" ' +
              'style="width:100%;box-sizing:border-box;margin-top:4px;padding:9px 11px;border-radius:10px;border:1px solid #cbd5e1;font-size:15px;">' +
          '</label>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
            [100, 200, 500, 1000].map(function (v) {
              return '<button type="button" class="l217-btn l217-chg-quick" data-val="' + v + '" style="padding:5px 10px;font-size:12.5px;">付 $' + v + '</button>';
            }).join('') +
          '</div>' +
          '<div class="l217-chg-result" style="padding:12px;border-radius:12px;background:#f1f5f9;text-align:center;font-size:15px;font-weight:800;">請輸入金額試算找零</div>' +
        '</div>' +
        '<div style="margin-top:14px;text-align:right;">' +
          '<button type="button" class="l217-btn l217-btn-primary l217-chg-close">關閉</button>' +
        '</div>' +
      '</div>';

    const dueEl = overlay.querySelector('.l217-chg-due');
    const paidEl = overlay.querySelector('.l217-chg-paid');
    const resEl = overlay.querySelector('.l217-chg-result');

    function calc() {
      const due = Number(dueEl.value || 0);
      const paid = Number(paidEl.value || 0);
      if (!due || !paid) {
        resEl.style.background = '#f1f5f9';
        resEl.style.color = '#334155';
        resEl.textContent = '請輸入應付與實付金額';
        return;
      }
      const change = subMoney(paid, due);
      if (change > 0) {
        resEl.style.background = '#dcfce7';
        resEl.style.color = '#15803d';
        resEl.textContent = '應找零：' + formatMoney(change);
      } else if (change === 0) {
        resEl.style.background = '#e0f2fe';
        resEl.style.color = '#0369a1';
        resEl.textContent = '剛好免找零！';
      } else {
        resEl.style.background = '#fee2e2';
        resEl.style.color = '#b91c1c';
        resEl.textContent = '尚差金額：' + formatMoney(Math.abs(change));
      }
    }

    function close() {
      if (Lunch217.UI) Lunch217.UI.lockBodyScroll(false);
      overlay.remove();
    }

    dueEl.addEventListener('input', calc);
    paidEl.addEventListener('input', calc);
    overlay.querySelectorAll('.l217-chg-quick').forEach(function (btn) {
      btn.addEventListener('click', function () {
        paidEl.value = btn.getAttribute('data-val');
        calc();
      });
    });
    overlay.querySelector('.l217-chg-close').addEventListener('click', close);
    if (Lunch217.UI) {
      Lunch217.UI.bindModalDismiss(overlay, close);
      Lunch217.UI.lockBodyScroll(true);
    }
    document.body.appendChild(overlay);
    (initialDue ? paidEl : dueEl).focus();
  }

  /* =========================================================================
   * 6. 掛載完整「後台帳務與對帳工作區」（只增不減）
   * ========================================================================= */
  function renderFinancePanel(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      dateKey: getTodayKey(),
      totalSeats: (Lunch217.Env && Lunch217.Env.totalSeats) || 40,
      orders: [],
      multiDayRecords: [], // 可選：[{ dateKey, orders }] 供週／月彙整與跳轉未繳日
      payDeadlineText: '今日中午 12:00 前',
      onToggleOrderPaid: null,   // async (order, nextIsPaid, nextPaidAmount) => void
      onConfirmNoticePaid: null, // async (order) => void
      onSendUnpaidNotify: null,  // async (unpaidOrders[]) => { sent, skipped }
      onSelectDate: null         // (dateKey) => void（從跨日帳務跳轉至該日）
    }, config || {});

    const uiState = {
      activeTab: 'matrix', // 'matrix' | 'restaurants' | 'diffs' | 'history'
      selectedSeatNo: ''
    };

    async function handleTogglePaidWithGuard(order, nextPaid) {
      // 定案第 53 項：針對已標記「已繳清」的訂單取消繳費時，強制跳出二次確認
      if (!nextPaid && order.isPaid) {
        const confirmed = Lunch217.Guard
          ? (await Lunch217.Guard.confirmAction({
              title: '取消已繳費狀態？',
              message: '確定要將 ' + order.seatNo + ' 號（' + formatMoney(order.amount) + '）由「已繳費」改回「未繳費」嗎？',
              confirmText: '確定改為未繳',
              cancelText: '保留已繳',
              danger: true
            })).confirmed
          : global.confirm('確定要將 ' + order.seatNo + ' 號改回未繳費嗎？');
        if (!confirmed) return false;
      }

      const nextPaidAmount = nextPaid ? order.amount : 0;
      if (typeof cfg.onToggleOrderPaid === 'function') {
        await cfg.onToggleOrderPaid(order.raw || order, nextPaid, nextPaidAmount);
      }
      // 同步本地狀態以便即時重繪
      if (order.raw) {
        order.raw.isPaid = nextPaid;
        order.raw.paidAmount = nextPaidAmount;
        if (nextPaid) order.raw.notifiedLeaderAt = '';
      }
      logAudit(
        nextPaid ? '確認收款入帳' : '取消已繳標記',
        order.seatNo + ' 號 ' + formatMoney(order.amount) + ' → ' + (nextPaid ? '已繳清' : '未繳費'),
        cfg.dateKey
      );
      if (Lunch217.UI) {
        Lunch217.UI.toast(order.seatNo + ' 號已更新為' + (nextPaid ? '「已繳清」' : '「未繳費」'), 'success', 1800);
      }
      return true;
    }

    function buildFinanceSummaryText(summary) {
      const restLines = summary.restaurants.map(function (r) {
        return '  • ' + r.restaurantName + '：' + r.qty + ' 份，應付 ' + formatMoney(r.amount);
      });
      const unpaidList = summary.unpaidOrders.map(function (o) {
        return o.seatNo + '號(' + formatMoney(o.outstanding) + ')';
      });
      return [
        '【217 午餐收支對帳摘要 - ' + cfg.dateKey + '】',
        '總訂單：' + summary.orderCount + ' 筆｜收款進度：' + summary.progressPct + '%',
        '應收總額：' + formatMoney(summary.expectedTotal),
        '已收總額：' + formatMoney(summary.receivedTotal),
        '尚未收齊：' + formatMoney(summary.pendingCollectTotal),
        '待退差額：' + formatMoney(summary.pendingRefundTotal) + '（已退 ' + formatMoney(summary.refundedTotal) + '）',
        '各餐廳應付：\n' + (restLines.length ? restLines.join('\n') : '  （無）'),
        '未繳名單：' + (unpaidList.length ? unpaidList.join('、') : '已全數繳清！')
      ].join('\n');
    }

    function render() {
      const normOrders = normalizeOrders(cfg.orders);
      const summary = computeFinanceSummary(normOrders, cfg.dateKey);
      const recEntry = getReconciledMap()[cfg.dateKey];
      const isReconciled = Boolean(recEntry && recEntry.reconciled);
      const specialMap = getSpecialNotesMap(cfg.dateKey);

      const anomalyBanner = summary.isOverpaidAnomaly
        ? '<div style="margin-bottom:12px;padding:10px 12px;border-radius:10px;background:var(--l217-warn-bg);color:var(--l217-warn);font-size:13px;font-weight:700;">' +
            '⚠️ 帳務提醒：目前實收金額大於應收金額，仍有 ' + esc(formatMoney(summary.pendingRefundTotal)) + ' 待退差額尚未結清，請至「多退少補」分頁核對。' +
          '</div>'
        : '';

      const tabsHtml =
        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 12px;border-bottom:1px solid var(--l217-border);padding-bottom:10px;">' +
          [
            { id: 'matrix',      label: '🔢 座號繳費矩陣' },
            { id: 'restaurants', label: '🏪 各餐廳小計 (' + summary.restaurants.length + ')' },
            { id: 'diffs',       label: '⚖️ 多退少補 (' + (summary.needPayDiffOrders.length + summary.needRefundOrders.length) + ')' },
            { id: 'history',     label: '📆 跨日／月度彙整' }
          ].map(function (t) {
            return '<button type="button" class="l217-cat-pill l217-fin-tab' + (uiState.activeTab === t.id ? ' is-active' : '') + '" data-tab="' + t.id + '" style="padding:7px 13px;font-size:13px;">' + esc(t.label) + '</button>';
          }).join('') +
        '</div>';

      let bodyHtml = '';

      if (uiState.activeTab === 'matrix') {
        let cellsHtml = '';
        for (let s = 1; s <= cfg.totalSeats; s++) {
          const seatStr = String(s);
          const bucket = summary.seatBucket[seatStr];
          let cls = 'l217-seat-cell is-none';
          let sub = '—';

          if (bucket) {
            if (bucket.diff === 0) {
              cls = 'l217-seat-cell is-paid';
              sub = '已繳';
            } else if (bucket.paid > 0 && bucket.diff !== 0) {
              cls = 'l217-seat-cell is-diff';
              sub = (bucket.diff > 0 ? '+' : '-') + Math.abs(bucket.diff);
            } else {
              cls = 'l217-seat-cell is-unpaid';
              sub = '$' + bucket.expected;
            }
          }

          const noticeDot = bucket && bucket.hasNotice ? '🔔' : '';
          const selectedStyle = uiState.selectedSeatNo === seatStr ? ' style="box-shadow:0 0 0 2.5px var(--l217-accent);"' : '';

          cellsHtml +=
            '<button type="button" class="' + cls + '" data-seat="' + seatStr + '"' + selectedStyle + ' title="' + seatStr + ' 號：' + esc(sub) + '">' +
              '<span>' + seatStr + noticeDot + '</span>' +
              '<span style="font-size:11px;font-weight:600;margin-top:2px;">' + esc(sub) + '</span>' +
            '</button>';
        }

        // 點選特定座號後展開即時核銷操作條
        let seatInspectorHtml = '';
        if (uiState.selectedSeatNo && summary.seatBucket[uiState.selectedSeatNo]) {
          const sb = summary.seatBucket[uiState.selectedSeatNo];
          const orderRows = sb.orders.map(function (o) {
            const sp = specialMap[o.id] || {};
            const diffTxt = o.diffAmount > 0 ? '待收 ' + formatMoney(o.diffAmount) : (o.diffAmount < 0 ? '待退 ' + formatMoney(Math.abs(o.diffAmount)) : '已結清');
            return (
              '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px dashed var(--l217-border);">' +
                '<div style="font-size:13.5px;">' +
                  '<strong>' + esc(o.restaurantName) + '</strong> · 應付 ' + esc(formatMoney(o.amount)) + ' · ' + esc(diffTxt) +
                  (o.notifiedLeaderAt ? ' <span class="l217-badge is-info">🔔 ' + esc(o.notifiedLeaderAt) + ' 已回報</span>' : '') +
                  (sp.exempt ? ' <span class="l217-badge">免收：' + esc(sp.note || '特殊帳務') + '</span>' : '') +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
                  '<button type="button" class="l217-btn l217-btn-primary l217-seat-toggle-paid" data-order-id="' + esc(o.id) + '" data-next-paid="' + (o.isPaid ? '0' : '1') + '" style="padding:5px 10px;font-size:12.5px;">' +
                    (o.isPaid ? '改回未繳' : '✓ 確認已繳清') +
                  '</button>' +
                  '<button type="button" class="l217-btn l217-seat-change-calc" data-due="' + esc(o.diffAmount > 0 ? o.diffAmount : o.amount) + '" style="padding:5px 10px;font-size:12.5px;">🪙 找零</button>' +
                  '<button type="button" class="l217-btn l217-seat-special" data-order-id="' + esc(o.id) + '" style="padding:5px 10px;font-size:12.5px;">免收／備註</button>' +
                '</div>' +
              '</div>'
            );
          }).join('');

          seatInspectorHtml =
            '<div style="margin-top:12px;padding:12px 14px;border-radius:12px;background:var(--l217-surface-muted);border:1.5px solid var(--l217-accent);">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
                '<strong>📌 ' + esc(uiState.selectedSeatNo) + ' 號收款明細與快速核銷</strong>' +
                '<button type="button" class="l217-btn l217-close-inspector" style="padding:3px 9px;font-size:12px;">關閉</button>' +
              '</div>' +
              orderRows +
            '</div>';
        }

        bodyHtml =
          '<div style="display:flex;flex-wrap:wrap;gap:8px;font-size:12px;color:var(--l217-text-secondary);margin-bottom:6px;">' +
            '<span>🟩 綠：已繳清</span><span>🟥 紅：尚未繳費</span><span>🟨 黃：有差額異動</span><span>🔔 鈴鐺：同學已回報繳費待核銷</span><span>⬜ 淡灰：未訂餐</span>' +
          '</div>' +
          '<div class="l217-seat-matrix">' + cellsHtml + '</div>' +
          seatInspectorHtml;
      } else if (uiState.activeTab === 'restaurants') {
        bodyHtml = summary.restaurants.length
          ? '<div style="display:flex;flex-direction:column;gap:8px;">' +
              '<div style="text-align:right;margin-bottom:4px;">' +
                '<button type="button" class="l217-btn l217-copy-rest-payables" style="padding:6px 12px;font-size:13px;">📋 複製各餐廳應付金額明細</button>' +
              '</div>' +
              summary.restaurants.map(function (r) {
                return (
                  '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:12px 14px;border-radius:12px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);">' +
                    '<div>' +
                      '<strong style="font-size:15px;">' + esc(r.restaurantName) + '</strong>' +
                      '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">共 ' + r.qty + ' 份（' + r.orderCount + ' 筆訂單｜已收清 ' + r.paidCount + ' 筆）</div>' +
                    '</div>' +
                    '<strong style="font-size:17px;color:var(--l217-accent);">' + esc(formatMoney(r.amount)) + '</strong>' +
                  '</div>'
                );
              }).join('') +
            '</div>'
          : '<div style="padding:22px;text-align:center;color:var(--l217-text-secondary);">今日尚無餐廳應付帳款</div>';
      } else if (uiState.activeTab === 'diffs') {
        const payDiffRows = summary.needPayDiffOrders.map(function (o) {
          return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--l217-border);">' +
              '<div><strong>' + esc(o.seatNo) + ' 號</strong> · ' + esc(o.restaurantName) +
                ' <span class="l217-badge is-warn">待補 +' + esc(formatMoney(o.diffAmount)) + '</span>' +
                '<div style="font-size:12.5px;color:var(--l217-text-secondary);">應付 ' + esc(formatMoney(o.amount)) + '／已繳 ' + esc(formatMoney(o.paidAmount)) + '</div>' +
              '</div>' +
              '<button type="button" class="l217-btn l217-btn-primary l217-diff-confirm-paid" data-order-id="' + esc(o.id) + '" style="padding:6px 11px;font-size:12.5px;">✓ 確認已補齊</button>' +
            '</div>'
          );
        }).join('');

        const refundRows = summary.needRefundOrders.map(function (o) {
          return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--l217-border);">' +
              '<div><strong>' + esc(o.seatNo) + ' 號</strong> · ' + esc(o.restaurantName) +
                ' <span class="l217-badge ' + (o.isRefunded ? 'is-success' : 'is-info') + '">' + (o.isRefunded ? '已退還 ' : '待退 -') + esc(formatMoney(o.refundAmt)) + '</span>' +
                '<div style="font-size:12.5px;color:var(--l217-text-secondary);">應付 ' + esc(formatMoney(o.amount)) + '／已繳 ' + esc(formatMoney(o.paidAmount)) + '</div>' +
              '</div>' +
              '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">' +
                '<input type="checkbox" class="l217-refund-chk" data-order-id="' + esc(o.id) + '"' + (o.isRefunded ? ' checked' : '') + ' style="width:17px;height:17px;">' +
                '<span>已退款</span>' +
              '</label>' +
            '</div>'
          );
        }).join('');

        bodyHtml =
          '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;">' +
            '<div style="border:1px solid var(--l217-border);border-radius:12px;overflow:hidden;">' +
              '<div style="padding:10px 12px;background:var(--l217-warn-bg);color:var(--l217-warn);font-weight:700;font-size:13.5px;">➕ 待補差額名單 (' + summary.needPayDiffOrders.length + ')</div>' +
              (payDiffRows || '<div style="padding:18px;text-align:center;color:var(--l217-text-secondary);font-size:13px;">無待補差額項目</div>') +
            '</div>' +
            '<div style="border:1px solid var(--l217-border);border-radius:12px;overflow:hidden;">' +
              '<div style="padding:10px 12px;background:var(--l217-info-bg);color:var(--l217-info);font-weight:700;font-size:13.5px;">➖ 待退差額名單（待退 ' + esc(formatMoney(summary.pendingRefundTotal)) + ' / 已退 ' + esc(formatMoney(summary.refundedTotal)) + '）</div>' +
              (refundRows || '<div style="padding:18px;text-align:center;color:var(--l217-text-secondary);font-size:13px;">無待退差額項目</div>') +
            '</div>' +
          '</div>';
      } else if (uiState.activeTab === 'history') {
        const agg = aggregateMultiDayHistory(cfg.multiDayRecords);
        const monthRows = agg.months.map(function (m) {
          return (
            '<div style="display:flex;justify-content:space-between;padding:8px 12px;border-bottom:1px dashed var(--l217-border);font-size:13.5px;">' +
              '<strong>' + esc(m.month) + '（' + m.days + ' 天 / ' + m.orders + ' 筆）</strong>' +
              '<span>應收 ' + esc(formatMoney(m.expected)) + '｜已收 <strong>' + esc(formatMoney(m.received)) + '</strong></span>' +
            '</div>'
          );
        }).join('');

        const dayRows = agg.days.map(function (d) {
          return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid var(--l217-border);font-size:13.5px;">' +
              '<div>' +
                '<strong>' + esc(d.dateKey) + '</strong> · ' + d.orderCount + ' 筆 ' +
                (d.isReconciled ? '<span class="l217-badge is-success">已結清</span>' : (d.unpaidCount > 0 ? '<span class="l217-badge is-danger">尚有 ' + d.unpaidCount + ' 筆未繳</span>' : '<span class="l217-badge">對帳中</span>')) +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:10px;">' +
                '<span>' + esc(formatMoney(d.receivedTotal)) + ' / ' + esc(formatMoney(d.expectedTotal)) + '</span>' +
                (typeof cfg.onSelectDate === 'function'
                  ? '<button type="button" class="l217-btn l217-jump-date" data-date="' + esc(d.dateKey) + '" style="padding:4px 9px;font-size:12px;">前往查帳</button>'
                  : '') +
              '</div>' +
            '</div>'
          );
        }).join('');

        bodyHtml = agg.days.length
          ? '<div style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
              '<span style="font-size:13.5px;font-weight:700;">累計應收 ' + esc(formatMoney(agg.grandExpected)) + '｜累計已收 ' + esc(formatMoney(agg.grandReceived)) + '</span>' +
              '<button type="button" class="l217-btn l217-export-multiday-csv" style="padding:6px 11px;font-size:12.5px;">📥 匯出多日對帳表 CSV</button>' +
            '</div>' +
            '<div style="border:1px solid var(--l217-border);border-radius:12px;margin-bottom:12px;overflow:hidden;">' +
              '<div style="padding:8px 12px;background:var(--l217-surface-muted);font-weight:700;font-size:13px;">月度收支彙整</div>' + monthRows +
            '</div>' +
            '<div style="border:1px solid var(--l217-border);border-radius:12px;overflow:hidden;">' +
              '<div style="padding:8px 12px;background:var(--l217-surface-muted);font-weight:700;font-size:13px;">每日帳務明細（快速定位未繳日）</div>' + dayRows +
            '</div>'
          : '<div style="padding:22px;text-align:center;color:var(--l217-text-secondary);font-size:13.5px;">尚未傳入多日歷史帳務資料（接上 Firebase 多日紀錄後即自動呈現週／月彙整）</div>';
      }

      host.innerHTML =
        '<section id="l217-finance-root" class="l217-war-room" aria-label="後台帳務與對帳小結">' +
          '<div class="l217-war-room-head">' +
            '<div>' +
              '<h3 style="margin:0;font-size:18px;font-weight:800;">💰 今日收支小結與對帳中心</h3>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">日期：' + esc(cfg.dateKey) + ' · 待核銷繳費回報 ' + summary.pendingNoticeCount + ' 筆</div>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
              '<span class="l217-badge ' + (isReconciled ? 'is-success' : 'is-warn') + '">' + (isReconciled ? '✓ 今日帳務已結清' : '對帳進行中') + '</span>' +
              '<button type="button" class="l217-btn l217-btn-toggle-reconcile" style="padding:6px 11px;font-size:12.5px;">' + (isReconciled ? '取消結清標記' : '標記今日已對帳') + '</button>' +
            '</div>' +
          '</div>' +

          anomalyBanner +

          '<div class="l217-kpi-grid">' +
            '<div class="l217-kpi-box"><div class="l217-kpi-label">今日應收總額</div><div class="l217-kpi-value">' + esc(formatMoney(summary.expectedTotal)) + '</div></div>' +
            '<div class="l217-kpi-box"><div class="l217-kpi-label">目前已收金額</div><div class="l217-kpi-value" style="color:var(--l217-success);">' + esc(formatMoney(summary.receivedTotal)) + '</div></div>' +
            '<div class="l217-kpi-box"><div class="l217-kpi-label">尚未收齊金額</div><div class="l217-kpi-value" style="color:' + (summary.pendingCollectTotal > 0 ? 'var(--l217-danger)' : 'var(--l217-success)') + ';">' + esc(formatMoney(summary.pendingCollectTotal)) + '</div></div>' +
            '<div class="l217-kpi-box"><div class="l217-kpi-label">未繳人數 / 待退金額</div><div class="l217-kpi-value" style="font-size:18px;margin-top:7px;">' + summary.unpaidOrders.length + ' 人 / ' + esc(formatMoney(summary.pendingRefundTotal)) + '</div></div>' +
          '</div>' +

          '<div style="margin-bottom:14px;">' +
            '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;margin-bottom:5px;">' +
              '<span>收款進度</span>' +
              '<span>' + summary.progressPct + '%（' + esc(formatMoney(summary.receivedTotal)) + ' / ' + esc(formatMoney(summary.expectedTotal)) + '）</span>' +
            '</div>' +
            '<div class="l217-progress-track"><div class="l217-progress-fill" style="width:' + summary.progressPct + '%;"></div></div>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">' +
            '<button type="button" class="l217-btn l217-copy-unpaid-list">📋 複製未繳座號與金額 (' + summary.unpaidOrders.length + ')</button>' +
            '<button type="button" class="l217-btn l217-copy-remind-script">📣 複製催繳提醒文案</button>' +
            '<button type="button" class="l217-btn l217-copy-finance-summary">📝 複製收支對帳摘要</button>' +
            '<button type="button" class="l217-btn l217-open-change-calc">🪙 零錢找零試算</button>' +
            '<button type="button" class="l217-btn l217-export-daily-csv">📥 匯出今日帳務 CSV</button>' +
            (typeof cfg.onSendUnpaidNotify === 'function'
              ? '<button type="button" class="l217-btn l217-btn-primary l217-send-unpaid-notify">🔔 推播催繳通知</button>'
              : '') +
          '</div>' +

          tabsHtml +
          bodyHtml +
        '</section>';

      bindEvents(normOrders, summary, isReconciled);
    }

    function bindEvents(normOrders, summary, isReconciled) {
      host.querySelectorAll('.l217-fin-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          uiState.activeTab = btn.getAttribute('data-tab') || 'matrix';
          render();
        });
      });

      host.querySelector('.l217-btn-toggle-reconcile').addEventListener('click', async function () {
        if (!isReconciled && (summary.pendingCollectTotal > 0 || summary.pendingNoticeCount > 0 || summary.pendingRefundTotal > 0)) {
          const ok = Lunch217.Guard
            ? (await Lunch217.Guard.confirmAction({
                title: '仍有未結清項目，確定標記已對帳？',
                message: '目前尚有待收 ' + formatMoney(summary.pendingCollectTotal) + '、待退 ' + formatMoney(summary.pendingRefundTotal) + '、待核銷回報 ' + summary.pendingNoticeCount + ' 筆。',
                confirmText: '仍要標記已對帳',
                cancelText: '繼續核對'
              })).confirmed
            : global.confirm('仍有未結清項目，確定標記今日已對帳？');
          if (!ok) return;
        }
        setDateReconciled(cfg.dateKey, !isReconciled);
        logAudit('帳務結算', cfg.dateKey + ' 帳務狀態切換為：' + (!isReconciled ? '已結清' : '對帳中'), cfg.dateKey);
        if (Lunch217.UI) Lunch217.UI.toast(!isReconciled ? '已標記今日帳務結清' : '已切回對帳進行中', 'success');
        render();
      });

      host.querySelector('.l217-copy-unpaid-list').addEventListener('click', function () {
        const text = summary.unpaidOrders.length
          ? '【217 尚未繳費名單】(' + cfg.dateKey + ')\n' +
            summary.unpaidOrders.map(function (o) {
              return o.seatNo + ' 號：' + formatMoney(o.outstanding);
            }).join('\n') +
            '\n合計未收：' + formatMoney(summary.pendingCollectTotal)
          : '今天（' + cfg.dateKey + '）所有訂餐同學皆已繳清！';
        if (Lunch217.UI) Lunch217.UI.copyText(text, '已複製未繳座號與金額名單');
      });

      host.querySelector('.l217-copy-remind-script').addEventListener('click', function () {
        const text = summary.unpaidOrders.length
          ? '【217 午餐繳費提醒】(' + cfg.dateKey + ')\n請以下同學於 ' + cfg.payDeadlineText + ' 自備剛好零錢交給午餐負責人：\n' +
            summary.unpaidOrders.map(function (o) {
              return '• ' + o.seatNo + ' 號（應繳 ' + formatMoney(o.outstanding) + '）';
            }).join('\n') +
            '\n繳費或補差額後，也可在點餐系統點選「已補差額／繳費，通知負責人」喔！'
          : '今天（' + cfg.dateKey + '）所有同學皆已完成繳費，謝謝配合！';
        if (Lunch217.UI) Lunch217.UI.copyText(text, '已複製催繳提醒文案');
      });

      host.querySelector('.l217-copy-finance-summary').addEventListener('click', function () {
        if (Lunch217.UI) Lunch217.UI.copyText(buildFinanceSummaryText(summary), '已複製今日收支對帳摘要');
      });

      host.querySelector('.l217-open-change-calc').addEventListener('click', function () {
        openChangeCalculatorModal('');
      });

      host.querySelector('.l217-export-daily-csv').addEventListener('click', function () {
        if (!normOrders.length) {
          if (Lunch217.UI) Lunch217.UI.toast('今日尚無可匯出的帳務資料', 'info');
          return;
        }
        if (Lunch217.UI) {
          Lunch217.UI.downloadCSV(
            '217-finance-' + cfg.dateKey + '.csv',
            ['日期', '座號', '姓名', '餐廳', '份數', '應付金額', '已繳金額', '差額', '繳費狀態', '訂單狀態'],
            normOrders.map(function (o) {
              return [
                cfg.dateKey, o.seatNo, o.studentName, o.restaurantName, o.totalQty,
                o.amount, o.paidAmount, o.diffAmount,
                o.isPaid ? '已繳清' : (o.diffAmount < 0 ? '待退差額' : '未繳／待補'),
                o.status
              ];
            })
          );
        }
      });

      const notifyUnpaidBtn = host.querySelector('.l217-send-unpaid-notify');
      if (notifyUnpaidBtn) {
        notifyUnpaidBtn.addEventListener('click', async function () {
          if (!summary.unpaidOrders.length) {
            if (Lunch217.UI) Lunch217.UI.toast('目前皆已繳清，無需發送催繳通知', 'info');
            return;
          }
          const run = async function () {
            const res = (await cfg.onSendUnpaidNotify(summary.unpaidOrders)) || { sent: summary.unpaidOrders.length, skipped: 0 };
            logAudit('催繳通知', '針對未繳 ' + summary.unpaidOrders.length + ' 筆發送催繳通知（成功 ' + (res.sent || 0) + '）', cfg.dateKey);
            if (Lunch217.UI) Lunch217.UI.toast('已發送催繳通知（成功 ' + (res.sent || 0) + ' 筆）', 'success');
          };
          if (Lunch217.Guard) await Lunch217.Guard.withSubmitLock('fin_notify_unpaid', notifyUnpaidBtn, run, { loadingText: '發送中...' });
          else await run();
        });
      }

      // 矩陣表互動
      host.querySelectorAll('.l217-seat-cell').forEach(function (cell) {
        cell.addEventListener('click', function () {
          const seat = cell.getAttribute('data-seat');
          if (!summary.seatBucket[seat]) {
            if (Lunch217.UI) Lunch217.UI.toast(seat + ' 號今日尚未訂餐', 'info', 1600);
            return;
          }
          uiState.selectedSeatNo = uiState.selectedSeatNo === seat ? '' : seat;
          render();
        });
      });

      const closeInspBtn = host.querySelector('.l217-close-inspector');
      if (closeInspBtn) {
        closeInspBtn.addEventListener('click', function () {
          uiState.selectedSeatNo = '';
          render();
        });
      }

      host.querySelectorAll('.l217-seat-toggle-paid').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const oid = btn.getAttribute('data-order-id');
          const nextPaid = btn.getAttribute('data-next-paid') === '1';
          const order = normOrders.find(function (o) { return o.id === oid; });
          if (!order) return;
          const ok = await handleTogglePaidWithGuard(order, nextPaid);
          if (ok) render();
        });
      });

      host.querySelectorAll('.l217-seat-change-calc').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openChangeCalculatorModal(btn.getAttribute('data-due'));
        });
      });

      host.querySelectorAll('.l217-seat-special').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const oid = btn.getAttribute('data-order-id');
          const cur = getSpecialNotesMap(cfg.dateKey)[oid] || { exempt: false, note: '' };
          if (!Lunch217.Guard) return;
          const ans = await Lunch217.Guard.confirmAction({
            title: '設定免收／特殊帳務備註',
            message: '輸入說明後會將此筆標記為「免收／特殊帳務」（留空並確認則恢復正常計費）。',
            confirmText: '儲存設定',
            cancelText: '取消',
            withInput: true,
            inputLabel: '帳務說明（例如：班費支付、導師請客）',
            inputDefault: cur.note || ''
          });
          if (!ans.confirmed) return;
          setSpecialNote(cfg.dateKey, oid, ans.inputValue ? { exempt: true, note: ans.inputValue } : null);
          logAudit('特殊帳務標記', '訂單 ' + oid + '：' + (ans.inputValue || '恢復正常計費'), cfg.dateKey);
          render();
        });
      });

      // 各餐廳小計複製
      const copyRestPayBtn = host.querySelector('.l217-copy-rest-payables');
      if (copyRestPayBtn) {
        copyRestPayBtn.addEventListener('click', function () {
          const txt = '【217 各餐廳應付總額】(' + cfg.dateKey + ')\n' +
            summary.restaurants.map(function (r) {
              return '• ' + r.restaurantName + '：' + r.qty + ' 份，共 ' + formatMoney(r.amount);
            }).join('\n') +
            '\n總計：' + formatMoney(summary.expectedTotal);
          if (Lunch217.UI) Lunch217.UI.copyText(txt, '已複製各餐廳應付金額明細');
        });
      }

      // 多退少補互動
      host.querySelectorAll('.l217-diff-confirm-paid').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const oid = btn.getAttribute('data-order-id');
          const order = normOrders.find(function (o) { return o.id === oid; });
          if (!order) return;
          const ok = await handleTogglePaidWithGuard(order, true);
          if (ok) render();
        });
      });

      host.querySelectorAll('.l217-refund-chk').forEach(function (chk) {
        chk.addEventListener('change', function () {
          const oid = chk.getAttribute('data-order-id');
          setRefundDone(cfg.dateKey, oid, chk.checked);
          logAudit('退款狀態更新', '訂單 ' + oid + ' 標記為：' + (chk.checked ? '已退還差額' : '待退差額'), cfg.dateKey);
          render();
        });
      });

      // 跨日歷史互動
      host.querySelectorAll('.l217-jump-date').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (typeof cfg.onSelectDate === 'function') cfg.onSelectDate(btn.getAttribute('data-date'));
        });
      });

      const expMultiBtn = host.querySelector('.l217-export-multiday-csv');
      if (expMultiBtn) {
        expMultiBtn.addEventListener('click', function () {
          const agg = aggregateMultiDayHistory(cfg.multiDayRecords);
          if (Lunch217.UI) {
            Lunch217.UI.downloadCSV(
              '217-finance-multiday-' + cfg.dateKey + '.csv',
              ['日期', '訂單筆數', '應收總額', '已收總額', '尚未收齊', '未繳筆數', '對帳狀態'],
              agg.days.map(function (d) {
                return [d.dateKey, d.orderCount, d.expectedTotal, d.receivedTotal, d.outstanding, d.unpaidCount, d.isReconciled ? '已結清' : '對帳中'];
              })
            );
          }
        });
      }
    }

    render();
    return {
      refresh: function (nextCfg) {
        Object.assign(cfg, nextCfg || {});
        render();
      },
      computeSummary: function () {
        return computeFinanceSummary(normalizeOrders(cfg.orders), cfg.dateKey);
      }
    };
  }

  Lunch217.AdminFinance = {
    computeFinanceSummary: computeFinanceSummary,
    aggregateMultiDayHistory: aggregateMultiDayHistory,
    openChangeCalculatorModal: openChangeCalculatorModal,
    setDateReconciled: setDateReconciled,
    renderFinancePanel: renderFinancePanel
  };
})(window);
