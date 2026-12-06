/**
 * 217 午餐訂購系統 v3.2.0 - 個人座號、偏好、帳務狀態、備案權限收斂與歷史再訂模組
 * 路徑：js/personal-account.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const SEAT_KEY = 'current_seat_profile_v320';
  const DIET_PREF_PREFIX = 'diet_pref_seat_';

  const DEFAULT_AVOID_TAGS = ['不吃牛', '不吃豬', '不吃海鮮', '吃素', '不吃辣', '不吃蔥', '不要香菜', '花生／堅果過敏'];
  const DEFAULT_TASTE_TAGS = ['少飯', '加飯', '少油少鹽', '微辣', '無糖', '微糖', '去冰', '少冰'];

  const AVOID_KEYWORD_MAP = {
    '不吃牛': ['牛'],
    '不吃豬': ['豬', '控肉', '排骨', '叉燒', '培根', '火腿'],
    '不吃海鮮': ['蝦', '魚', '蟹', '蛤', '花枝', '透抽', '海鮮', '魷魚'],
    '吃素': ['牛', '豬', '雞', '鴨', '魚', '蝦', '肉'],
    '不吃辣': ['辣', '麻辣', '椒麻', '泡菜', '宮保'],
    '不吃蔥': ['蔥'],
    '不要香菜': ['香菜'],
    '花生／堅果過敏': ['花生', '堅果', '腰果', '核桃', '杏仁']
  };

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  function formatMoney(n) {
    return Lunch217.Money ? Lunch217.Money.format(n) : '$' + Number(n || 0);
  }

  /* =========================================================================
   * 1. 座號身分記憶與切換提醒（定案第 96 項：避免幫別人點餐誤用自己座號）
   * ========================================================================= */
  function getCurrentSeat() {
    const saved = Lunch217.Safe ? Lunch217.Safe.storageGet(SEAT_KEY, null) : null;
    if (saved && typeof saved === 'object') {
      return { seatNo: String(saved.seatNo || ''), studentName: String(saved.studentName || '') };
    }
    return { seatNo: '', studentName: '' };
  }

  function setCurrentSeat(seatNo, studentName) {
    const prev = getCurrentSeat();
    const next = {
      seatNo: String(seatNo || '').trim(),
      studentName: String(studentName || '').trim()
    };
    if (Lunch217.Safe) Lunch217.Safe.storageSet(SEAT_KEY, next);

    if (prev.seatNo && next.seatNo && prev.seatNo !== next.seatNo && Lunch217.UI) {
      Lunch217.UI.toast('已切換身分為 ' + next.seatNo + ' 號' + (next.studentName ? '（' + next.studentName + '）' : '') + '，請確認點餐對象無誤', 'info', 3200);
    }
    if (Lunch217.Events) {
      Lunch217.Events.emit('personal:seat-changed', { prev: prev, current: next });
    }
    return next;
  }

  function renderSeatIdentityBar(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      totalSeats: (Lunch217.Env && Lunch217.Env.totalSeats) || 40,
      rosterMap: {}, // 可選：{ "1": "王小明", ... }
      onSeatChange: null
    }, config || {});

    function render() {
      const cur = getCurrentSeat();
      const seatLabel = cur.seatNo
        ? cur.seatNo + ' 號' + (cur.studentName ? ' · ' + cur.studentName : '')
        : '尚未選擇座號';

      let optionsHtml = '<option value="">快速切換座號</option>';
      for (let i = 1; i <= cfg.totalSeats; i++) {
        const s = String(i);
        const nm = cfg.rosterMap[s] ? ' ' + cfg.rosterMap[s] : '';
        optionsHtml += '<option value="' + s + '"' + (cur.seatNo === s ? ' selected' : '') + '>' + s + ' 號' + esc(nm) + '</option>';
      }

      host.innerHTML =
        '<div class="l217-status-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
            '<span class="l217-badge is-info">目前身分</span>' +
            '<strong style="font-size:15px;">' + esc(seatLabel) + '</strong>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<select class="l217-seat-quick-select" aria-label="快速切換座號" ' +
              'style="padding:7px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
              optionsHtml +
            '</select>' +
          '</div>' +
        '</div>';

      const sel = host.querySelector('.l217-seat-quick-select');
      sel.addEventListener('change', function () {
        const val = sel.value;
        if (!val) return;
        const name = cfg.rosterMap[val] || '';
        const next = setCurrentSeat(val, name);
        render();
        if (typeof cfg.onSeatChange === 'function') cfg.onSeatChange(next);
      });
    }

    render();
    return { refresh: render };
  }

  /* =========================================================================
   * 2. 後台全清訂單即時前台取消橫幅（v3.2.0 定案第 2 項）
   *    精準顯示：「今日訂單已於 HH:MM 被後台取消 後台通知：（訊息內容）」
   * ========================================================================= */
  function renderAdminCancelBanner(containerOrSelector, cancelInfo) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return;

    const todayKey = Lunch217.Time ? Lunch217.Time.getTodayKey() : '';
    if (!cancelInfo || !cancelInfo.cancelledAt || (cancelInfo.dateKey && todayKey && cancelInfo.dateKey !== todayKey)) {
      host.innerHTML = '';
      host.style.display = 'none';
      return;
    }

    const hhmm = String(cancelInfo.hhmm || cancelInfo.cancelledAt || '').trim();
    const msg = String(cancelInfo.message || cancelInfo.notice || '').trim();
    const noticeSuffix = msg ? '\u3000後台通知：' + msg : '';
    const fullText = '今日訂單已於 ' + hhmm + ' 被後台取消' + noticeSuffix;

    host.style.display = 'block';
    host.innerHTML =
      '<div class="l217-cancel-banner" role="alert">' +
        '📢 ' + esc(fullText) +
      '</div>';
  }

  /* =========================================================================
   * 3. 備案看板權限收斂（v3.2.0 定案第 3 項）
   *    移除（隱藏）前台備案看板的「額外加入」與「取消」按鈕，
   *    僅保留「已補差額 / 繳費，通知負責人」按鈕，不刪除原本邏輯。
   * ========================================================================= */
  function convergeBackupBoard(rootOrSelector, options) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document);
    if (!root) return;

    const opts = Object.assign({
      boardSelectors: ['#backup-board', '.backup-board', '[data-section="backup-board"]'],
      hideButtonPatterns: [/額外加入/, /^取消$/, /取消備案/, /退出備案/],
      keepButtonPatterns: [/已補差額/, /通知負責人/, /繳費/]
    }, options || {});

    const boards = [];
    opts.boardSelectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (el) {
        if (boards.indexOf(el) === -1) boards.push(el);
      });
    });

    boards.forEach(function (board) {
      board.querySelectorAll('button, a.btn, [role="button"]').forEach(function (btn) {
        const text = String(btn.textContent || '').trim();
        const isKeep = opts.keepButtonPatterns.some(function (re) { return re.test(text); });
        if (isKeep) {
          btn.style.display = '';
          btn.removeAttribute('aria-hidden');
          return;
        }
        const shouldHide = opts.hideButtonPatterns.some(function (re) { return re.test(text); }) ||
          btn.matches('[data-action="backup-join"], [data-action="backup-cancel"], .btn-backup-add, .btn-backup-cancel');
        if (shouldHide) {
          btn.style.display = 'none';
          btn.setAttribute('aria-hidden', 'true');
          btn.dataset.l217BackupConverged = '1';
        }
      });
    });
  }

  /* =========================================================================
   * 4. 個人當日「應繳／已繳／待補差額」狀態卡（v3.2.0 定案第 3、22、24 項）
   * ========================================================================= */
  function renderPaymentStatusCard(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      seatNo: '',
      dateKey: Lunch217.Time ? Lunch217.Time.getTodayKey() : '',
      hasOrder: false,
      restaurantName: '',
      orderSummaryText: '',
      originalAmount: 0,
      currentAmount: 0,
      paidAmount: 0,
      isPaid: false,
      isBackupMode: false,
      notifiedLeaderAt: '',
      onNotifyLeader: null // async (payload) => boolean
    }, config || {});

    if (!cfg.hasOrder) {
      host.innerHTML =
        '<div class="l217-status-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">' +
          '<div style="font-size:14px;color:var(--l217-text-secondary);">📋 您今日（' + esc(cfg.dateKey) + '）尚未送出餐點訂單</div>' +
          '<span class="l217-badge">尚未訂餐</span>' +
        '</div>';
      return { status: 'no_order' };
    }

    const paidBase = cfg.isPaid && !cfg.paidAmount ? Number(cfg.originalAmount || cfg.currentAmount || 0) : Number(cfg.paidAmount || 0);
    const currentAmt = Number(cfg.currentAmount || 0);
    const diffInfo = Lunch217.Money
      ? Lunch217.Money.calcDiff(paidBase, currentAmt)
      : { diff: currentAmt - paidBase, abs: Math.abs(currentAmt - paidBase), status: currentAmt > paidBase ? 'need_pay' : (currentAmt < paidBase ? 'need_refund' : 'even') };

    let badgeClass = 'is-danger';
    let badgeText = '尚未繳費';
    let showNotifyBtn = true;

    if (cfg.isPaid && diffInfo.status === 'even') {
      badgeClass = 'is-success';
      badgeText = '已繳清';
      showNotifyBtn = false;
    } else if (diffInfo.status === 'need_pay' && paidBase > 0) {
      badgeClass = 'is-warn';
      badgeText = '待補差額 +' + formatMoney(diffInfo.abs);
      showNotifyBtn = true;
    } else if (diffInfo.status === 'need_refund') {
      badgeClass = 'is-info';
      badgeText = '待退差額 -' + formatMoney(diffInfo.abs);
      showNotifyBtn = false;
    } else if (cfg.notifiedLeaderAt) {
      badgeClass = 'is-warn';
      badgeText = '已通知負責人核對';
      showNotifyBtn = true;
    }

    const amountChanged = Number(cfg.originalAmount) > 0 && Number(cfg.originalAmount) !== currentAmt;
    const changeHintHtml = amountChanged
      ? '<div style="margin-top:8px;font-size:12.5px;color:var(--l217-warn);font-weight:600;">' +
          '⚠️ 金額已調整：原 ' + esc(formatMoney(cfg.originalAmount)) + ' → 現 ' + esc(formatMoney(currentAmt)) +
          '（' + (currentAmt > cfg.originalAmount ? '+' : '-') + esc(formatMoney(Math.abs(currentAmt - cfg.originalAmount))) + '）' +
        '</div>'
      : '';

    const notifiedHtml = cfg.notifiedLeaderAt
      ? '<div style="margin-top:8px;font-size:12.5px;color:var(--l217-success);font-weight:600;">✓ 已於 ' + esc(cfg.notifiedLeaderAt) + ' 通知負責人確認入帳</div>'
      : '';

    host.innerHTML =
      '<section class="l217-status-card" aria-label="今日個人繳費狀態">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
          '<div>' +
            '<div style="font-size:13px;color:var(--l217-text-secondary);">' +
              esc(cfg.seatNo) + ' 號今日帳務' + (cfg.isBackupMode ? '（備案餐點）' : '') +
            '</div>' +
            '<div style="font-size:18px;font-weight:800;margin-top:2px;">應付 ' + esc(formatMoney(currentAmt)) +
              (paidBase > 0 ? ' <span style="font-size:13px;font-weight:600;color:var(--l217-text-secondary);">（已繳 ' + esc(formatMoney(paidBase)) + '）</span>' : '') +
            '</div>' +
          '</div>' +
          '<span class="l217-badge ' + badgeClass + '">' + esc(badgeText) + '</span>' +
        '</div>' +

        (cfg.orderSummaryText
          ? '<div style="margin-top:8px;font-size:13px;color:var(--l217-text-secondary);line-height:1.5;">' + esc(cfg.restaurantName ? cfg.restaurantName + '：' : '') + esc(cfg.orderSummaryText) + '</div>'
          : '') +

        changeHintHtml +
        notifiedHtml +

        (showNotifyBtn && typeof cfg.onNotifyLeader === 'function'
          ? '<div style="margin-top:12px;">' +
              '<button type="button" class="l217-btn l217-btn-primary l217-btn-notify-paid" style="width:100%;">' +
                '💳 已補差額 / 繳費，通知負責人' +
              '</button>' +
            '</div>'
          : '') +
      '</section>';

    const notifyBtn = host.querySelector('.l217-btn-notify-paid');
    if (notifyBtn) {
      notifyBtn.addEventListener('click', async function () {
        const hhmm = Lunch217.Time ? Lunch217.Time.getHHMM() : '';
        const payload = {
          seatNo: cfg.seatNo,
          dateKey: cfg.dateKey,
          currentAmount: currentAmt,
          paidAmount: paidBase,
          diffAmount: diffInfo.diff,
          notifiedAt: hhmm
        };
        const run = async function () {
          const ok = await cfg.onNotifyLeader(payload);
          if (ok !== false) {
            if (Lunch217.UI) Lunch217.UI.toast('已通知負責人核對您的繳費／補差額紀錄', 'success');
            renderPaymentStatusCard(host, Object.assign({}, cfg, { notifiedLeaderAt: hhmm }));
          }
        };
        if (Lunch217.Guard) {
          await Lunch217.Guard.withSubmitLock('notify_paid_' + cfg.seatNo, notifyBtn, run, {
            loadingText: '傳送通知中...',
            errorText: '通知發送失敗，請稍後再試'
          });
        } else {
          await run();
        }
      });
    }

    return { status: badgeText, diffInfo: diffInfo };
  }

  /* =========================================================================
   * 5. 個人飲食偏好與忌口避雷設定（v3.2.0 定案第 49 項）
   * ========================================================================= */
  function getPreferences(seatNo) {
    const key = DIET_PREF_PREFIX + String(seatNo || getCurrentSeat().seatNo || 'guest');
    const saved = Lunch217.Safe ? Lunch217.Safe.storageGet(key, null) : null;
    if (saved && typeof saved === 'object') {
      return {
        avoidTags: Array.isArray(saved.avoidTags) ? saved.avoidTags : [],
        tasteTags: Array.isArray(saved.tasteTags) ? saved.tasteTags : [],
        customAvoidText: String(saved.customAvoidText || '')
      };
    }
    return { avoidTags: [], tasteTags: [], customAvoidText: '' };
  }

  function getAvoidKeywords(seatNo) {
    const prefs = getPreferences(seatNo);
    const keywords = new Set();
    prefs.avoidTags.forEach(function (tag) {
      (AVOID_KEYWORD_MAP[tag] || [tag]).forEach(function (kw) { keywords.add(kw); });
    });
    if (prefs.customAvoidText) {
      prefs.customAvoidText.split(/[,，、\s]+/).forEach(function (w) {
        if (w.trim()) keywords.add(w.trim());
      });
    }
    return Array.from(keywords);
  }

  function savePreferences(seatNo, prefs) {
    const s = String(seatNo || getCurrentSeat().seatNo || 'guest');
    const clean = {
      avoidTags: Array.isArray(prefs.avoidTags) ? prefs.avoidTags : [],
      tasteTags: Array.isArray(prefs.tasteTags) ? prefs.tasteTags : [],
      customAvoidText: Lunch217.Safe ? Lunch217.Safe.sanitizeText(prefs.customAvoidText || '', 60) : String(prefs.customAvoidText || '')
    };
    if (Lunch217.Safe) Lunch217.Safe.storageSet(DIET_PREF_PREFIX + s, clean);
    if (Lunch217.Events) {
      Lunch217.Events.emit('personal:preferences-changed', {
        seatNo: s,
        preferences: clean,
        avoidKeywords: getAvoidKeywords(s)
      });
    }
    return clean;
  }

  function renderPreferencesPanel(containerOrSelector, seatNo) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const targetSeat = String(seatNo || getCurrentSeat().seatNo || 'guest');

    function render() {
      const prefs = getPreferences(targetSeat);

      const avoidChips = DEFAULT_AVOID_TAGS.map(function (tag) {
        const active = prefs.avoidTags.indexOf(tag) !== -1;
        return '<button type="button" class="l217-cat-pill l217-pref-avoid' + (active ? ' is-active' : '') + '" data-tag="' + esc(tag) + '" style="padding:6px 12px;font-size:13px;">' + esc(tag) + '</button>';
      }).join('');

      const tasteChips = DEFAULT_TASTE_TAGS.map(function (tag) {
        const active = prefs.tasteTags.indexOf(tag) !== -1;
        return '<button type="button" class="l217-cat-pill l217-pref-taste' + (active ? ' is-active' : '') + '" data-tag="' + esc(tag) + '" style="padding:6px 12px;font-size:13px;">' + esc(tag) + '</button>';
      }).join('');

      host.innerHTML =
        '<section class="l217-status-card" aria-label="個人飲食偏好設定">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">' +
            '<div>' +
              '<h4 style="margin:0;font-size:16px;font-weight:700;">個人飲食與忌口偏好</h4>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">勾選後瀏覽菜單時會自動提供忌口提醒</div>' +
            '</div>' +
            '<button type="button" class="l217-btn l217-pref-reset" style="padding:5px 10px;font-size:12.5px;">恢復預設</button>' +
          '</div>' +

          '<div style="font-size:13px;font-weight:700;margin:10px 0 6px;">🚫 忌口／過敏避雷</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:7px;">' + avoidChips + '</div>' +

          '<div style="margin-top:10px;">' +
            '<input type="text" class="l217-pref-custom-avoid" value="' + esc(prefs.customAvoidText) + '" ' +
              'placeholder="其他不吃的食材（以頓號或空白分隔，例如：茄子、苦瓜）" ' +
              'style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
          '</div>' +

          '<div style="font-size:13px;font-weight:700;margin:14px 0 6px;">😋 常用口味偏好</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:7px;">' + tasteChips + '</div>' +
        '</section>';

      host.querySelectorAll('.l217-pref-avoid').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const tag = btn.getAttribute('data-tag');
          const idx = prefs.avoidTags.indexOf(tag);
          if (idx === -1) prefs.avoidTags.push(tag);
          else prefs.avoidTags.splice(idx, 1);
          savePreferences(targetSeat, prefs);
          if (Lunch217.UI) Lunch217.UI.toast('已更新忌口偏好', 'success', 1500);
          render();
        });
      });

      host.querySelectorAll('.l217-pref-taste').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const tag = btn.getAttribute('data-tag');
          const idx = prefs.tasteTags.indexOf(tag);
          if (idx === -1) prefs.tasteTags.push(tag);
          else prefs.tasteTags.splice(idx, 1);
          savePreferences(targetSeat, prefs);
          if (Lunch217.UI) Lunch217.UI.toast('已更新口味偏好', 'success', 1500);
          render();
        });
      });

      const customInput = host.querySelector('.l217-pref-custom-avoid');
      customInput.addEventListener('change', function () {
        prefs.customAvoidText = customInput.value.trim();
        savePreferences(targetSeat, prefs);
        if (Lunch217.UI) Lunch217.UI.toast('已儲存自訂忌口關鍵字', 'success', 1600);
      });

      host.querySelector('.l217-pref-reset').addEventListener('click', function () {
        savePreferences(targetSeat, { avoidTags: [], tasteTags: [], customAvoidText: '' });
        if (Lunch217.UI) Lunch217.UI.toast('已重設個人飲食偏好', 'info');
        render();
      });
    }

    render();
    return { refresh: render };
  }

  /* =========================================================================
   * 6. 歷史訂單「一鍵再點一次」、複製上週同日訂單與個人統計（定案第 16、101、117 項）
   * ========================================================================= */
  function findLastWeekSameDayOrder(historyOrders, referenceDateKey) {
    if (!Array.isArray(historyOrders) || !historyOrders.length) return null;
    const todayStr = referenceDateKey || (Lunch217.Time ? Lunch217.Time.getTodayKey() : '');
    const todayDate = todayStr ? new Date(todayStr + 'T12:00:00+08:00') : new Date();
    const targetWeekday = todayDate.getDay();

    // 優先找精準 7 天前的紀錄，否則退而求其次找最近一次同星期幾的訂單
    const sevenDaysAgo = new Date(todayDate.getTime() - 7 * 86400000);
    const exactKey = Lunch217.Time ? Lunch217.Time.getTodayKey(sevenDaysAgo) : '';

    const exact = historyOrders.find(function (o) {
      return o && o.dateKey === exactKey && o.status !== 'cancelled';
    });
    if (exact) return exact;

    const sorted = historyOrders.slice().sort(function (a, b) {
      return String(b.dateKey || '').localeCompare(String(a.dateKey || ''));
    });
    return sorted.find(function (o) {
      if (!o || !o.dateKey || o.dateKey === todayStr || o.status === 'cancelled') return false;
      const d = new Date(o.dateKey + 'T12:00:00+08:00');
      return !isNaN(d.getTime()) && d.getDay() === targetWeekday;
    }) || null;
  }

  function computePersonalStats(historyOrders) {
    const valid = (historyOrders || []).filter(function (o) { return o && o.status !== 'cancelled'; });
    const daySet = new Set();
    const restCount = Object.create(null);
    const dishCount = Object.create(null);
    let totalSpent = 0;

    valid.forEach(function (o) {
      if (o.dateKey) daySet.add(o.dateKey);
      const amt = Number(o.totalAmount || o.amount || 0);
      totalSpent = Lunch217.Money ? Lunch217.Money.add(totalSpent, amt) : (totalSpent + amt);
      if (o.restaurantName) {
        restCount[o.restaurantName] = (restCount[o.restaurantName] || 0) + 1;
      }
      (o.items || []).forEach(function (it) {
        const key = String(it.name || '');
        if (key) dishCount[key] = (dishCount[key] || 0) + Number(it.qty || 1);
      });
    });

    const topRestaurants = Object.keys(restCount)
      .map(function (k) { return { name: k, count: restCount[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);

    const topDishes = Object.keys(dishCount)
      .map(function (k) { return { name: k, count: dishCount[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 5);

    const days = daySet.size;
    return {
      orderDays: days,
      totalOrders: valid.length,
      totalSpent: totalSpent,
      avgSpent: days > 0 ? Math.round(totalSpent / days) : 0,
      topRestaurants: topRestaurants,
      topDishes: topDishes
    };
  }

  function renderHistoryPanel(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      orders: [],              // [{ id, dateKey, restaurantName, items: [{name, qty, unitPrice, optionsText, note}], totalAmount, isPaid, status }]
      currentPriceMap: {},     // 可選：{ "餐廳::餐名": 目前價格 } 用於顯示當時價格與現價對比
      onReorder: null          // (order) => void
    }, config || {});

    const state = {
      keyword: '',
      month: 'all',
      payFilter: 'all',
      sortDesc: true
    };

    function render() {
      const stats = computePersonalStats(cfg.orders);
      const lastWeekOrder = findLastWeekSameDayOrder(cfg.orders);

      const months = Array.from(new Set((cfg.orders || [])
        .map(function (o) { return String(o.dateKey || '').slice(0, 7); })
        .filter(Boolean))).sort().reverse();

      const filtered = (cfg.orders || []).filter(function (o) {
        if (state.month !== 'all' && String(o.dateKey || '').slice(0, 7) !== state.month) return false;
        if (state.payFilter === 'paid' && !o.isPaid) return false;
        if (state.payFilter === 'unpaid' && o.isPaid) return false;
        if (state.keyword) {
          const kw = state.keyword.toLowerCase();
          const itemsStr = (o.items || []).map(function (i) { return (i.name || '') + ' ' + (i.note || ''); }).join(' ');
          const hay = (String(o.restaurantName || '') + ' ' + itemsStr + ' ' + String(o.dateKey || '')).toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      }).sort(function (a, b) {
        const cmp = String(a.dateKey || '').localeCompare(String(b.dateKey || ''));
        return state.sortDesc ? -cmp : cmp;
      });

      const statsHtml =
        '<div class="l217-kpi-grid" style="margin-bottom:12px;">' +
          '<div class="l217-kpi-box"><div class="l217-kpi-label">累計訂餐天數</div><div class="l217-kpi-value">' + stats.orderDays + ' 天</div></div>' +
          '<div class="l217-kpi-box"><div class="l217-kpi-label">累計花費</div><div class="l217-kpi-value">' + esc(formatMoney(stats.totalSpent)) + '</div></div>' +
          '<div class="l217-kpi-box"><div class="l217-kpi-label">平均每餐</div><div class="l217-kpi-value">' + esc(formatMoney(stats.avgSpent)) + '</div></div>' +
          '<div class="l217-kpi-box"><div class="l217-kpi-label">最愛餐廳</div><div class="l217-kpi-value" style="font-size:15px;margin-top:8px;">' + esc(stats.topRestaurants[0] ? stats.topRestaurants[0].name : '尚無紀錄') + '</div></div>' +
        '</div>';

      const lastWeekBanner = lastWeekOrder && typeof cfg.onReorder === 'function'
        ? '<div class="l217-status-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--l217-accent-soft);">' +
            '<div style="font-size:13.5px;">' +
              '<strong>🔁 上週同日（' + esc(lastWeekOrder.dateKey) + '）您點了：</strong>' +
              esc(lastWeekOrder.restaurantName || '') + ' · ' +
              esc((lastWeekOrder.items || []).map(function (i) { return i.name; }).join('、')) +
            '</div>' +
            '<button type="button" class="l217-btn l217-btn-primary l217-btn-copy-last-week" style="padding:7px 12px;font-size:13px;">一鍵複製上週同日訂單</button>' +
          '</div>'
        : '';

      const controlsHtml =
        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">' +
          '<input type="search" class="l217-hist-kw" value="' + esc(state.keyword) + '" placeholder="搜尋餐廳或餐點..." ' +
            'style="flex:1 1 160px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
          '<select class="l217-hist-month" style="padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
            '<option value="all">全部月份</option>' +
            months.map(function (m) { return '<option value="' + esc(m) + '"' + (state.month === m ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') +
          '</select>' +
          '<select class="l217-hist-pay" style="padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
            '<option value="all"' + (state.payFilter === 'all' ? ' selected' : '') + '>全部付款狀態</option>' +
            '<option value="paid"' + (state.payFilter === 'paid' ? ' selected' : '') + '>已繳費</option>' +
            '<option value="unpaid"' + (state.payFilter === 'unpaid' ? ' selected' : '') + '>未繳費</option>' +
          '</select>' +
          '<button type="button" class="l217-btn l217-hist-sort" style="padding:8px 12px;font-size:13px;">' + (state.sortDesc ? '最新在前 ↓' : '最舊在前 ↑') + '</button>' +
        '</div>';

      const listHtml = filtered.length
        ? filtered.map(function (order, idx) {
            const oid = String(order.id || idx);
            const itemsDetail = (order.items || []).map(function (it) {
              const pKey = (order.restaurantName || '') + '::' + (it.name || '');
              const curPrice = cfg.currentPriceMap[pKey];
              const priceDiffTag = curPrice && Number(curPrice) !== Number(it.unitPrice)
                ? ' <span class="l217-badge is-warn">現價 ' + esc(formatMoney(curPrice)) + '</span>'
                : '';
              const opt = it.optionsText ? '（' + esc(it.optionsText) + '）' : '';
              const note = it.note ? ' [備註：' + esc(it.note) + ']' : '';
              return '<div style="font-size:13.5px;line-height:1.55;">• ' + esc(it.name) + ' ×' + Number(it.qty || 1) + opt + note + priceDiffTag + '</div>';
            }).join('');

            const payBadge = order.status === 'cancelled'
              ? '<span class="l217-badge is-danger">已取消</span>'
              : (order.isPaid ? '<span class="l217-badge is-success">已繳費</span>' : '<span class="l217-badge is-warn">未繳費</span>');

            return (
              '<article class="l217-status-card" style="margin:10px 0;">' +
                '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
                  '<div><strong>' + esc(order.dateKey) + '</strong> · ' + esc(order.restaurantName || '未指定餐廳') + '</div>' +
                  '<div style="display:flex;align-items:center;gap:8px;">' +
                    payBadge +
                    '<strong>' + esc(formatMoney(order.totalAmount || order.amount || 0)) + '</strong>' +
                  '</div>' +
                '</div>' +
                itemsDetail +
                (typeof cfg.onReorder === 'function' && order.status !== 'cancelled'
                  ? '<div style="margin-top:10px;text-align:right;">' +
                      '<button type="button" class="l217-btn l217-btn-primary l217-btn-reorder" data-order-idx="' + idx + '" data-order-id="' + esc(oid) + '" style="padding:6px 12px;font-size:13px;">🔁 一鍵再點一次</button>' +
                    '</div>'
                  : '') +
              '</article>'
            );
          }).join('')
        : '<div class="l217-status-card" style="text-align:center;color:var(--l217-text-secondary);padding:24px;">目前查無符合條件的歷史訂單</div>';

      host.innerHTML = statsHtml + lastWeekBanner + controlsHtml + listHtml;

      const copyLastWeekBtn = host.querySelector('.l217-btn-copy-last-week');
      if (copyLastWeekBtn && lastWeekOrder) {
        copyLastWeekBtn.addEventListener('click', function () {
          cfg.onReorder(lastWeekOrder);
          if (Lunch217.UI) Lunch217.UI.toast('已帶入上週同日餐點與客製設定', 'success');
        });
      }

      const kwEl = host.querySelector('.l217-hist-kw');
      kwEl.addEventListener('change', function () { state.keyword = kwEl.value.trim(); render(); });

      const monthEl = host.querySelector('.l217-hist-month');
      monthEl.addEventListener('change', function () { state.month = monthEl.value; render(); });

      const payEl = host.querySelector('.l217-hist-pay');
      payEl.addEventListener('change', function () { state.payFilter = payEl.value; render(); });

      host.querySelector('.l217-hist-sort').addEventListener('click', function () {
        state.sortDesc = !state.sortDesc;
        render();
      });

      host.querySelectorAll('.l217-btn-reorder').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const idx = Number(btn.getAttribute('data-order-idx'));
          const target = filtered[idx];
          if (target && typeof cfg.onReorder === 'function') {
            cfg.onReorder(target);
            if (Lunch217.UI) Lunch217.UI.toast('已將歷史訂單品項與客製設定帶回點餐流程', 'success');
          }
        });
      });
    }

    render();
    return {
      refresh: function (nextOrders) {
        if (Array.isArray(nextOrders)) cfg.orders = nextOrders;
        render();
      }
    };
  }

  Lunch217.PersonalAccount = {
    getCurrentSeat: getCurrentSeat,
    setCurrentSeat: setCurrentSeat,
    renderSeatIdentityBar: renderSeatIdentityBar,
    renderAdminCancelBanner: renderAdminCancelBanner,
    convergeBackupBoard: convergeBackupBoard,
    renderPaymentStatusCard: renderPaymentStatusCard,
    getPreferences: getPreferences,
    getAvoidKeywords: getAvoidKeywords,
    savePreferences: savePreferences,
    renderPreferencesPanel: renderPreferencesPanel,
    findLastWeekSameDayOrder: findLastWeekSameDayOrder,
    computePersonalStats: computePersonalStats,
    renderHistoryPanel: renderHistoryPanel
  };
})(window);
