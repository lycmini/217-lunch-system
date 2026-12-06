/**
 * 217 午餐訂購系統 v3.2.0 - 後台排程自動化、範本管理與精準通知發送模組
 * 路徑：js/admin-schedule.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 * 定案核心：單日與每週排程「允許此日發送未訂餐通知」預設勾選 (true)
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const SCHEDULE_STORAGE_KEY = 'admin_schedule_config_v320';
  const NOTIFY_LOG_STORAGE_KEY = 'admin_notify_history_v320';
  const MAX_NOTIFY_LOGS = 120;

  const DEFAULT_TEMPLATES = [
    {
      id: 'tpl_normal',
      name: '一般上課日',
      allowDailyNotify: true,
      notifyTime: '09:30',
      cutoffTime: '10:00',
      skipHoliday: true,
      note: '平日標準流程：第二節下課前提醒，10:00 準時截單'
    },
    {
      id: 'tpl_exam',
      name: '段考週（提前截單）',
      allowDailyNotify: true,
      notifyTime: '08:50',
      cutoffTime: '09:20',
      skipHoliday: true,
      note: '配合段考考程提早完成統計與訂餐'
    },
    {
      id: 'tpl_trip',
      name: '校外教學／停訂日',
      allowDailyNotify: false,
      notifyTime: '09:30',
      cutoffTime: '10:00',
      skipHoliday: true,
      note: '當日無需訂餐，暫停發送未訂餐提醒'
    }
  ];

  const DEFAULT_STATE = {
    masterEnabled: true,
    skipWeekendsAndHolidays: true,
    holidays: [], // ['2026-12-25', ...]
    classPrefix: '【217 午餐通知】',
    // 每週預設排程（allowNotify 全數預設為 true）
    weekly: {
      '1': { allowNotify: true, notifyTime: '09:30', cutoffTime: '10:00' },
      '2': { allowNotify: true, notifyTime: '09:30', cutoffTime: '10:00' },
      '3': { allowNotify: true, notifyTime: '09:30', cutoffTime: '10:00' },
      '4': { allowNotify: true, notifyTime: '09:30', cutoffTime: '10:00' },
      '5': { allowNotify: true, notifyTime: '09:30', cutoffTime: '10:00' }
    },
    // 單日覆寫設定：{ 'YYYY-MM-DD': { allowDailyNotify: true, notifyTime, cutoffTime, templateName } }
    dailyOverrides: {},
    templates: DEFAULT_TEMPLATES.slice(),
    updatedAt: null
  };

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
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
   * 1. 狀態讀寫與遠端同步掛鉤
   * ========================================================================= */
  let _state = loadState();
  let _remoteAdapter = null;

  function loadState() {
    const saved = Lunch217.Safe ? Lunch217.Safe.storageGet(SCHEDULE_STORAGE_KEY, null) : null;
    if (!saved || typeof saved !== 'object') {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
    const merged = Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), saved);
    merged.weekly = Object.assign({}, DEFAULT_STATE.weekly, saved.weekly || {});
    merged.dailyOverrides = Object.assign({}, saved.dailyOverrides || {});
    if (!Array.isArray(merged.templates) || !merged.templates.length) {
      merged.templates = DEFAULT_TEMPLATES.slice();
    }
    return merged;
  }

  function saveState(syncRemote) {
    _state.updatedAt = new Date().toISOString();
    if (Lunch217.Safe) Lunch217.Safe.storageSet(SCHEDULE_STORAGE_KEY, _state);
    if (syncRemote !== false && _remoteAdapter && typeof _remoteAdapter.save === 'function') {
      try {
        _remoteAdapter.save(JSON.parse(JSON.stringify(_state)));
      } catch (err) {
        console.warn('[Lunch217.AdminSchedule] remote save failed:', err);
      }
    }
    if (Lunch217.Events) {
      Lunch217.Events.emit('schedule:state-changed', JSON.parse(JSON.stringify(_state)));
    }
  }

  function getDailyConfig(dateKey) {
    const dk = String(dateKey || getTodayKey());
    if (_state.dailyOverrides[dk]) {
      return Object.assign({
        allowDailyNotify: true, // 預設勾選
        notifyTime: '09:30',
        cutoffTime: '10:00'
      }, _state.dailyOverrides[dk]);
    }
    const wd = Lunch217.Time
      ? String(Lunch217.Time.getWeekdayInfo(dk + 'T12:00:00+08:00').index)
      : String(new Date(dk + 'T12:00:00+08:00').getDay());
    const wk = _state.weekly[wd];
    return {
      // 定案第 11 項：單日未設定覆寫時，「允許此日發送未訂餐通知」一律預設勾選
      allowDailyNotify: wk ? (wk.allowNotify !== false) : true,
      notifyTime: wk ? wk.notifyTime : '09:30',
      cutoffTime: wk ? wk.cutoffTime : '10:00',
      isInherited: true
    };
  }

  /* =========================================================================
   * 2. 時間衝突檢查與生效預覽（定案第 65、78 項）
   * ========================================================================= */
  function hhmmToMinutes(hhmm) {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return -1;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function checkScheduleConflict(notifyTime, cutoffTime) {
    const nMin = hhmmToMinutes(notifyTime);
    const cMin = hhmmToMinutes(cutoffTime);
    if (nMin < 0 || cMin < 0) {
      return { level: 'error', message: '請填寫正確的 HH:MM 時間格式' };
    }
    if (nMin >= cMin) {
      return { level: 'error', message: '提醒時間（' + notifyTime + '）晚於或等於截單時間（' + cutoffTime + '），同學會來不及點餐！' };
    }
    if (cMin - nMin < 10) {
      return { level: 'warn', message: '提醒與截單間隔僅 ' + (cMin - nMin) + ' 分鐘，建議至少保留 15～30 分鐘緩衝時間。' };
    }
    return { level: 'ok', message: '時間配置正常（提醒後尚有 ' + (cMin - nMin) + ' 分鐘可點餐）' };
  }

  function buildEffectivePreview(dateKey, dailyCfg) {
    const dk = String(dateKey || getTodayKey());
    const wdInfo = Lunch217.Time
      ? Lunch217.Time.getWeekdayInfo(dk + 'T12:00:00+08:00')
      : { label: '', isWeekend: false };
    const isHoliday = (_state.holidays || []).indexOf(dk) !== -1;

    if (!_state.masterEnabled) {
      return { active: false, text: dk + '（' + wdInfo.label + '）：排程總開關目前停用中，不會自動發送通知。' };
    }
    if (!dailyCfg.allowDailyNotify) {
      return { active: false, text: dk + '（' + wdInfo.label + '）：此日已關閉未訂餐通知（不發送）。' };
    }
    if (_state.skipWeekendsAndHolidays && (wdInfo.isWeekend || isHoliday)) {
      return { active: false, text: dk + '（' + wdInfo.label + '）：屬假日／無課日，將自動略過一般訂餐提醒。' };
    }
    return {
      active: true,
      text: '預計於 ' + dk + '（' + wdInfo.label + '）' + dailyCfg.notifyTime + ' 發送未訂餐提醒，並於 ' + dailyCfg.cutoffTime + ' 自動截單。'
    };
  }

  /* =========================================================================
   * 3. 既有後台 DOM 非破壞性增強：確保單日排程通知開關預設勾選（定案第 11 項）
   * ========================================================================= */
  function ensureDefaultAllowDailyNotify(rootOrSelector) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document);
    if (!root) return;

    const selectors = [
      '#allow-daily-notify',
      '#daily-allow-notify',
      'input[name="allowDailyNotify"]',
      '[data-role="allow-daily-notify"]'
    ];

    const candidates = new Set();
    selectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (el) { candidates.add(el); });
    });

    // 同時比對周邊 label 文字包含「允許此日發送未訂餐通知」的既有核取方塊
    root.querySelectorAll('label').forEach(function (lbl) {
      if (/允許此日發送未訂餐通知|允許發送未訂餐通知/.test(lbl.textContent || '')) {
        const chk = lbl.querySelector('input[type="checkbox"]') ||
          (lbl.htmlFor ? document.getElementById(lbl.htmlFor) : null);
        if (chk && chk.type === 'checkbox') candidates.add(chk);
      }
    });

    candidates.forEach(function (chk) {
      if (chk.dataset.l217DefaultNotifyApplied === '1') return;
      chk.dataset.l217DefaultNotifyApplied = '1';
      if (!chk.dataset.userToggled) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
      chk.addEventListener('change', function () {
        chk.dataset.userToggled = '1';
      });
    });
  }

  /* =========================================================================
   * 4. 通知發送歷史紀錄
   * ========================================================================= */
  function getNotifyLogs() {
    const arr = Lunch217.Safe ? Lunch217.Safe.storageGet(NOTIFY_LOG_STORAGE_KEY, []) : [];
    return Array.isArray(arr) ? arr : [];
  }

  function appendNotifyLog(entry) {
    const logs = getNotifyLogs();
    logs.unshift(Object.assign({
      id: 'ntf_' + Date.now(),
      dateKey: getTodayKey(),
      hhmm: getNowHHMM(),
      targetCount: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
      message: ''
    }, entry || {}));
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(NOTIFY_LOG_STORAGE_KEY, logs.slice(0, MAX_NOTIFY_LOGS));
    }
  }

  /* =========================================================================
   * 5. 掛載完整「後台排程、範本與精準通知發送面板」（只增不減）
   * ========================================================================= */
  function renderSchedulePanel(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      dateKey: getTodayKey(),
      totalSeats: (Lunch217.Env && Lunch217.Env.totalSeats) || 40,
      unorderedSeats: [], // 尚未訂餐座號陣列
      unpaidSeats: [],    // 尚未繳費座號陣列
      onSaveSchedule: null,      // async (fullScheduleState) => void
      onSendCustomNotify: null   // async ({ seats, title, body, dateKey }) => { sent, skipped, failed }
    }, config || {});

    if (typeof cfg.onSaveSchedule === 'function') {
      _remoteAdapter = { save: cfg.onSaveSchedule };
    }

    const uiState = {
      activeTab: 'daily', // 'daily' | 'templates' | 'notify' | 'logs'
      notifyGroup: 'unordered', // 'unordered' | 'unpaid' | 'all'
      selectedSeats: new Set((cfg.unorderedSeats || []).map(String)),
      customMsg: '記得在截單前完成今日午餐點餐喔！'
    };

    function getAllSeatsArray() {
      const out = [];
      for (let i = 1; i <= cfg.totalSeats; i++) out.push(String(i));
      return out;
    }

    function applyNotifyGroupSelection(group) {
      uiState.notifyGroup = group;
      if (group === 'unordered') {
        uiState.selectedSeats = new Set((cfg.unorderedSeats || []).map(String));
        uiState.customMsg = '提醒您尚未完成今日午餐訂餐，請於截單前儘速點餐！';
      } else if (group === 'unpaid') {
        uiState.selectedSeats = new Set((cfg.unpaidSeats || []).map(String));
        uiState.customMsg = '提醒您今日午餐費用尚未繳納，請自備剛好零錢交給負責人！';
      } else {
        uiState.selectedSeats = new Set(getAllSeatsArray());
        uiState.customMsg = '班級午餐重要通知，請留意最新訂餐與取餐資訊。';
      }
    }

    function render() {
      const dailyCfg = getDailyConfig(cfg.dateKey);
      const conflict = checkScheduleConflict(dailyCfg.notifyTime, dailyCfg.cutoffTime);
      const preview = buildEffectivePreview(cfg.dateKey, dailyCfg);

      const tabsHtml =
        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 12px;border-bottom:1px solid var(--l217-border);padding-bottom:10px;">' +
          [
            { id: 'daily',     label: '⏰ 單日與每週排程' },
            { id: 'templates', label: '📑 排程範本 (' + _state.templates.length + ')' },
            { id: 'notify',    label: '🔔 精準發送通知 (' + uiState.selectedSeats.size + '人)' },
            { id: 'logs',      label: '📜 發送紀錄 (' + getNotifyLogs().length + ')' }
          ].map(function (t) {
            return '<button type="button" class="l217-cat-pill l217-sch-tab' + (uiState.activeTab === t.id ? ' is-active' : '') + '" data-tab="' + t.id + '" style="padding:7px 13px;font-size:13px;">' + esc(t.label) + '</button>';
          }).join('') +
        '</div>';

      let bodyHtml = '';

      if (uiState.activeTab === 'daily') {
        const conflictBoxStyle = conflict.level === 'error'
          ? 'background:var(--l217-danger-bg);color:var(--l217-danger);'
          : (conflict.level === 'warn'
            ? 'background:var(--l217-warn-bg);color:var(--l217-warn);'
            : 'background:var(--l217-success-bg);color:var(--l217-success);');

        bodyHtml =
          '<div style="padding:14px;border-radius:12px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);margin-bottom:12px;">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">' +
              '<strong style="font-size:15px;">📅 單日設定（' + esc(cfg.dateKey) + '）</strong>' +
              '<label style="display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:700;cursor:pointer;">' +
                '<input type="checkbox" class="l217-daily-allow-chk"' + (dailyCfg.allowDailyNotify ? ' checked' : '') + ' style="width:18px;height:18px;">' +
                '<span>允許此日發送未訂餐通知（預設勾選）</span>' +
              '</label>' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:10px;">' +
              '<label style="font-size:13px;font-weight:600;">未訂餐提醒時間' +
                '<input type="time" class="l217-daily-notify-time" value="' + esc(dailyCfg.notifyTime) + '" ' +
                  'style="width:100%;box-sizing:border-box;margin-top:4px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' +
              '</label>' +
              '<label style="font-size:13px;font-weight:600;">自動截單時間' +
                '<input type="time" class="l217-daily-cutoff-time" value="' + esc(dailyCfg.cutoffTime) + '" ' +
                  'style="width:100%;box-sizing:border-box;margin-top:4px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' +
              '</label>' +
              '<label style="font-size:13px;font-weight:600;">通知前綴／班級署名' +
                '<input type="text" class="l217-class-prefix" value="' + esc(_state.classPrefix) + '" maxlength="24" ' +
                  'style="width:100%;box-sizing:border-box;margin-top:4px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' +
              '</label>' +
            '</div>' +

            '<div style="padding:9px 12px;border-radius:10px;font-size:13px;font-weight:600;margin-bottom:8px;' + conflictBoxStyle + '">' +
              (conflict.level === 'error' ? '❌ ' : (conflict.level === 'warn' ? '⚠️ ' : '✅ ')) + esc(conflict.message) +
            '</div>' +
            '<div style="padding:9px 12px;border-radius:10px;background:var(--l217-info-bg);color:var(--l217-info);font-size:13px;font-weight:600;margin-bottom:12px;">' +
              '👁️ 生效預覽：' + esc(preview.text) +
            '</div>' +

            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">' +
              '<label style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;font-weight:600;cursor:pointer;">' +
                '<input type="checkbox" class="l217-skip-holiday-chk"' + (_state.skipWeekendsAndHolidays ? ' checked' : '') + ' style="width:16px;height:16px;">' +
                '<span>週末與國定假日／無課日自動略過提醒</span>' +
              '</label>' +
              '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                '<button type="button" class="l217-btn l217-export-sch-json" style="padding:7px 11px;font-size:12.5px;">備份設定</button>' +
                '<button type="button" class="l217-btn l217-import-sch-json" style="padding:7px 11px;font-size:12.5px;">匯入設定</button>' +
                '<button type="button" class="l217-btn l217-btn-primary l217-save-daily-sch">儲存當日排程</button>' +
              '</div>' +
            '</div>' +
          '</div>';
      } else if (uiState.activeTab === 'templates') {
        const tplCards = _state.templates.map(function (tpl) {
          return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);">' +
              '<div style="min-width:0;flex:1 1 200px;">' +
                '<div style="font-weight:700;font-size:14.5px;">' + esc(tpl.name) +
                  ' <span class="l217-badge ' + (tpl.allowDailyNotify ? 'is-success' : 'is-warn') + '">' + (tpl.allowDailyNotify ? '發送通知' : '停發通知') + '</span>' +
                '</div>' +
                '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">提醒 ' + esc(tpl.notifyTime) + ' · 截單 ' + esc(tpl.cutoffTime) + (tpl.note ? ' · ' + esc(tpl.note) : '') + '</div>' +
              '</div>' +
              '<div style="display:flex;flex-wrap:wrap;gap:6px;">' +
                '<button type="button" class="l217-btn l217-btn-primary l217-tpl-apply-day" data-tpl-id="' + esc(tpl.id) + '" style="padding:6px 10px;font-size:12.5px;">套用至本日</button>' +
                '<button type="button" class="l217-btn l217-tpl-apply-week" data-tpl-id="' + esc(tpl.id) + '" style="padding:6px 10px;font-size:12.5px;">套用整週</button>' +
                (tpl.id.indexOf('tpl_') !== 0
                  ? '<button type="button" class="l217-btn l217-tpl-delete" data-tpl-id="' + esc(tpl.id) + '" style="padding:6px 9px;font-size:12.5px;color:var(--l217-danger);">刪除</button>'
                  : '') +
              '</div>' +
            '</div>'
          );
        }).join('');

        bodyHtml =
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
            tplCards +
            '<div style="padding:12px;border-radius:12px;border:1px dashed var(--l217-border);display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
              '<input type="text" class="l217-new-tpl-name" placeholder="將目前單日設定存為新範本（例如：運動會預演日）" ' +
                'style="flex:1 1 200px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
              '<button type="button" class="l217-btn l217-btn-primary l217-save-as-tpl">＋ 存成排程範本</button>' +
            '</div>' +
          '</div>';
      } else if (uiState.activeTab === 'notify') {
        const seatBtns = getAllSeatsArray().map(function (s) {
          const active = uiState.selectedSeats.has(s);
          return '<button type="button" class="l217-seat-cell l217-ntf-seat' + (active ? ' is-paid' : '') + '" data-seat="' + s + '" style="padding:6px 4px;font-size:12.5px;">' + s + '號</button>';
        }).join('');

        bodyHtml =
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">' +
            '<button type="button" class="l217-cat-pill l217-ntf-group' + (uiState.notifyGroup === 'unordered' ? ' is-active' : '') + '" data-group="unordered" style="padding:6px 12px;font-size:13px;">僅尚未訂餐 (' + cfg.unorderedSeats.length + ')</button>' +
            '<button type="button" class="l217-cat-pill l217-ntf-group' + (uiState.notifyGroup === 'unpaid' ? ' is-active' : '') + '" data-group="unpaid" style="padding:6px 12px;font-size:13px;">僅尚未繳費 (' + cfg.unpaidSeats.length + ')</button>' +
            '<button type="button" class="l217-cat-pill l217-ntf-group' + (uiState.notifyGroup === 'all' ? ' is-active' : '') + '" data-group="all" style="padding:6px 12px;font-size:13px;">全班座號 (' + cfg.totalSeats + ')</button>' +
            '<button type="button" class="l217-btn l217-ntf-invert" style="padding:6px 11px;font-size:12.5px;">反選座號</button>' +
            '<button type="button" class="l217-btn l217-ntf-clear" style="padding:6px 11px;font-size:12.5px;">全部取消</button>' +
          '</div>' +

          '<div class="l217-seat-matrix" style="margin-bottom:12px;">' + seatBtns + '</div>' +

          '<div style="display:flex;flex-direction:column;gap:8px;">' +
            '<textarea class="l217-ntf-body" rows="2" maxlength="120" style="width:100%;box-sizing:border-box;padding:9px 11px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' + esc(uiState.customMsg) + '</textarea>' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">' +
              '<span style="font-size:13px;color:var(--l217-text-secondary);">預計接收人數：<strong>' + uiState.selectedSeats.size + ' 人</strong>（前綴：' + esc(_state.classPrefix) + '）</span>' +
              '<button type="button" class="l217-btn l217-btn-primary l217-ntf-send"' + (!uiState.selectedSeats.size ? ' disabled style="opacity:0.45;"' : '') + '>🚀 立即發送通知</button>' +
            '</div>' +
          '</div>';
      } else if (uiState.activeTab === 'logs') {
        const logs = getNotifyLogs();
        bodyHtml =
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
            '<span style="font-size:13px;color:var(--l217-text-secondary);">保留最近 ' + MAX_NOTIFY_LOGS + ' 筆通知發送紀錄與成功／略過統計</span>' +
            (logs.length ? '<button type="button" class="l217-btn l217-clear-ntf-logs" style="padding:5px 10px;font-size:12.5px;color:var(--l217-danger);">清除紀錄</button>' : '') +
          '</div>' +
          (logs.length
            ? '<div style="display:flex;flex-direction:column;gap:8px;">' + logs.map(function (lg) {
                return (
                  '<div style="padding:10px 12px;border-radius:10px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);font-size:13px;">' +
                    '<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">' +
                      '<strong>' + esc(lg.dateKey) + ' ' + esc(lg.hhmm) + '</strong>' +
                      '<span>成功 <strong style="color:var(--l217-success);">' + lg.sent + '</strong> · 略過 ' + lg.skipped + ' · 失敗 ' + lg.failed + '</span>' +
                    '</div>' +
                    '<div style="color:var(--l217-text-secondary);">' + esc(lg.message) + '</div>' +
                  '</div>'
                );
              }).join('') + '</div>'
            : '<div style="padding:20px;text-align:center;color:var(--l217-text-secondary);font-size:13.5px;">尚無通知發送歷史紀錄</div>');
      }

      host.innerHTML =
        '<section id="l217-schedule-root" class="l217-war-room" aria-label="後台排程與精準通知工作區">' +
          '<div class="l217-war-room-head">' +
            '<div>' +
              '<h3 style="margin:0;font-size:18px;font-weight:800;">🗓️ 排程自動化與精準通知中心</h3>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">單日通知開關預設勾選 · 支援範本套用與對象精準篩選</div>' +
            '</div>' +
            '<label style="display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:700;cursor:pointer;">' +
              '<input type="checkbox" class="l217-master-sch-toggle"' + (_state.masterEnabled ? ' checked' : '') + ' style="width:18px;height:18px;">' +
              '<span>啟用自動排程</span>' +
            '</label>' +
          '</div>' +

          tabsHtml +
          bodyHtml +
        '</section>';

      bindEvents(dailyCfg);
    }

    function bindEvents(dailyCfg) {
      host.querySelector('.l217-master-sch-toggle').addEventListener('change', function (e) {
        _state.masterEnabled = e.target.checked;
        saveState(true);
        logAudit('排程總開關', _state.masterEnabled ? '啟用自動排程' : '停用自動排程', cfg.dateKey);
        render();
      });

      host.querySelectorAll('.l217-sch-tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          uiState.activeTab = btn.getAttribute('data-tab') || 'daily';
          render();
        });
      });

      // --- Tab 1: 單日與每週排程 ---
      const saveDailyBtn = host.querySelector('.l217-save-daily-sch');
      if (saveDailyBtn) {
        saveDailyBtn.addEventListener('click', function () {
          const allowChk = host.querySelector('.l217-daily-allow-chk');
          const nTime = host.querySelector('.l217-daily-notify-time').value || '09:30';
          const cTime = host.querySelector('.l217-daily-cutoff-time').value || '10:00';
          const prefix = host.querySelector('.l217-class-prefix').value.trim() || '【217 午餐通知】';
          const skipHol = host.querySelector('.l217-skip-holiday-chk').checked;

          const check = checkScheduleConflict(nTime, cTime);
          if (check.level === 'error') {
            if (Lunch217.UI) Lunch217.UI.toast(check.message, 'error', 3600);
            return;
          }

          _state.classPrefix = prefix;
          _state.skipWeekendsAndHolidays = skipHol;
          _state.dailyOverrides[cfg.dateKey] = {
            allowDailyNotify: allowChk.checked,
            notifyTime: nTime,
            cutoffTime: cTime
          };
          saveState(true);
          logAudit('儲存單日排程', cfg.dateKey + '（允許通知：' + (allowChk.checked ? '是' : '否') + '，提醒 ' + nTime + '，截單 ' + cTime + '）', cfg.dateKey);
          if (Lunch217.UI) Lunch217.UI.toast('已儲存 ' + cfg.dateKey + ' 排程設定', 'success');
          render();
        });
      }

      const expJsonBtn = host.querySelector('.l217-export-sch-json');
      if (expJsonBtn) {
        expJsonBtn.addEventListener('click', function () {
          const jsonStr = JSON.stringify(_state, null, 2);
          if (Lunch217.UI) Lunch217.UI.copyText(jsonStr, '已複製排程設定 JSON 備份');
        });
      }

      const impJsonBtn = host.querySelector('.l217-import-sch-json');
      if (impJsonBtn) {
        impJsonBtn.addEventListener('click', async function () {
          if (!Lunch217.Guard) return;
          const ans = await Lunch217.Guard.confirmAction({
            title: '匯入排程設定備份 (JSON)',
            message: '請貼上先前匯出的排程設定 JSON，系統會先進行格式驗證再套用。',
            confirmText: '驗證並匯入',
            cancelText: '取消',
            withInput: true,
            inputLabel: '排程設定 JSON'
          });
          if (!ans.confirmed || !ans.inputValue) return;
          const parsed = Lunch217.Safe ? Lunch217.Safe.jsonParse(ans.inputValue, null) : null;
          if (!parsed || typeof parsed !== 'object' || !parsed.weekly) {
            if (Lunch217.UI) Lunch217.UI.toast('JSON 格式不正確，已取消匯入以保護現有設定', 'error', 3500);
            return;
          }
          _state = Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), parsed);
          saveState(true);
          logAudit('匯入排程備份', '成功驗證並匯入排程設定', cfg.dateKey);
          if (Lunch217.UI) Lunch217.UI.toast('排程設定已成功匯入並套用', 'success');
          render();
        });
      }

      // --- Tab 2: 排程範本 ---
      host.querySelectorAll('.l217-tpl-apply-day').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const tpl = _state.templates.find(function (t) { return t.id === btn.getAttribute('data-tpl-id'); });
          if (!tpl) return;
          _state.dailyOverrides[cfg.dateKey] = {
            allowDailyNotify: tpl.allowDailyNotify,
            notifyTime: tpl.notifyTime,
            cutoffTime: tpl.cutoffTime,
            templateName: tpl.name
          };
          saveState(true);
          logAudit('套用排程範本', cfg.dateKey + ' 套用「' + tpl.name + '」', cfg.dateKey);
          if (Lunch217.UI) Lunch217.UI.toast('已套用範本「' + tpl.name + '」至 ' + cfg.dateKey, 'success');
          uiState.activeTab = 'daily';
          render();
        });
      });

      host.querySelectorAll('.l217-tpl-apply-week').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const tpl = _state.templates.find(function (t) { return t.id === btn.getAttribute('data-tpl-id'); });
          if (!tpl) return;
          ['1', '2', '3', '4', '5'].forEach(function (wd) {
            _state.weekly[wd] = {
              allowNotify: tpl.allowDailyNotify,
              notifyTime: tpl.notifyTime,
              cutoffTime: tpl.cutoffTime
            };
          });
          saveState(true);
          logAudit('套用整週範本', '週一～週五套用「' + tpl.name + '」', cfg.dateKey);
          if (Lunch217.UI) Lunch217.UI.toast('已將「' + tpl.name + '」套用至週一～週五預設排程', 'success');
          render();
        });
      });

      host.querySelectorAll('.l217-tpl-delete').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const id = btn.getAttribute('data-tpl-id');
          _state.templates = _state.templates.filter(function (t) { return t.id !== id; });
          saveState(true);
          if (Lunch217.UI) Lunch217.UI.toast('已刪除自訂排程範本', 'info');
          render();
        });
      });

      const saveTplBtn = host.querySelector('.l217-save-as-tpl');
      if (saveTplBtn) {
        saveTplBtn.addEventListener('click', function () {
          const nameInput = host.querySelector('.l217-new-tpl-name');
          const name = nameInput ? nameInput.value.trim() : '';
          if (!name) {
            if (Lunch217.UI) Lunch217.UI.toast('請輸入新範本名稱', 'warn');
            return;
          }
          _state.templates.push({
            id: 'custom_' + Date.now(),
            name: name,
            allowDailyNotify: dailyCfg.allowDailyNotify,
            notifyTime: dailyCfg.notifyTime,
            cutoffTime: dailyCfg.cutoffTime,
            skipHoliday: _state.skipWeekendsAndHolidays,
            note: '由 ' + cfg.dateKey + ' 儲存'
          });
          saveState(true);
          if (Lunch217.UI) Lunch217.UI.toast('已儲存新排程範本「' + name + '」', 'success');
          render();
        });
      }

      // --- Tab 3: 精準通知發送 ---
      host.querySelectorAll('.l217-ntf-group').forEach(function (btn) {
        btn.addEventListener('click', function () {
          applyNotifyGroupSelection(btn.getAttribute('data-group'));
          render();
        });
      });

      const invertBtn = host.querySelector('.l217-ntf-invert');
      if (invertBtn) {
        invertBtn.addEventListener('click', function () {
          const next = new Set();
          getAllSeatsArray().forEach(function (s) {
            if (!uiState.selectedSeats.has(s)) next.add(s);
          });
          uiState.selectedSeats = next;
          render();
        });
      }

      const clearSelBtn = host.querySelector('.l217-ntf-clear');
      if (clearSelBtn) {
        clearSelBtn.addEventListener('click', function () {
          uiState.selectedSeats.clear();
          render();
        });
      }

      host.querySelectorAll('.l217-ntf-seat').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const s = btn.getAttribute('data-seat');
          if (uiState.selectedSeats.has(s)) uiState.selectedSeats.delete(s);
          else uiState.selectedSeats.add(s);
          render();
        });
      });

      const ntfBody = host.querySelector('.l217-ntf-body');
      if (ntfBody) {
        ntfBody.addEventListener('input', function () { uiState.customMsg = ntfBody.value; });
      }

      const sendBtn = host.querySelector('.l217-ntf-send');
      if (sendBtn) {
        sendBtn.addEventListener('click', async function () {
          const seats = Array.from(uiState.selectedSeats);
          const body = (uiState.customMsg || '').trim();
          if (!seats.length || !body) {
            if (Lunch217.UI) Lunch217.UI.toast('請選擇通知對象並填寫通知內容', 'warn');
            return;
          }

          const payload = {
            dateKey: cfg.dateKey,
            seats: seats,
            title: _state.classPrefix,
            body: body
          };

          const run = async function () {
            let res = { sent: seats.length, skipped: 0, failed: 0 };
            if (typeof cfg.onSendCustomNotify === 'function') {
              res = Object.assign(res, (await cfg.onSendCustomNotify(payload)) || {});
            }
            appendNotifyLog({
              dateKey: cfg.dateKey,
              targetCount: seats.length,
              sent: res.sent,
              skipped: res.skipped,
              failed: res.failed,
              message: payload.title + ' ' + payload.body + '（對象：' + seats.join('、') + '）'
            });
            logAudit('發送通知', '對象 ' + seats.length + ' 人（成功 ' + res.sent + '／略過 ' + res.skipped + '／失敗 ' + res.failed + '）', cfg.dateKey);
            if (Lunch217.UI) {
              Lunch217.UI.toast('通知發送完成：成功 ' + res.sent + ' 筆、略過 ' + res.skipped + ' 筆、失敗 ' + res.failed + ' 筆', 'success', 3800);
            }
            render();
          };

          if (Lunch217.Guard) {
            await Lunch217.Guard.withSubmitLock('sch_send_notify', sendBtn, run, { loadingText: '發送通知中...' });
          } else {
            await run();
          }
        });
      }

      // --- Tab 4: 發送紀錄 ---
      const clearLogsBtn = host.querySelector('.l217-clear-ntf-logs');
      if (clearLogsBtn) {
        clearLogsBtn.addEventListener('click', async function () {
          const ok = Lunch217.Guard
            ? (await Lunch217.Guard.confirmAction({
                title: '清除通知發送歷史紀錄？',
                message: '此動作僅清除本機顯示的通知紀錄清單，不影響已發出的推播。',
                confirmText: '確定清除',
                cancelText: '取消',
                danger: true
              })).confirmed
            : global.confirm('確定要清除通知發送歷史紀錄嗎？');
          if (!ok) return;
          if (Lunch217.Safe) Lunch217.Safe.storageSet(NOTIFY_LOG_STORAGE_KEY, []);
          render();
        });
      }
    }

    render();
    return {
      refresh: function (nextCfg) {
        Object.assign(cfg, nextCfg || {});
        if (uiState.notifyGroup === 'unordered' && nextCfg && nextCfg.unorderedSeats) {
          uiState.selectedSeats = new Set(nextCfg.unorderedSeats.map(String));
        }
        render();
      },
      getDailyConfig: function () { return getDailyConfig(cfg.dateKey); }
    };
  }

  Lunch217.AdminSchedule = {
    getState: function () { return JSON.parse(JSON.stringify(_state)); },
    getDailyConfig: getDailyConfig,
    checkScheduleConflict: checkScheduleConflict,
    buildEffectivePreview: buildEffectivePreview,
    ensureDefaultAllowDailyNotify: ensureDefaultAllowDailyNotify,
    getNotifyLogs: getNotifyLogs,
    renderSchedulePanel: renderSchedulePanel
  };

  // 後台載入時自動套用「允許此日發送未訂餐通知」預設勾選
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      ensureDefaultAllowDailyNotify(document);
    });
  } else {
    ensureDefaultAllowDailyNotify(document);
  }
})(window);
