/**
 * 217 午餐訂購系統 v3.2.0 - 客製化頁面純粹化、草稿記憶與確認訂單防呆模組
 * 路徑：js/customize-checkout.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const DRAFT_KEY_PREFIX = 'order_draft_seat_';
  const PREF_OPT_KEY_PREFIX = 'custom_pref_seat_';
  const NOTE_PHRASES_KEY = 'custom_note_phrases_v320';

  const DEFAULT_NOTE_PHRASES = [
    '少飯', '飯多', '不加蔥', '不要香菜', '不加辣', '微辣', '湯麵分開', '醬料另包', '少油少鹽'
  ];

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  function formatMoney(n) {
    return Lunch217.Money ? Lunch217.Money.format(n) : '$' + Number(n || 0);
  }

  /* =========================================================================
   * 1. 草稿自動暫存／跨餐廳提醒／口味預設記憶
   * ========================================================================= */
  function saveDraft(seatNo, draftData) {
    if (!Lunch217.Safe) return false;
    const payload = {
      seatNo: String(seatNo || ''),
      dateKey: Lunch217.Time ? Lunch217.Time.getTodayKey() : '',
      savedAt: new Date().toISOString(),
      data: draftData
    };
    return Lunch217.Safe.storageSet(DRAFT_KEY_PREFIX + String(seatNo || 'guest'), payload);
  }

  function loadDraft(seatNo) {
    if (!Lunch217.Safe) return null;
    const saved = Lunch217.Safe.storageGet(DRAFT_KEY_PREFIX + String(seatNo || 'guest'), null);
    if (!saved || !saved.data) return null;
    const today = Lunch217.Time ? Lunch217.Time.getTodayKey() : '';
    if (today && saved.dateKey && saved.dateKey !== today) {
      clearDraft(seatNo);
      return null;
    }
    return saved;
  }

  function clearDraft(seatNo) {
    if (Lunch217.Safe) {
      Lunch217.Safe.storageRemove(DRAFT_KEY_PREFIX + String(seatNo || 'guest'));
    }
  }

  /**
   * 記憶該座號的客製化偏好（例如甜度、冰塊、辣度、加料），下次同類群組自動預填
   */
  function rememberCustomPreferences(seatNo, groupKeyValueMap) {
    if (!Lunch217.Safe || !groupKeyValueMap || typeof groupKeyValueMap !== 'object') return;
    const key = PREF_OPT_KEY_PREFIX + String(seatNo || 'guest');
    const prev = Lunch217.Safe.storageGet(key, {});
    const merged = Object.assign({}, prev, groupKeyValueMap);
    Lunch217.Safe.storageSet(key, merged);
  }

  function getCustomPreferences(seatNo) {
    if (!Lunch217.Safe) return {};
    return Lunch217.Safe.storageGet(PREF_OPT_KEY_PREFIX + String(seatNo || 'guest'), {}) || {};
  }

  function getQuickNotePhrases() {
    if (!Lunch217.Safe) return DEFAULT_NOTE_PHRASES.slice();
    const list = Lunch217.Safe.storageGet(NOTE_PHRASES_KEY, null);
    return Array.isArray(list) && list.length ? list : DEFAULT_NOTE_PHRASES.slice();
  }

  function saveQuickNotePhrases(phrases) {
    if (!Lunch217.Safe || !Array.isArray(phrases)) return;
    const cleaned = phrases
      .map(function (p) { return Lunch217.Safe.sanitizeText(p, 20); })
      .filter(Boolean);
    Lunch217.Safe.storageSet(NOTE_PHRASES_KEY, cleaned);
  }

  /* =========================================================================
   * 2. 客製化頁面純粹化（v3.2.0 定案第 1 項）
   *    - 隱藏既有頁面上的主餐垃圾桶按鈕（不刪除原本 DOM 事件，確保安全）
   *    - 提供單份「重設選項」、整頁「全部清除客製化」與「返回修改」按鈕文案統一
   * ========================================================================= */
  function purifyCustomizePage(rootOrSelector, options) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document);
    if (!root) return;

    const opts = Object.assign({
      trashButtonSelectors: [
        '.btn-delete-item',
        '.btn-remove-main-dish',
        '[data-action="remove-main-dish"]',
        'button[title*="刪除主餐"]',
        'button[aria-label*="刪除"]'
      ],
      backButtonSelectors: [
        '.btn-back-add',
        '[data-action="back-to-menu"]'
      ],
      toolbarMountSelector: '',
      onResetSingle: null,
      onClearAllCustom: null,
      onBackToModify: null
    }, options || {});

    // 1) 隱藏主餐垃圾桶按鈕，改由左下角「返回修改」統一調整主餐
    opts.trashButtonSelectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (btn) {
        btn.style.display = 'none';
        btn.setAttribute('aria-hidden', 'true');
        btn.dataset.l217PurifiedHidden = '1';
      });
    });

    // 2) 將「返回加點」文案全面改為「返回修改」
    opts.backButtonSelectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (btn) {
        if (/返回加點/.test(btn.textContent || '')) {
          btn.textContent = btn.textContent.replace(/返回加點/g, '返回修改');
        }
      });
    });

    // 3) 若指定工具列掛載點，插入單份重設與全部清除客製化工具列
    if (opts.toolbarMountSelector) {
      const mount = root.querySelector(opts.toolbarMountSelector);
      if (mount) {
        mount.innerHTML =
          '<div class="l217-custom-toolbar">' +
            '<span style="font-size:13px;color:var(--l217-text-secondary);">如需增減主餐，請使用左下角「<strong>返回修改</strong>」</span>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
              (typeof opts.onResetSingle === 'function'
                ? '<button type="button" class="l217-btn l217-btn-reset-single" style="padding:6px 12px;font-size:13px;">↺ 重設此份選項</button>'
                : '') +
              (typeof opts.onClearAllCustom === 'function'
                ? '<button type="button" class="l217-btn l217-btn-clear-all-custom" style="padding:6px 12px;font-size:13px;color:var(--l217-danger);border-color:#fca5a5;">🧹 全部清除客製化</button>'
                : '') +
            '</div>' +
          '</div>';

        const resetBtn = mount.querySelector('.l217-btn-reset-single');
        if (resetBtn) {
          resetBtn.addEventListener('click', function () {
            opts.onResetSingle();
            if (Lunch217.UI) Lunch217.UI.toast('已重設此份餐點的客製化選項', 'info');
          });
        }

        const clearAllBtn = mount.querySelector('.l217-btn-clear-all-custom');
        if (clearAllBtn) {
          clearAllBtn.addEventListener('click', async function () {
            const ok = Lunch217.Guard
              ? (await Lunch217.Guard.confirmAction({
                  title: '全部清除客製化選項？',
                  message: '這會清除本頁所有餐點已勾選的加料、口味與備註（不會刪除已選主餐）。',
                  confirmText: '確定清除',
                  cancelText: '取消',
                  danger: true
                })).confirmed
              : global.confirm('確定要清除本頁全部客製化選項嗎？');
            if (!ok) return;
            opts.onClearAllCustom();
            if (Lunch217.UI) Lunch217.UI.toast('已清除本頁所有客製化選項', 'success');
          });
        }
      }
    }
  }

  /* =========================================================================
   * 3. 備註字數計數＋常用客製化片語快捷列（v3.2.0 定案第 43 項）
   * ========================================================================= */
  function enhanceNoteInput(textareaOrSelector, options) {
    const ta = typeof textareaOrSelector === 'string'
      ? document.querySelector(textareaOrSelector)
      : textareaOrSelector;
    if (!ta || ta.dataset.l217NoteEnhanced === '1') return null;
    ta.dataset.l217NoteEnhanced = '1';

    const opts = Object.assign({
      maxLength: 80,
      phrases: getQuickNotePhrases()
    }, options || {});

    ta.setAttribute('maxlength', String(opts.maxLength));

    const helper = document.createElement('div');
    helper.className = 'l217-note-helper';
    helper.style.cssText = 'margin-top:6px;';

    const counterRow = document.createElement('div');
    counterRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--l217-text-secondary);margin-bottom:6px;';
    counterRow.innerHTML =
      '<span>點選下方片語可快速填入備註</span>' +
      '<span class="l217-note-count">0 / ' + opts.maxLength + '</span>';

    const chipBox = document.createElement('div');
    chipBox.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';

    opts.phrases.forEach(function (phrase) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '+ ' + phrase;
      btn.style.cssText = 'padding:4px 10px;border-radius:999px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:12.5px;cursor:pointer;';
      btn.addEventListener('click', function () {
        const cur = ta.value.trim();
        if (cur.indexOf(phrase) !== -1) return;
        const next = cur ? (cur + '、' + phrase) : phrase;
        if (next.length > opts.maxLength) {
          if (Lunch217.UI) Lunch217.UI.toast('備註已達字數上限 (' + opts.maxLength + ' 字)', 'warn');
          return;
        }
        ta.value = next;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.focus();
      });
      chipBox.appendChild(btn);
    });

    helper.appendChild(counterRow);
    helper.appendChild(chipBox);
    ta.insertAdjacentElement('afterend', helper);

    const countEl = counterRow.querySelector('.l217-note-count');
    function updateCount() {
      const len = (ta.value || '').length;
      countEl.textContent = len + ' / ' + opts.maxLength;
      countEl.style.color = len >= opts.maxLength ? 'var(--l217-danger)' : 'var(--l217-text-secondary)';
    }

    ta.addEventListener('input', updateCount);
    updateCount();

    return { updateCount: updateCount };
  }

  /* =========================================================================
   * 4. 必填客製化選項檢核與自動捲動定位（v3.2.0 定案第 40 項）
   * ========================================================================= */
  function validateRequiredGroups(containerOrSelector) {
    const root = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!root) return { valid: true };

    const groups = root.querySelectorAll('[data-required-group="true"], .l217-required-group');
    for (let i = 0; i < groups.length; i++) {
      const grp = groups[i];
      const checked = grp.querySelector('input:checked');
      const selected = grp.querySelector('select');
      const hasSelectVal = selected ? Boolean(selected.value) : false;
      if (!checked && !hasSelectVal) {
        const title = grp.getAttribute('data-group-label') || '必填客製化選項';
        if (Lunch217.UI) {
          Lunch217.UI.scrollToInvalidField(grp, '請先選擇「' + title + '」');
        }
        return { valid: false, missingGroup: grp, label: title };
      }
    }
    return { valid: true };
  }

  /* =========================================================================
   * 5. 跨餐廳切換防呆提醒（v3.2.0 定案第 46 項）
   * ========================================================================= */
  async function confirmRestaurantSwitch(currentRestName, nextRestName, currentCount) {
    if (!currentCount || currentCount <= 0 || currentRestName === nextRestName) {
      return true;
    }
    if (Lunch217.Guard) {
      const res = await Lunch217.Guard.confirmAction({
        title: '切換餐廳提醒',
        message: '您目前在「' + currentRestName + '」已暫存 ' + currentCount + ' 份餐點。\n切換至「' + nextRestName + '」將會清空目前的暫存點餐內容，確定要切換嗎？',
        confirmText: '確定切換',
        cancelText: '留在原餐廳',
        danger: true
      });
      return res.confirmed;
    }
    return global.confirm('目前已有 ' + currentCount + ' 份暫存餐點，確定要切換至「' + nextRestName + '」嗎？');
  }

  /* =========================================================================
   * 6. 「確認訂單」頁改良：逐列單價 × 數量 ＝ 小計、同日重複提醒、防連點送出
   *    （v3.2.0 定案第 13、21、25、50、58 項）
   * ========================================================================= */
  function normalizeOrderItems(items) {
    return (items || []).map(function (it) {
      const qty = Math.max(1, Number(it.qty || it.quantity || 1));
      const basePrice = Number(it.unitPrice !== undefined ? it.unitPrice : (it.price || 0));
      const addonPrice = Number(it.addonPrice || 0);
      const effectiveUnit = Lunch217.Money ? Lunch217.Money.add(basePrice, addonPrice) : (basePrice + addonPrice);
      const subtotal = Lunch217.Money ? Lunch217.Money.multiply(effectiveUnit, qty) : (effectiveUnit * qty);

      return {
        name: String(it.name || '未命名餐點'),
        restaurantName: String(it.restaurantName || ''),
        qty: qty,
        unitPrice: effectiveUnit,
        subtotal: subtotal,
        optionsText: Array.isArray(it.options) ? it.options.join('、') : String(it.optionsText || it.options || ''),
        note: String(it.note || '')
      };
    });
  }

  function renderConfirmOrderPanel(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      seatNo: '',
      studentName: '',
      restaurantName: '',
      dateKey: Lunch217.Time ? Lunch217.Time.getTodayKey() : '',
      items: [],
      hasExistingOrderToday: false,
      existingOrderAction: 'replace', // 'replace' (覆蓋更新) | 'append' (額外新增)
      onBackToModify: null,
      onSubmitOrder: null // async (summary) => ({ ok: true, orderId })
    }, config || {});

    const normalized = normalizeOrderItems(cfg.items);
    const totalQty = normalized.reduce(function (acc, it) { return acc + it.qty; }, 0);
    const totalAmount = Lunch217.Money
      ? Lunch217.Money.sum(normalized.map(function (it) { return it.subtotal; }))
      : normalized.reduce(function (acc, it) { return acc + it.subtotal; }, 0);

    const duplicateNoticeHtml = cfg.hasExistingOrderToday
      ? '<div style="margin-bottom:12px;padding:10px 12px;border-radius:10px;background:var(--l217-info-bg);color:var(--l217-info);font-size:13px;font-weight:600;line-height:1.5;">' +
          (cfg.existingOrderAction === 'append'
            ? 'ℹ️ 提醒：您今日已有既有訂單，本次送出將「新增」一筆餐點紀錄。'
            : 'ℹ️ 提醒：您今日已有既有訂單，本次送出將「更新並覆蓋」您今日原本的訂單內容。') +
        '</div>'
      : '';

    const linesHtml = normalized.map(function (it, idx) {
      const detailParts = [];
      if (it.optionsText) detailParts.push('客製：' + esc(it.optionsText));
      if (it.note) detailParts.push('備註：' + esc(it.note));

      return (
        '<div class="l217-confirm-line">' +
          '<div class="l217-confirm-line-head">' +
            '<div class="l217-confirm-item-title">' + (idx + 1) + '. ' + esc(it.name) + '</div>' +
            '<div class="l217-confirm-math">' +
              esc(formatMoney(it.unitPrice)) + ' × ' + it.qty + ' ＝ <strong>' + esc(formatMoney(it.subtotal)) + '</strong>' +
            '</div>' +
          '</div>' +
          (detailParts.length
            ? '<div class="l217-confirm-options">' + detailParts.join('<br>') + '</div>'
            : '') +
        '</div>'
      );
    }).join('');

    const seatLabel = cfg.seatNo ? (cfg.seatNo + ' 號' + (cfg.studentName ? ' ' + cfg.studentName : '')) : '未指定座號';

    host.innerHTML =
      '<section class="l217-confirm-card" aria-label="確認訂單明細">' +
        '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">' +
          '<div>' +
            '<h3 style="margin:0;font-size:17px;font-weight:800;">確認今日訂單</h3>' +
            '<div style="font-size:13px;color:var(--l217-text-secondary);margin-top:2px;">' +
              esc(cfg.dateKey) + ' · ' + esc(seatLabel) + (cfg.restaurantName ? ' · ' + esc(cfg.restaurantName) : '') +
            '</div>' +
          '</div>' +
          '<span class="l217-badge is-info">共 ' + totalQty + ' 份</span>' +
        '</div>' +

        duplicateNoticeHtml +
        '<div>' + (linesHtml || '<div style="padding:14px 0;color:var(--l217-text-secondary);">目前沒有選購品項</div>') + '</div>' +

        '<div class="l217-confirm-total-bar">' +
          '<span>應付總金額（' + totalQty + ' 份）</span>' +
          '<span class="l217-confirm-total-amount">' + esc(formatMoney(totalAmount)) + '</span>' +
        '</div>' +

        '<div class="l217-change-reminder">🪙 請記得自備剛好零錢交給午餐負責人，加快班級收款核對速度。</div>' +

        '<div class="l217-confirm-actions">' +
          '<button type="button" class="l217-btn l217-confirm-back">← 返回修改</button>' +
          '<button type="button" class="l217-btn l217-btn-primary l217-confirm-submit"' + (!normalized.length ? ' disabled style="opacity:0.45;"' : '') + '>確認送出訂單</button>' +
        '</div>' +
      '</section>';

    const backBtn = host.querySelector('.l217-confirm-back');
    const submitBtn = host.querySelector('.l217-confirm-submit');

    backBtn.addEventListener('click', function () {
      if (typeof cfg.onBackToModify === 'function') {
        cfg.onBackToModify();
      }
    });

    submitBtn.addEventListener('click', async function () {
      if (!normalized.length || typeof cfg.onSubmitOrder !== 'function') return;

      const summary = {
        seatNo: cfg.seatNo,
        studentName: cfg.studentName,
        restaurantName: cfg.restaurantName,
        dateKey: cfg.dateKey,
        items: normalized,
        totalQty: totalQty,
        totalAmount: totalAmount,
        submittedAt: Lunch217.Time ? Lunch217.Time.getHHMM() : ''
      };

      // 防連點鎖定保護
      if (Lunch217.Guard) {
        const res = await Lunch217.Guard.withSubmitLock(
          'order_submit_' + cfg.seatNo,
          submitBtn,
          async function () { return await cfg.onSubmitOrder(summary); },
          { loadingText: '送出訂單中...', errorText: '送出失敗，您的品項已保留，請稍後重試' }
        );
        if (res.ok && res.result !== false) {
          clearDraft(cfg.seatNo);
          renderOrderReceiptCard(host, summary, res.result);
        }
      } else {
        submitBtn.disabled = true;
        try {
          const out = await cfg.onSubmitOrder(summary);
          if (out !== false) {
            clearDraft(cfg.seatNo);
            renderOrderReceiptCard(host, summary, out);
          }
        } finally {
          submitBtn.disabled = false;
        }
      }
    });

    return { totalQty: totalQty, totalAmount: totalAmount, items: normalized };
  }

  /* =========================================================================
   * 7. 下單完成「今日訂單摘要回執卡」（v3.2.0 定案第 50 項）
   * ========================================================================= */
  function renderOrderReceiptCard(containerOrSelector, summary, submitResult) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host || !summary) return;

    const linesText = (summary.items || []).map(function (it) {
      const opt = it.optionsText ? '（' + it.optionsText + '）' : '';
      const note = it.note ? ' [' + it.note + ']' : '';
      return it.name + opt + note + ' ×' + it.qty + ' = ' + formatMoney(it.subtotal);
    }).join('\n');

    const copyPayload =
      '【217 午餐訂單回執】\n' +
      '日期：' + summary.dateKey + '（' + (summary.submittedAt || '') + ' 送出）\n' +
      '座號：' + summary.seatNo + ' 號\n' +
      (summary.restaurantName ? '餐廳：' + summary.restaurantName + '\n' : '') +
      linesText + '\n' +
      '合計：' + summary.totalQty + ' 份，共 ' + formatMoney(summary.totalAmount);

    host.innerHTML =
      '<section class="l217-confirm-card" style="border-color:#86efac;">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">' +
          '<span style="font-size:24px;">✅</span>' +
          '<div>' +
            '<h3 style="margin:0;font-size:17px;font-weight:800;color:var(--l217-success);">訂單送出成功</h3>' +
            '<div style="font-size:12.5px;color:var(--l217-text-secondary);">' +
              esc(summary.dateKey) + ' ' + esc(summary.submittedAt || '') + ' · ' + esc(summary.seatNo) + ' 號' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div style="background:var(--l217-surface-muted);border-radius:12px;padding:12px;font-size:13.5px;line-height:1.65;white-space:pre-line;">' +
          esc(linesText) +
        '</div>' +

        '<div class="l217-confirm-total-bar" style="margin-top:12px;padding-top:12px;">' +
          '<span>今日應付金額</span>' +
          '<span class="l217-confirm-total-amount">' + esc(formatMoney(summary.totalAmount)) + '</span>' +
        '</div>' +

        '<div class="l217-confirm-actions">' +
          '<button type="button" class="l217-btn l217-receipt-copy">📋 複製訂單摘要</button>' +
          (submitResult && typeof submitResult.onViewOrder === 'function'
            ? '<button type="button" class="l217-btn l217-btn-primary l217-receipt-view">查看今日訂單狀態</button>'
            : '') +
        '</div>' +
      '</section>';

    host.querySelector('.l217-receipt-copy').addEventListener('click', function () {
      if (Lunch217.UI) Lunch217.UI.copyText(copyPayload, '已複製今日訂單摘要');
    });

    const viewBtn = host.querySelector('.l217-receipt-view');
    if (viewBtn && submitResult && typeof submitResult.onViewOrder === 'function') {
      viewBtn.addEventListener('click', submitResult.onViewOrder);
    }
  }

  Lunch217.CustomizeCheckout = {
    saveDraft: saveDraft,
    loadDraft: loadDraft,
    clearDraft: clearDraft,
    rememberCustomPreferences: rememberCustomPreferences,
    getCustomPreferences: getCustomPreferences,
    getQuickNotePhrases: getQuickNotePhrases,
    saveQuickNotePhrases: saveQuickNotePhrases,
    purifyCustomizePage: purifyCustomizePage,
    enhanceNoteInput: enhanceNoteInput,
    validateRequiredGroups: validateRequiredGroups,
    confirmRestaurantSwitch: confirmRestaurantSwitch,
    normalizeOrderItems: normalizeOrderItems,
    renderConfirmOrderPanel: renderConfirmOrderPanel,
    renderOrderReceiptCard: renderOrderReceiptCard
  };
})(window);
