/**
 * 217 午餐訂購系統 v3.2.0 - 週一～週日主題排程與無障礙外觀模組
 * 路徑：js/theme-scheduler.js
 * 依賴：js/core-utils.js (window.Lunch217)
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const STORAGE_KEY = 'theme_scheduler_v320';

  // 星期顯示順序（週一到週日）
  const WEEKDAYS_ORDERED = [
    { key: '1', label: '週一' },
    { key: '2', label: '週二' },
    { key: '3', label: '週三' },
    { key: '4', label: '週四' },
    { key: '5', label: '週五' },
    { key: '6', label: '週六' },
    { key: '0', label: '週日' }
  ];

  // 預設內建主題清單（可透過 registerThemes 擴充或對接既有背景主題）
  let _themes = [
    { id: 'default',         name: '系統預設（純淨白）', swatch: '#0f172a', background: '' },
    { id: 'morning-mist',    name: '晨霧蔚藍',         swatch: '#0284c7', background: '' },
    { id: 'matcha-calm',     name: '靜謐抹茶',         swatch: '#15803d', background: '' },
    { id: 'warm-latte',      name: '暖陽拿鐵',         swatch: '#9a3412', background: '' },
    { id: 'sakura-breeze',   name: '微風櫻粉',         swatch: '#be185d', background: '' },
    { id: 'twilight-indigo', name: '暮光靛藍',         swatch: '#4338ca', background: '' },
    { id: 'citrus-sun',      name: '清爽柑橘',         swatch: '#a16207', background: '' },
    { id: 'slate-night',     name: '靜夜深色',         swatch: '#38bdf8', background: '' }
  ];

  const DEFAULT_STATE = {
    enabled: false,
    schedule: { '1': 'default', '2': 'default', '3': 'default', '4': 'default', '5': 'default', '6': 'default', '0': 'default' },
    previousSchedule: null,
    excludedIds: [],
    fontSize: 'normal',        // 'normal' | 'large'
    highContrast: false,
    reducedMotion: 'auto',     // 'auto' | 'reduce' | 'normal'
    updatedAt: null
  };

  let _state = loadState();
  let _onThemeApplyHook = null;
  let _firebaseSyncAdapter = null;

  function loadState() {
    const saved = Lunch217.Safe ? Lunch217.Safe.storageGet(STORAGE_KEY, null) : null;
    if (!saved || typeof saved !== 'object') {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
    return Object.assign(
      JSON.parse(JSON.stringify(DEFAULT_STATE)),
      saved,
      { schedule: Object.assign({}, DEFAULT_STATE.schedule, saved.schedule || {}) }
    );
  }

  function saveState(syncRemote) {
    _state.updatedAt = new Date().toISOString();
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(STORAGE_KEY, _state);
    }
    if (syncRemote !== false && _firebaseSyncAdapter && typeof _firebaseSyncAdapter.save === 'function') {
      try {
        _firebaseSyncAdapter.save(JSON.parse(JSON.stringify(_state)));
      } catch (err) {
        console.warn('[Lunch217.ThemeScheduler] remote save skipped:', err);
      }
    }
    if (Lunch217.Events) {
      Lunch217.Events.emit('theme:state-changed', getState());
    }
  }

  function getState() {
    return JSON.parse(JSON.stringify(_state));
  }

  function findThemeById(id) {
    return _themes.find(function (t) { return t.id === id; }) || _themes[0];
  }

  function getTodayWeekdayKey() {
    if (Lunch217.Time && typeof Lunch217.Time.getWeekdayInfo === 'function') {
      return String(Lunch217.Time.getWeekdayInfo().index);
    }
    return String(new Date().getDay());
  }

  /* =========================================================================
   * 1. 套用外觀設定與當日排程主題
   * ========================================================================= */
  function applyAccessibilityPrefs() {
    const root = document.documentElement;
    if (_state.fontSize === 'large') {
      root.setAttribute('data-l217-font', 'large');
    } else {
      root.removeAttribute('data-l217-font');
    }

    if (_state.highContrast) {
      root.setAttribute('data-l217-contrast', 'high');
    } else {
      root.removeAttribute('data-l217-contrast');
    }

    if (_state.reducedMotion === 'reduce') {
      root.setAttribute('data-l217-reduced-motion', 'true');
    } else {
      root.removeAttribute('data-l217-reduced-motion');
    }
  }

  function applyThemeById(themeId) {
    if (!document.body) return;
    const theme = findThemeById(themeId);
    if (!theme || theme.id === 'default') {
      document.body.removeAttribute('data-l217-theme');
      document.body.classList.remove('l217-theme-managed');
    } else {
      document.body.classList.add('l217-theme-managed');
      document.body.setAttribute('data-l217-theme', theme.id);
    }

    if (theme && theme.background) {
      document.body.style.backgroundImage = theme.background;
    } else if (theme && theme.id === 'default') {
      document.body.style.backgroundImage = '';
    }

    // 若原本系統有自訂切換背景／主題函式，可透過 onApplyTheme 串接
    if (typeof _onThemeApplyHook === 'function') {
      try {
        _onThemeApplyHook(theme);
      } catch (err) {
        console.warn('[Lunch217.ThemeScheduler] custom hook error:', err);
      }
    }
  }

  function applyTodayTheme() {
    applyAccessibilityPrefs();
    if (!_state.enabled) return null;
    const todayKey = getTodayWeekdayKey();
    const themeId = _state.schedule[todayKey] || 'default';
    applyThemeById(themeId);
    return findThemeById(themeId);
  }

  /* =========================================================================
   * 2. 一鍵隨機搭配一週（避免相鄰兩天重複，並保留復原點）
   * ========================================================================= */
  function randomizeWeek() {
    const excluded = new Set(_state.excludedIds || []);
    let pool = _themes.filter(function (t) {
      return t.id !== 'default' && !excluded.has(t.id);
    });
    if (!pool.length) {
      pool = _themes.filter(function (t) { return t.id !== 'default'; });
    }
    if (!pool.length) return getState();

    _state.previousSchedule = Object.assign({}, _state.schedule);

    // Fisher-Yates 洗牌
    const shuffled = pool.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }

    const nextSchedule = {};
    let prevId = null;
    WEEKDAYS_ORDERED.forEach(function (day, idx) {
      let picked = shuffled[idx % shuffled.length];
      if (picked.id === prevId && shuffled.length > 1) {
        picked = shuffled[(idx + 1) % shuffled.length];
      }
      nextSchedule[day.key] = picked.id;
      prevId = picked.id;
    });

    _state.enabled = true;
    _state.schedule = nextSchedule;
    saveState(true);
    applyTodayTheme();

    if (Lunch217.UI) {
      Lunch217.UI.toast('已隨機搭配週一～週日主題並套用今日風格', 'success');
    }
    return getState();
  }

  function undoLastSchedule() {
    if (!_state.previousSchedule) {
      if (Lunch217.UI) Lunch217.UI.toast('目前沒有可復原的上一組排程', 'info');
      return false;
    }
    const current = Object.assign({}, _state.schedule);
    _state.schedule = Object.assign({}, _state.previousSchedule);
    _state.previousSchedule = current;
    saveState(true);
    applyTodayTheme();
    if (Lunch217.UI) Lunch217.UI.toast('已復原上一組主題排程', 'success');
    return true;
  }

  function clearSchedule() {
    _state.previousSchedule = Object.assign({}, _state.schedule);
    WEEKDAYS_ORDERED.forEach(function (d) {
      _state.schedule[d.key] = 'default';
    });
    _state.enabled = false;
    saveState(true);
    applyThemeById('default');
    if (Lunch217.UI) Lunch217.UI.toast('已清除每日排程並恢復系統預設外觀', 'info');
  }

  /* =========================================================================
   * 3. 完整可掛載的「每日主題排程與外觀設定」UI 面板
   * ========================================================================= */
  function renderPanel(containerOrSelector) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const esc = Lunch217.Safe ? Lunch217.Safe.escapeHtml : function (s) { return String(s || ''); };
    const todayKey = getTodayWeekdayKey();

    function buildMarkup() {
      const rowsHtml = WEEKDAYS_ORDERED.map(function (day) {
        const selectedId = _state.schedule[day.key] || 'default';
        const activeTheme = findThemeById(selectedId);
        const isToday = day.key === todayKey;

        const optionsHtml = _themes.map(function (t) {
          const sel = t.id === selectedId ? ' selected' : '';
          return '<option value="' + esc(t.id) + '"' + sel + '>' + esc(t.name) + '</option>';
        }).join('');

        return (
          '<div class="l217-theme-day-row' + (isToday ? ' is-today' : '') + '">' +
            '<div style="display:flex;align-items:center;gap:8px;min-width:74px;">' +
              '<span class="l217-theme-swatch" style="background:' + esc(activeTheme.swatch) + ';"></span>' +
              '<strong>' + esc(day.label) + '</strong>' +
              (isToday ? '<span class="l217-badge is-info">今天</span>' : '') +
            '</div>' +
            '<select class="l217-day-theme-select" data-day="' + esc(day.key) + '" aria-label="' + esc(day.label) + '主題" ' +
              'style="flex:1 1 auto;min-width:0;padding:8px 10px;border-radius:8px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
              optionsHtml +
            '</select>' +
          '</div>'
        );
      }).join('');

      return (
        '<section class="l217-theme-sched-panel" aria-label="每週背景與主題自動排程">' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">' +
            '<div>' +
              '<h4 style="margin:0;font-size:16px;font-weight:700;">週一～週日自動主題排程</h4>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">依星期幾自動切換頁面背景與配色，支援即時預覽</div>' +
            '</div>' +
            '<label style="display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:600;cursor:pointer;">' +
              '<input type="checkbox" class="l217-sched-enable-toggle"' + (_state.enabled ? ' checked' : '') + ' style="width:18px;height:18px;cursor:pointer;">' +
              '<span>啟用自動排程</span>' +
            '</label>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">' +
            '<button type="button" class="l217-btn l217-btn-primary l217-btn-random-week">🎲 一鍵隨機搭配一週</button>' +
            '<button type="button" class="l217-btn l217-btn-undo-week"' + (_state.previousSchedule ? '' : ' disabled style="opacity:0.5;"') + '>↩ 復原上一組</button>' +
            '<button type="button" class="l217-btn l217-btn-clear-week">恢復預設</button>' +
          '</div>' +

          '<div class="l217-theme-sched-grid">' + rowsHtml + '</div>' +

          '<hr style="border:none;border-top:1px solid var(--l217-border);margin:16px 0;">' +

          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;font-size:13.5px;">' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<span style="font-weight:600;">字體大小：</span>' +
              '<button type="button" class="l217-btn l217-font-btn' + (_state.fontSize === 'normal' ? ' l217-btn-primary' : '') + '" data-size="normal" style="padding:5px 11px;font-size:13px;">標準</button>' +
              '<button type="button" class="l217-btn l217-font-btn' + (_state.fontSize === 'large' ? ' l217-btn-primary' : '') + '" data-size="large" style="padding:5px 11px;font-size:13px;">稍大</button>' +
            '</div>' +

            '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">' +
              '<input type="checkbox" class="l217-contrast-toggle"' + (_state.highContrast ? ' checked' : '') + ' style="width:16px;height:16px;">' +
              '<span>高對比模式</span>' +
            '</label>' +

            '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;">' +
              '<input type="checkbox" class="l217-motion-toggle"' + (_state.reducedMotion === 'reduce' ? ' checked' : '') + ' style="width:16px;height:16px;">' +
              '<span>減少介面動畫</span>' +
            '</label>' +
          '</div>' +
        '</section>'
      );
    }

    function mountAndBind() {
      host.innerHTML = buildMarkup();

      const enableEl = host.querySelector('.l217-sched-enable-toggle');
      enableEl.addEventListener('change', function () {
        _state.enabled = enableEl.checked;
        saveState(true);
        if (_state.enabled) {
          applyTodayTheme();
          if (Lunch217.UI) Lunch217.UI.toast('已啟用週一～週日主題自動排程', 'success');
        } else {
          applyThemeById('default');
          if (Lunch217.UI) Lunch217.UI.toast('已暫停自動排程，恢復預設外觀', 'info');
        }
      });

      host.querySelector('.l217-btn-random-week').addEventListener('click', function () {
        randomizeWeek();
        mountAndBind();
      });

      host.querySelector('.l217-btn-undo-week').addEventListener('click', function () {
        if (undoLastSchedule()) mountAndBind();
      });

      host.querySelector('.l217-btn-clear-week').addEventListener('click', function () {
        clearSchedule();
        mountAndBind();
      });

      host.querySelectorAll('.l217-day-theme-select').forEach(function (sel) {
        sel.addEventListener('change', function () {
          const dayKey = sel.getAttribute('data-day');
          _state.previousSchedule = Object.assign({}, _state.schedule);
          _state.schedule[dayKey] = sel.value;
          _state.enabled = true;
          saveState(true);
          if (dayKey === todayKey) {
            applyTodayTheme();
          } else {
            // 選擇其他星期時短暫預覽該主題 1.6 秒後切回今日主題，方便直覺確認配色
            applyThemeById(sel.value);
            if (Lunch217.UI) Lunch217.UI.toast('已儲存排程（短暫預覽配色）', 'info', 1600);
            global.setTimeout(function () { applyTodayTheme(); }, 1600);
          }
          mountAndBind();
        });
      });

      host.querySelectorAll('.l217-font-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          _state.fontSize = btn.getAttribute('data-size') || 'normal';
          saveState(true);
          applyAccessibilityPrefs();
          mountAndBind();
        });
      });

      const contrastEl = host.querySelector('.l217-contrast-toggle');
      contrastEl.addEventListener('change', function () {
        _state.highContrast = contrastEl.checked;
        saveState(true);
        applyAccessibilityPrefs();
      });

      const motionEl = host.querySelector('.l217-motion-toggle');
      motionEl.addEventListener('change', function () {
        _state.reducedMotion = motionEl.checked ? 'reduce' : 'auto';
        saveState(true);
        applyAccessibilityPrefs();
      });
    }

    mountAndBind();
    return { refresh: mountAndBind };
  }

  /* =========================================================================
   * 4. 平板導覽列三欄對稱自動增強助手（定案第 12 項）
   * ========================================================================= */
  function enhanceHeaderSymmetry(selector) {
    const header = document.querySelector(selector || '.header');
    if (!header || header.dataset.l217SymmetricReady === '1') return;

    // 僅當標頭有明確三個區塊或已有 left/center/right 類別時套用三欄對稱，絕不破壞單欄自訂頁首
    const children = Array.from(header.children).filter(function (el) {
      return el.nodeType === 1;
    });
    if (children.length === 3) {
      children[0].classList.add('l217-header-left');
      children[1].classList.add('l217-header-center');
      children[2].classList.add('l217-header-right');
      header.classList.add('l217-symmetric-header');
      header.dataset.l217SymmetricReady = '1';
    }
  }

  /* =========================================================================
   * 5. 公開 API
   * ========================================================================= */
  Lunch217.ThemeScheduler = {
    getThemes: function () { return _themes.slice(); },
    /**
     * 註冊或擴充既有系統的佈景主題（只增不減）
     */
    registerThemes: function (extraThemes) {
      if (!Array.isArray(extraThemes)) return;
      extraThemes.forEach(function (item) {
        if (!item || !item.id) return;
        const idx = _themes.findIndex(function (t) { return t.id === item.id; });
        if (idx === -1) _themes.push(item);
        else _themes[idx] = Object.assign({}, _themes[idx], item);
      });
    },
    onApplyTheme: function (fn) {
      if (typeof fn === 'function') _onThemeApplyHook = fn;
    },
    bindFirebaseSync: function (adapter) {
      _firebaseSyncAdapter = adapter || null;
      if (_firebaseSyncAdapter && typeof _firebaseSyncAdapter.load === 'function') {
        Promise.resolve(_firebaseSyncAdapter.load()).then(function (remoteState) {
          if (remoteState && typeof remoteState === 'object') {
            _state = Object.assign(_state, remoteState, {
              schedule: Object.assign({}, _state.schedule, remoteState.schedule || {})
            });
            saveState(false);
            applyTodayTheme();
          }
        }).catch(function () {});
      }
    },
    getState: getState,
    setDayTheme: function (weekdayKey, themeId) {
      _state.previousSchedule = Object.assign({}, _state.schedule);
      _state.schedule[String(weekdayKey)] = themeId;
      _state.enabled = true;
      saveState(true);
      applyTodayTheme();
    },
    setExcludedThemes: function (ids) {
      _state.excludedIds = Array.isArray(ids) ? ids.slice() : [];
      saveState(true);
    },
    randomizeWeek: randomizeWeek,
    undoLastSchedule: undoLastSchedule,
    clearSchedule: clearSchedule,
    applyTodayTheme: applyTodayTheme,
    enhanceHeaderSymmetry: enhanceHeaderSymmetry,
    renderPanel: renderPanel
  };

  // 頁面載入後自動套用外觀偏好與當日主題，並監聽跨日自動切換
  function boot() {
    applyTodayTheme();
    enhanceHeaderSymmetry('.header');
    if (Lunch217.Events) {
      Lunch217.Events.on('time:date-rollover', function () {
        applyTodayTheme();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
