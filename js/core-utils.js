/**
 * 217 午餐訂購系統 v3.2.0 - 共用基礎工具核心 (js/core-utils.js)
 * 原則：只增不減、不覆蓋既有全域函式，統一掛載於 window.Lunch217
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const ENV = global.LUNCH_217_ENV || {
    version: '3.2.0',
    buildDate: '2026-12-06',
    className: '217',
    isTestMode: false,
    resolveDbPath: function (p) { return String(p || '').replace(/^\/+/, ''); }
  };

  Lunch217.Version = ENV.version || '3.2.0';
  Lunch217.BuildDate = ENV.buildDate || '2026-12-06';
  Lunch217.Env = ENV;

  /* =========================================================================
   * 1. 輕量事件匯流排 (Pub/Sub) - 模組間解耦通訊
   * ========================================================================= */
  const _listeners = Object.create(null);

  Lunch217.Events = {
    on: function (eventName, handler) {
      if (typeof handler !== 'function') return function () {};
      if (!_listeners[eventName]) _listeners[eventName] = [];
      _listeners[eventName].push(handler);
      return function unsubscribe() {
        Lunch217.Events.off(eventName, handler);
      };
    },
    off: function (eventName, handler) {
      const list = _listeners[eventName];
      if (!list) return;
      const idx = list.indexOf(handler);
      if (idx !== -1) list.splice(idx, 1);
    },
    emit: function (eventName, payload) {
      const list = _listeners[eventName];
      if (!list || !list.length) return;
      list.slice().forEach(function (fn) {
        try {
          fn(payload);
        } catch (err) {
          console.error('[Lunch217.Events] handler error on ' + eventName, err);
        }
      });
    }
  };

  /* =========================================================================
   * 2. 安全渲染、防 XSS 與本機儲存工具
   * ========================================================================= */
  const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;'
  };

  Lunch217.Safe = {
    escapeHtml: function (str) {
      if (str === null || str === undefined) return '';
      return String(str).replace(/[&<>"'`]/g, function (ch) {
        return HTML_ESCAPE_MAP[ch];
      });
    },
    sanitizeText: function (str, maxLen) {
      const clean = String(str === null || str === undefined ? '' : str)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .trim();
      if (typeof maxLen === 'number' && maxLen > 0 && clean.length > maxLen) {
        return clean.slice(0, maxLen);
      }
      return clean;
    },
    jsonParse: function (raw, fallback) {
      if (raw === null || raw === undefined || raw === '') return fallback;
      try {
        return JSON.parse(raw);
      } catch (_) {
        return fallback;
      }
    },
    storageGet: function (key, fallback) {
      try {
        const raw = global.localStorage.getItem('l217_' + key);
        if (raw === null) return fallback;
        return Lunch217.Safe.jsonParse(raw, fallback);
      } catch (_) {
        return fallback;
      }
    },
    storageSet: function (key, value) {
      try {
        global.localStorage.setItem('l217_' + key, JSON.stringify(value));
        return true;
      } catch (err) {
        console.warn('[Lunch217.Safe] localStorage write failed:', err);
        return false;
      }
    },
    storageRemove: function (key) {
      try {
        global.localStorage.removeItem('l217_' + key);
        return true;
      } catch (_) {
        return false;
      }
    }
  };

  /* =========================================================================
   * 3. 金額精準計算與差額試算（避免 JS 浮點誤差）
   * ========================================================================= */
  function toNumber(val) {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }

  Lunch217.Money = {
    toCents: function (amount) {
      return Math.round(toNumber(amount) * 100);
    },
    fromCents: function (cents) {
      return Math.round(cents) / 100;
    },
    add: function (a, b) {
      return this.fromCents(this.toCents(a) + this.toCents(b));
    },
    subtract: function (a, b) {
      return this.fromCents(this.toCents(a) - this.toCents(b));
    },
    multiply: function (unitPrice, qty) {
      return this.fromCents(Math.round(this.toCents(unitPrice) * toNumber(qty)));
    },
    sum: function (list) {
      if (!Array.isArray(list)) return 0;
      const totalCents = list.reduce(function (acc, item) {
        return acc + Lunch217.Money.toCents(item);
      }, 0);
      return this.fromCents(totalCents);
    },
    format: function (amount, withSymbol) {
      const num = toNumber(amount);
      const isInt = Math.abs(num - Math.round(num)) < 1e-6;
      const formatted = isInt
        ? Math.round(num).toLocaleString('zh-TW')
        : num.toLocaleString('zh-TW', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      return withSymbol === false ? formatted : '$' + formatted;
    },
    /**
     * 計算實付與應付的差額（用於改單、轉備案、多退少補）
     * @param {number} oldAmount 原本應付或已繳金額
     * @param {number} newAmount 調整後應付金額
     */
    calcDiff: function (oldAmount, newAmount) {
      const diff = this.subtract(newAmount, oldAmount);
      if (diff > 0) {
        return {
          diff: diff,
          abs: diff,
          status: 'need_pay',
          label: '待補差額 +' + this.format(diff)
        };
      }
      if (diff < 0) {
        const abs = Math.abs(diff);
        return {
          diff: diff,
          abs: abs,
          status: 'need_refund',
          label: '待退差額 -' + this.format(abs)
        };
      }
      return {
        diff: 0,
        abs: 0,
        status: 'even',
        label: '無差額'
      };
    }
  };

  /* =========================================================================
   * 4. 日期、台北時間校準、跨日偵測與截單倒數
   * ========================================================================= */
  const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  let _lastKnownDateKey = null;
  let _rolloverTimer = null;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  Lunch217.Time = {
    /**
     * 取得目前台灣時間（UTC+8）各欄位，避免使用者裝置時區跑掉造成誤判
     */
    getTaipeiParts: function (dateInput) {
      const d = dateInput ? new Date(dateInput) : new Date();
      try {
        const fmt = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Taipei',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
          weekday: 'short'
        });
        const parts = {};
        fmt.formatToParts(d).forEach(function (p) {
          parts[p.type] = p.value;
        });
        const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
        const hour = parts.hour === '24' ? 0 : Number(parts.hour);
        return {
          year: Number(parts.year),
          month: Number(parts.month),
          day: Number(parts.day),
          hour: hour,
          minute: Number(parts.minute),
          second: Number(parts.second),
          weekday: wdMap[parts.weekday] !== undefined ? wdMap[parts.weekday] : d.getDay()
        };
      } catch (_) {
        return {
          year: d.getFullYear(),
          month: d.getMonth() + 1,
          day: d.getDate(),
          hour: d.getHours(),
          minute: d.getMinutes(),
          second: d.getSeconds(),
          weekday: d.getDay()
        };
      }
    },
    getTodayKey: function (dateInput) {
      const p = this.getTaipeiParts(dateInput);
      return p.year + '-' + pad2(p.month) + '-' + pad2(p.day);
    },
    getHHMM: function (dateInput) {
      const p = this.getTaipeiParts(dateInput);
      return pad2(p.hour) + ':' + pad2(p.minute);
    },
    getWeekdayInfo: function (dateInput) {
      const p = this.getTaipeiParts(dateInput);
      return {
        index: p.weekday,
        label: WEEKDAY_LABELS[p.weekday],
        isWeekend: p.weekday === 0 || p.weekday === 6
      };
    },
    /**
     * 計算距離今日截單時間 (HH:MM) 的倒數狀態
     */
    getCutoffCountdown: function (cutoffHHMM) {
      const str = String(cutoffHHMM || ENV.defaultCutoffTime || '10:00');
      const match = str.match(/^(\d{1,2}):(\d{2})$/);
      if (!match) {
        return { valid: false, isPassed: false, remainingSec: 0, label: '未設定截單時間' };
      }
      const targetH = Number(match[1]);
      const targetM = Number(match[2]);
      const now = this.getTaipeiParts();
      const nowSec = now.hour * 3600 + now.minute * 60 + now.second;
      const targetSec = targetH * 3600 + targetM * 60;
      const diffSec = targetSec - nowSec;

      if (diffSec <= 0) {
        return {
          valid: true,
          isPassed: true,
          remainingSec: 0,
          isUrgent15: false,
          isUrgent5: false,
          label: '今日已截單'
        };
      }

      const h = Math.floor(diffSec / 3600);
      const m = Math.floor((diffSec % 3600) / 60);
      const s = diffSec % 60;
      const label = h > 0
        ? '距截單 ' + h + ' 小時 ' + pad2(m) + ' 分 ' + pad2(s) + ' 秒'
        : '距截單 ' + pad2(m) + ' 分 ' + pad2(s) + ' 秒';

      return {
        valid: true,
        isPassed: false,
        remainingSec: diffSec,
        isUrgent15: diffSec <= 15 * 60,
        isUrgent5: diffSec <= 5 * 60,
        label: label
      };
    },
    /**
     * 啟動跨日偵測（每 30 秒檢查一次日期是否跨過午夜）
     */
    startDateRolloverWatcher: function () {
      _lastKnownDateKey = this.getTodayKey();
      if (_rolloverTimer) return;
      _rolloverTimer = global.setInterval(function () {
        const current = Lunch217.Time.getTodayKey();
        if (_lastKnownDateKey && current !== _lastKnownDateKey) {
          const prev = _lastKnownDateKey;
          _lastKnownDateKey = current;
          Lunch217.Events.emit('time:date-rollover', { prevDate: prev, currentDate: current });
          Lunch217.UI.toast('日期已切換至 ' + current + '，建議重新整理檢視今日資料', 'info', 6000);
        }
      }, 30000);
    }
  };

  /* =========================================================================
   * 5. 防連點鎖定與高風險操作二次確認 (Guard)
   * ========================================================================= */
  const _activeLocks = Object.create(null);

  Lunch217.Guard = {
    isLocked: function (key) {
      return Boolean(_activeLocks[key]);
    },
    /**
     * 送出防連點保護（同時鎖定按鈕並顯示處理中文字，完成後自動復原）
     */
    withSubmitLock: async function (key, btnEl, asyncFn, options) {
      const opts = options || {};
      const lockKey = String(key || 'default_submit');
      if (_activeLocks[lockKey]) {
        if (opts.warnOnBusy !== false) {
          Lunch217.UI.toast('處理中，請勿重複點擊', 'warn', 2000);
        }
        return { skipped: true };
      }

      _activeLocks[lockKey] = true;
      let originalHtml = '';
      let originalDisabled = false;

      if (btnEl && btnEl.tagName) {
        originalHtml = btnEl.innerHTML;
        originalDisabled = Boolean(btnEl.disabled);
        btnEl.disabled = true;
        btnEl.setAttribute('aria-busy', 'true');
        btnEl.classList.add('l217-btn-loading');
        if (opts.loadingText) {
          btnEl.textContent = opts.loadingText;
        }
      }

      try {
        const result = await asyncFn();
        return { skipped: false, ok: true, result: result };
      } catch (err) {
        console.error('[Lunch217.Guard] action failed:', err);
        if (!opts.silentError) {
          Lunch217.UI.toast(opts.errorText || '操作發生錯誤，請稍後再試', 'error', 4000);
        }
        return { skipped: false, ok: false, error: err };
      } finally {
        const cooldownMs = typeof opts.cooldownMs === 'number' ? opts.cooldownMs : 350;
        global.setTimeout(function () {
          delete _activeLocks[lockKey];
          if (btnEl && btnEl.tagName) {
            btnEl.disabled = originalDisabled;
            btnEl.removeAttribute('aria-busy');
            btnEl.classList.remove('l217-btn-loading');
            if (opts.loadingText && !opts.keepText) {
              btnEl.innerHTML = originalHtml;
            }
          }
        }, cooldownMs);
      }
    },

    /**
     * 通用無障礙二次確認視窗（支援高風險輸入驗證，例如全清訂單或取消已繳費）
     * @returns {Promise<{confirmed: boolean, inputValue: string}>}
     */
    confirmAction: function (options) {
      const opts = Object.assign({
        title: '請確認操作',
        message: '確定要執行此動作嗎？',
        confirmText: '確認',
        cancelText: '取消',
        danger: false,
        withInput: false,
        inputLabel: '',
        inputPlaceholder: '',
        inputDefault: '',
        requireMatchText: ''
      }, options || {});

      return new Promise(function (resolve) {
        const prevActive = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'l217-modal-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.style.cssText = [
          'position:fixed', 'inset:0', 'z-index:10050',
          'background:rgba(15,23,42,0.55)', 'backdrop-filter:blur(3px)',
          'display:flex', 'align-items:center', 'justify-content:center', 'padding:16px'
        ].join(';');

        const safeTitle = Lunch217.Safe.escapeHtml(opts.title);
        const safeMsg = Lunch217.Safe.escapeHtml(opts.message).replace(/\n/g, '<br>');
        const safeConfirm = Lunch217.Safe.escapeHtml(opts.confirmText);
        const safeCancel = Lunch217.Safe.escapeHtml(opts.cancelText);

        let inputBlock = '';
        if (opts.withInput || opts.requireMatchText) {
          const labelTxt = opts.inputLabel || (opts.requireMatchText ? '請輸入「' + opts.requireMatchText + '」以確認：' : '補充訊息：');
          inputBlock =
            '<div style="margin-top:12px;">' +
              '<label style="display:block;font-size:13px;font-weight:600;color:#334155;margin-bottom:6px;">' +
                Lunch217.Safe.escapeHtml(labelTxt) +
              '</label>' +
              '<input type="text" class="l217-confirm-input" value="' + Lunch217.Safe.escapeHtml(opts.inputDefault) + '" ' +
                'placeholder="' + Lunch217.Safe.escapeHtml(opts.inputPlaceholder) + '" ' +
                'style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;outline:none;">' +
            '</div>';
        }

        const btnBg = opts.danger ? '#dc2626' : '#0f172a';
        overlay.innerHTML =
          '<div class="l217-modal-card" style="width:100%;max-width:420px;background:#fff;color:#0f172a;border-radius:16px;padding:20px;box-shadow:0 20px 45px rgba(15,23,42,0.25);">' +
            '<h3 style="margin:0 0 8px;font-size:17px;font-weight:700;">' + safeTitle + '</h3>' +
            '<p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">' + safeMsg + '</p>' +
            inputBlock +
            '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;">' +
              '<button type="button" class="l217-btn-cancel" style="padding:10px 16px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:14px;font-weight:600;cursor:pointer;min-height:42px;">' + safeCancel + '</button>' +
              '<button type="button" class="l217-btn-ok" style="padding:10px 16px;border-radius:10px;border:none;background:' + btnBg + ';color:#fff;font-size:14px;font-weight:600;cursor:pointer;min-height:42px;">' + safeConfirm + '</button>' +
            '</div>' +
          '</div>';

        const inputEl = overlay.querySelector('.l217-confirm-input');
        const okBtn = overlay.querySelector('.l217-btn-ok');
        const cancelBtn = overlay.querySelector('.l217-btn-cancel');

        function updateMatchState() {
          if (!opts.requireMatchText || !inputEl) return;
          const matched = inputEl.value.trim() === opts.requireMatchText;
          okBtn.disabled = !matched;
          okBtn.style.opacity = matched ? '1' : '0.45';
          okBtn.style.cursor = matched ? 'pointer' : 'not-allowed';
        }

        if (inputEl && opts.requireMatchText) {
          updateMatchState();
          inputEl.addEventListener('input', updateMatchState);
        }

        function close(confirmed) {
          document.removeEventListener('keydown', onKeyDown);
          Lunch217.UI.lockBodyScroll(false);
          overlay.remove();
          if (prevActive && typeof prevActive.focus === 'function') {
            try { prevActive.focus(); } catch (_) {}
          }
          resolve({
            confirmed: confirmed,
            inputValue: inputEl ? inputEl.value.trim() : ''
          });
        }

        function onKeyDown(e) {
          if (e.key === 'Escape') {
            e.preventDefault();
            close(false);
          } else if (e.key === 'Enter' && document.activeElement === inputEl && !okBtn.disabled) {
            e.preventDefault();
            close(true);
          }
        }

        overlay.addEventListener('click', function (e) {
          if (e.target === overlay) close(false);
        });
        cancelBtn.addEventListener('click', function () { close(false); });
        okBtn.addEventListener('click', function () {
          if (!okBtn.disabled) close(true);
        });

        document.addEventListener('keydown', onKeyDown);
        Lunch217.UI.lockBodyScroll(true);
        document.body.appendChild(overlay);
        (inputEl || okBtn).focus();
      });
    }
  };

  /* =========================================================================
   * 6. UI 輔助工具（吐司提示、背景捲動鎖定、缺漏欄位定位、複製、CSV 匯出）
   * ========================================================================= */
  let _scrollLockCount = 0;

  function ensureToastContainer() {
    let box = document.getElementById('l217-toast-stack');
    if (!box) {
      box = document.createElement('div');
      box.id = 'l217-toast-stack';
      box.setAttribute('aria-live', 'polite');
      box.style.cssText = [
        'position:fixed', 'top:16px', 'left:50%', 'transform:translateX(-50%)',
        'z-index:10090', 'display:flex', 'flex-direction:column', 'gap:8px',
        'width:min(92vw,420px)', 'pointer-events:none'
      ].join(';');
      document.body.appendChild(box);
    }
    return box;
  }

  Lunch217.UI = {
    toast: function (message, type, duration) {
      const box = ensureToastContainer();
      const palette = {
        info: { bg: '#0f172a', color: '#f8fafc' },
        success: { bg: '#15803d', color: '#ffffff' },
        warn: { bg: '#b45309', color: '#ffffff' },
        error: { bg: '#b91c1c', color: '#ffffff' }
      };
      const style = palette[type] || palette.info;
      const item = document.createElement('div');
      item.style.cssText = [
        'background:' + style.bg,
        'color:' + style.color,
        'padding:11px 16px',
        'border-radius:12px',
        'font-size:14px',
        'font-weight:500',
        'line-height:1.45',
        'box-shadow:0 10px 25px rgba(15,23,42,0.22)',
        'pointer-events:auto',
        'text-align:center',
        'opacity:0',
        'transform:translateY(-6px)',
        'transition:opacity 0.2s ease, transform 0.2s ease'
      ].join(';');
      item.textContent = String(message || '');
      box.appendChild(item);

      global.requestAnimationFrame(function () {
        item.style.opacity = '1';
        item.style.transform = 'translateY(0)';
      });

      const ms = typeof duration === 'number' ? duration : 2800;
      global.setTimeout(function () {
        item.style.opacity = '0';
        item.style.transform = 'translateY(-6px)';
        global.setTimeout(function () { item.remove(); }, 220);
      }, ms);
    },

    lockBodyScroll: function (lock) {
      if (lock) {
        _scrollLockCount += 1;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
      } else {
        _scrollLockCount = Math.max(0, _scrollLockCount - 1);
        if (_scrollLockCount === 0) {
          document.documentElement.style.overflow = '';
          document.body.style.overflow = '';
        }
      }
    },

    /**
     * 綁定既有彈窗支援點遮罩關閉與按 Esc 關閉（只增不減）
     */
    bindModalDismiss: function (modalEl, onClose) {
      if (!modalEl || modalEl.dataset.l217DismissBound === '1') return;
      modalEl.dataset.l217DismissBound = '1';
      modalEl.addEventListener('click', function (e) {
        if (e.target === modalEl && typeof onClose === 'function') {
          onClose();
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        const visible = modalEl.offsetParent !== null &&
          global.getComputedStyle(modalEl).display !== 'none';
        if (visible && typeof onClose === 'function') {
          onClose();
        }
      });
    },

    /**
     * 必填客製化欄位漏填時自動捲動定位並邊框高亮提醒
     */
    scrollToInvalidField: function (el, hintMessage) {
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('l217-field-invalid-highlight');
      const prevOutline = el.style.outline;
      el.style.outline = '2px solid #ef4444';
      el.style.outlineOffset = '3px';
      if (hintMessage) {
        this.toast(hintMessage, 'warn', 3000);
      }
      global.setTimeout(function () {
        el.classList.remove('l217-field-invalid-highlight');
        el.style.outline = prevOutline;
      }, 2600);
    },

    /**
     * 跨裝置安全複製文字至剪貼簿
     */
    copyText: async function (text, successMsg) {
      const content = String(text || '');
      if (!content) {
        this.toast('目前沒有可複製的內容', 'warn');
        return false;
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(content);
        } else {
          const ta = document.createElement('textarea');
          ta.value = content;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        this.toast(successMsg || '已複製到剪貼簿', 'success');
        return true;
      } catch (err) {
        console.error('[Lunch217.UI.copyText] failed:', err);
        this.toast('複製失敗，請手動選取文字複製', 'error');
        return false;
      }
    },

    /**
     * 匯出含 UTF-8 BOM 的 CSV（Excel 開啟繁體中文不亂碼）
     */
    downloadCSV: function (filename, headers, rows) {
      function escapeCell(v) {
        const s = String(v === null || v === undefined ? '' : v);
        if (/[",\r\n]/.test(s)) {
          return '"' + s.replace(/"/g, '""') + '"';
        }
        return s;
      }
      const lines = [];
      if (Array.isArray(headers) && headers.length) {
        lines.push(headers.map(escapeCell).join(','));
      }
      (rows || []).forEach(function (row) {
        lines.push((row || []).map(escapeCell).join(','));
      });

      const csvContent = '\uFEFF' + lines.join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename.endsWith('.csv') ? filename : filename + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      global.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      this.toast('已匯出 ' + a.download, 'success');
    }
  };

  /* =========================================================================
   * 7. 輕量全域錯誤邊界（不吞掉除錯資訊，提供友善恢復按鈕）
   * ========================================================================= */
  let _errorBannerShown = false;

  function showFriendlyErrorRecovery(detail) {
    if (_errorBannerShown) return;
    _errorBannerShown = true;

    const bar = document.createElement('div');
    bar.id = 'l217-error-boundary-bar';
    bar.style.cssText = [
      'position:fixed', 'bottom:16px', 'right:16px', 'z-index:10080',
      'max-width:340px', 'background:#1e293b', 'color:#f8fafc',
      'padding:14px 16px', 'border-radius:14px',
      'box-shadow:0 12px 30px rgba(0,0,0,0.28)', 'font-size:13px', 'line-height:1.5'
    ].join(';');
    bar.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px;">畫面遇到一點臨時狀況</div>' +
      '<div style="color:#cbd5e1;margin-bottom:10px;">您的既有資料不會遺失，可嘗試重新載入恢復正常。</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
        '<button type="button" class="l217-err-dismiss" style="padding:6px 10px;border-radius:8px;border:1px solid #475569;background:transparent;color:#e2e8f0;cursor:pointer;">略過</button>' +
        '<button type="button" class="l217-err-reload" style="padding:6px 12px;border-radius:8px;border:none;background:#38bdf8;color:#0f172a;font-weight:700;cursor:pointer;">重新載入</button>' +
      '</div>';

    bar.querySelector('.l217-err-dismiss').addEventListener('click', function () {
      bar.remove();
      _errorBannerShown = false;
    });
    bar.querySelector('.l217-err-reload').addEventListener('click', function () {
      global.location.reload();
    });

    if (document.body) {
      document.body.appendChild(bar);
    }
    console.warn('[Lunch217.ErrorBoundary] captured:', detail);
  }

  Lunch217.ErrorBoundary = {
    init: function () {
      global.addEventListener('error', function (evt) {
        if (evt && evt.message && !/ResizeObserver/i.test(evt.message)) {
          showFriendlyErrorRecovery(evt.message);
        }
      });
      global.addEventListener('unhandledrejection', function (evt) {
        const msg = evt && evt.reason ? (evt.reason.message || String(evt.reason)) : 'Promise rejected';
        if (!/AbortError/i.test(msg)) {
          showFriendlyErrorRecovery(msg);
        }
      });
    }
  };

  // 自動啟動跨日偵測與錯誤邊界
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      Lunch217.Time.startDateRolloverWatcher();
      Lunch217.ErrorBoundary.init();
    });
  } else {
    Lunch217.Time.startDateRolloverWatcher();
    Lunch217.ErrorBoundary.init();
  }
})(window);
