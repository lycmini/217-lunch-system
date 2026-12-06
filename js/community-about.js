/**
 * 217 午餐訂購系統 v3.2.0 - 全站名詞統一、排行榜/許願池/回饋潤飾與關於本站定稿模組
 * 路徑：js/community-about.js
 * 依賴：js/core-utils.js (window.Lunch217), js/pwa-updater.js
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const NOTIFY_PREF_KEY = 'notification_settings_v320';

  const ABOUT_SLOGAN = '在忙碌的高中生活中，留一個靜謐的角落，讓每一份餐點都帶著恰到好處的溫度。';

  const ABOUT_ORIGIN_PARAGRAPHS = [
    '217 午餐訂購系統誕生於班級日常的真實需求——希望把每天下課十分鐘的點餐、客製化備註、統計份數與對帳催繳，整理成一份順手、清楚且不慌不忙的共同默契。',
    '每一次介面調整與功能升級，都以「不打亂既有使用習慣、讓同學點得安心、負責人管得省心」為核心初衷，陪著大家好好吃每一頓午餐。'
  ];

  const DEFAULT_CHANGELOG = [
    {
      version: 'v3.2.0',
      date: (Lunch217.BuildDate || '2026-12-06'),
      highlights: [
        '新增後台當日戰情與應變工作台（只增不減，保留所有既有功能）與全清訂單即時前台／推播通知',
        '新增 PWA 即時偵測更新與一鍵更新提示列，免清瀏覽器資料與重裝捷徑',
        '改良確認訂單頁明細拆行與防連點保護、客製化頁面純粹化並統一改為「返回修改」',
        '重整手機版菜單總覽卡片與平板三欄式對稱導覽列、美化膠囊滑動分類選單',
        '新增週一～週日背景與主題自動排程（含一鍵隨機搭配一週）與歷史一鍵再訂'
      ]
    },
    {
      version: 'v3.1.x',
      date: '先前版本',
      highlights: [
        '完整保留 217 班級點餐、客製化、備案看板、許願池、排行榜與 Firebase 即時同步核心機制'
      ]
    }
  ];

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  /* =========================================================================
   * 1. 全站名詞統一（v3.2.0 定案第 4 項 + 返回修改）
   *    只替換介面文字與提示屬性，不更動既有 ID、class 或資料鍵值
   * ========================================================================= */
  const TERM_REPLACEMENTS = [
    { pattern: /未訂餐提醒/g, replacement: '通知設定' },
    { pattern: /推薦餐廳名單/g, replacement: '我要推薦菜單' },
    { pattern: /推薦餐廳菜單/g, replacement: '我要推薦菜單' },
    { pattern: /返回加點/g, replacement: '返回修改' }
  ];

  function applyTermText(text) {
    let out = String(text || '');
    TERM_REPLACEMENTS.forEach(function (rule) {
      out = out.replace(rule.pattern, rule.replacement);
    });
    return out;
  }

  function unifyTerminology(rootOrSelector) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document.body);
    if (!root) return;

    const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || SKIP_TAGS[parent.tagName] || parent.closest('[data-l217-skip-rename="1"]')) {
        continue;
      }
      const orig = node.nodeValue;
      if (!orig || !orig.trim()) continue;
      const next = applyTermText(orig);
      if (next !== orig) {
        node.nodeValue = next;
      }
    }

    // 同步替換常見輔助屬性（placeholder / title / aria-label）
    root.querySelectorAll('[placeholder], [title], [aria-label]').forEach(function (el) {
      if (el.closest('[data-l217-skip-rename="1"]')) return;
      ['placeholder', 'title', 'aria-label'].forEach(function (attr) {
        const val = el.getAttribute(attr);
        if (!val) return;
        const next = applyTermText(val);
        if (next !== val) el.setAttribute(attr, next);
      });
    });
  }

  /* =========================================================================
   * 2. 排行榜去單位說明 & 許願池預設「請選擇餐廳」（v3.2.0 定案第 7 項）
   * ========================================================================= */
  function polishLeaderboardAndWishlist(rootOrSelector, options) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document);
    if (!root) return;

    const opts = Object.assign({
      wishlistSelectSelectors: [
        '#wishlist-restaurant',
        '#wish-restaurant',
        'select[name="wishRestaurant"]',
        '[data-role="wishlist-restaurant-select"]'
      ]
    }, options || {});

    // 1) 移除排行榜標題中的「單位：定了幾天」等括號或文字說明
    const unitPattern = /[（(]?\s*單位\s*[:：]\s*[定訂]了幾天\s*[）)]?/g;
    root.querySelectorAll('h1, h2, h3, h4, .rank-title, .leaderboard-title, [data-role="leaderboard-title"]').forEach(function (el) {
      if (unitPattern.test(el.textContent || '')) {
        el.textContent = el.textContent.replace(unitPattern, '').trim();
      }
    });

    // 2) 許願池餐廳下拉預設為「請選擇餐廳」
    opts.wishlistSelectSelectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (selectEl) {
        if (selectEl.tagName !== 'SELECT' || selectEl.dataset.l217WishlistDefaultReady === '1') return;
        selectEl.dataset.l217WishlistDefaultReady = '1';

        let placeholderOpt = Array.from(selectEl.options).find(function (opt) {
          return opt.value === '' || /請選擇餐廳/.test(opt.textContent || '');
        });
        if (!placeholderOpt) {
          placeholderOpt = document.createElement('option');
          placeholderOpt.value = '';
          placeholderOpt.textContent = '請選擇餐廳';
          selectEl.insertBefore(placeholderOpt, selectEl.firstChild);
        } else {
          placeholderOpt.textContent = '請選擇餐廳';
          placeholderOpt.value = '';
        }

        // 若使用者尚未主動切換，預設停在「請選擇餐廳」
        if (!selectEl.dataset.userChanged) {
          selectEl.value = '';
        }
        selectEl.addEventListener('change', function () {
          selectEl.dataset.userChanged = '1';
        });
      });
    });
  }

  /* =========================================================================
   * 3. 意見回饋區塊潤飾與分類標籤（v3.2.0 定案第 8、72 項）
   * ========================================================================= */
  const FEEDBACK_CATEGORIES = ['程式 Bug', '介面／排版建議', '菜單問題', '功能許願'];

  function polishFeedbackSection(rootOrSelector, options) {
    const root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document);
    if (!root) return;

    const opts = Object.assign({
      headingText: '遇到什麼程式上的 Bug 或不順的地方？',
      placeholderText: '例如：在手機點某家餐廳客製化時按不動、畫面跑版，或希望新增什麼功能（附上操作步驟更容易修復喔！）',
      textareaSelectors: [
        '#feedback-input',
        '#other-feedback',
        'textarea[name="feedback"]',
        '[data-role="feedback-textarea"]'
      ],
      attachCategoryTags: true
    }, options || {});

    // 1) 更新既有標題文字：「其他意見與反饋」→「遇到什麼程式上的 Bug 或不順的地方？」
    root.querySelectorAll('h2, h3, h4, label, .section-title, .feedback-title').forEach(function (el) {
      if (/其他意見與反[饋匱]/.test(el.textContent || '')) {
        el.textContent = opts.headingText;
      }
    });

    // 2) 更新輸入框提示文字並掛上分類快捷標籤（不影響原本送出按鈕與資料結構）
    opts.textareaSelectors.forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (ta) {
        ta.setAttribute('placeholder', opts.placeholderText);
        if (!opts.attachCategoryTags || ta.dataset.l217FeedbackTagsBound === '1') return;
        ta.dataset.l217FeedbackTagsBound = '1';

        const tagBar = document.createElement('div');
        tagBar.className = 'l217-feedback-tags';
        tagBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;';

        FEEDBACK_CATEGORIES.forEach(function (cat) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'l217-cat-pill';
          btn.style.cssText = 'padding:5px 11px;font-size:12.5px;';
          btn.textContent = cat;
          btn.addEventListener('click', function () {
            const prefix = '[' + cat + '] ';
            const cur = ta.value.replace(/^\[[^\]]+\]\s*/, '');
            ta.value = prefix + cur;
            tagBar.querySelectorAll('button').forEach(function (b) { b.classList.remove('is-active'); });
            btn.classList.add('is-active');
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            ta.focus();
          });
          tagBar.appendChild(btn);
        });

        ta.insertAdjacentElement('beforebegin', tagBar);
      });
    });
  }

  /* =========================================================================
   * 4. 「通知設定」整合面板（v3.2.0 定案第 4、106～108 項）
   * ========================================================================= */
  function getNotificationPrefs() {
    const fallback = {
      unorderedReminder: true,
      orderCancelNotice: true,
      classAnnouncement: true
    };
    if (!Lunch217.Safe) return fallback;
    return Object.assign(fallback, Lunch217.Safe.storageGet(NOTIFY_PREF_KEY, {}) || {});
  }

  function saveNotificationPrefs(next) {
    const merged = Object.assign(getNotificationPrefs(), next || {});
    if (Lunch217.Safe) Lunch217.Safe.storageSet(NOTIFY_PREF_KEY, merged);
    if (Lunch217.Events) Lunch217.Events.emit('notify:prefs-changed', merged);
    return merged;
  }

  function renderNotificationSettings(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      onPermissionGranted: null,
      onPrefsChange: null
    }, config || {});

    function render() {
      const supported = 'Notification' in global;
      const perm = supported ? global.Notification.permission : 'unsupported';
      const prefs = getNotificationPrefs();

      let permBadge = '<span class="l217-badge">未開啟</span>';
      let permActionHtml = '';
      if (!supported) {
        permBadge = '<span class="l217-badge is-warn">此瀏覽器不支援推播</span>';
      } else if (perm === 'granted') {
        permBadge = '<span class="l217-badge is-success">已開啟推播權限</span>';
      } else if (perm === 'denied') {
        permBadge = '<span class="l217-badge is-danger">已被瀏覽器封鎖</span>';
        permActionHtml =
          '<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--l217-warn-bg);color:var(--l217-warn);font-size:12.5px;line-height:1.55;">' +
            '您先前封鎖了通知權限。請點選瀏覽器網址列左側的「鎖頭／設定圖示」→ 將「通知」改為「允許」後重新整理頁面即可恢復。' +
          '</div>';
      } else {
        permActionHtml =
          '<div style="margin-top:10px;">' +
            '<button type="button" class="l217-btn l217-btn-primary l217-req-notify-perm">🔔 開啟即時通知權限</button>' +
          '</div>';
      }

      host.innerHTML =
        '<section class="l217-status-card" aria-label="通知設定">' +
          '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">' +
            '<div>' +
              '<h4 style="margin:0;font-size:16px;font-weight:700;">通知設定</h4>' +
              '<div style="font-size:12.5px;color:var(--l217-text-secondary);margin-top:2px;">接收訂餐提醒、後台全清取消與班級重要公告</div>' +
            '</div>' +
            permBadge +
          '</div>' +
          permActionHtml +
          '<div style="display:flex;flex-direction:column;gap:10px;margin-top:14px;font-size:14px;">' +
            '<label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">' +
              '<span>尚未訂餐提醒通知</span>' +
              '<input type="checkbox" class="l217-np-toggle" data-key="unorderedReminder"' + (prefs.unorderedReminder ? ' checked' : '') + ' style="width:18px;height:18px;">' +
            '</label>' +
            '<label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">' +
              '<span>訂單異動／後台全清取消通知</span>' +
              '<input type="checkbox" class="l217-np-toggle" data-key="orderCancelNotice"' + (prefs.orderCancelNotice ? ' checked' : '') + ' style="width:18px;height:18px;">' +
            '</label>' +
            '<label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">' +
              '<span>店家臨時公休與班級重點公告</span>' +
              '<input type="checkbox" class="l217-np-toggle" data-key="classAnnouncement"' + (prefs.classAnnouncement ? ' checked' : '') + ' style="width:18px;height:18px;">' +
            '</label>' +
          '</div>' +
        '</section>';

      const reqBtn = host.querySelector('.l217-req-notify-perm');
      if (reqBtn && supported) {
        reqBtn.addEventListener('click', async function () {
          try {
            const result = await global.Notification.requestPermission();
            if (result === 'granted') {
              if (Lunch217.UI) Lunch217.UI.toast('已開啟即時通知權限！', 'success');
              if (typeof cfg.onPermissionGranted === 'function') cfg.onPermissionGranted();
            } else if (Lunch217.UI) {
              Lunch217.UI.toast('尚未取得通知權限，可隨時於瀏覽器設定調整', 'warn');
            }
            render();
          } catch (err) {
            console.warn('[Lunch217.CommunityAbout] Notification permission error:', err);
          }
        });
      }

      host.querySelectorAll('.l217-np-toggle').forEach(function (chk) {
        chk.addEventListener('change', function () {
          const key = chk.getAttribute('data-key');
          const next = {};
          next[key] = chk.checked;
          const saved = saveNotificationPrefs(next);
          if (typeof cfg.onPrefsChange === 'function') cfg.onPrefsChange(saved);
          if (Lunch217.UI) Lunch217.UI.toast('已更新通知設定', 'success', 1500);
        });
      });
    }

    render();
    return { refresh: render };
  }

  /* =========================================================================
   * 5. 「關於本站」定稿卡片（v3.2.0 定案第 10、33、80、83、95 項）
   * ========================================================================= */
  function renderAboutSection(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      slogan: ABOUT_SLOGAN,
      originParagraphs: ABOUT_ORIGIN_PARAGRAPHS,
      version: Lunch217.Version || '3.2.0',
      buildDate: Lunch217.BuildDate || '2026-12-06',
      changelog: DEFAULT_CHANGELOG,
      credits: '獻給 217 班每一位同學與辛勞的午餐負責人。'
    }, config || {});

    const originHtml = (cfg.originParagraphs || []).map(function (p) {
      return '<p style="margin:0 0 10px;font-size:14px;line-height:1.7;color:var(--l217-text-secondary);">' + esc(p) + '</p>';
    }).join('');

    const changelogHtml = (cfg.changelog || []).map(function (entry) {
      const items = (entry.highlights || []).map(function (h) {
        return '<li style="margin-bottom:5px;">' + esc(h) + '</li>';
      }).join('');
      return (
        '<div style="margin-bottom:12px;">' +
          '<div style="font-weight:700;font-size:14px;margin-bottom:4px;">' +
            esc(entry.version) + ' <span style="font-weight:500;font-size:12.5px;color:var(--l217-text-secondary);">(' + esc(entry.date) + ')</span>' +
          '</div>' +
          '<ul style="margin:0;padding-left:18px;font-size:13.5px;line-height:1.6;color:var(--l217-text-secondary);">' + items + '</ul>' +
        '</div>'
      );
    }).join('');

    host.innerHTML =
      '<section class="l217-status-card" aria-label="關於本站">' +
        '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">' +
          '<h3 style="margin:0;font-size:18px;font-weight:800;">關於 217 午餐訂購系統</h3>' +
          '<span class="l217-badge is-info">v' + esc(cfg.version) + ' · 更新於 ' + esc(cfg.buildDate) + '</span>' +
        '</div>' +

        '<blockquote style="margin:0 0 14px;padding:12px 14px;border-left:3.5px solid var(--l217-accent);background:var(--l217-surface-muted);border-radius:0 12px 12px 0;font-size:14.5px;font-weight:600;line-height:1.65;color:var(--l217-text);">' +
          '「' + esc(cfg.slogan) + '」' +
        '</blockquote>' +

        '<div style="margin-bottom:12px;">' + originHtml + '</div>' +

        '<details style="margin:12px 0;padding:10px 12px;border-radius:12px;border:1px solid var(--l217-border);background:var(--l217-surface-muted);">' +
          '<summary style="cursor:pointer;font-size:14px;font-weight:700;user-select:none;">📜 系統變革歷程與鳴謝（點擊展開／收合）</summary>' +
          '<div style="margin-top:12px;">' + changelogHtml +
            '<div style="font-size:13px;color:var(--l217-text-secondary);padding-top:8px;border-top:1px dashed var(--l217-border);">' + esc(cfg.credits) + '</div>' +
          '</div>' +
        '</details>' +

        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">' +
          '<button type="button" class="l217-btn l217-about-check-update">🔄 檢查新版本</button>' +
          '<button type="button" class="l217-btn l217-about-install-guide">📲 加入主畫面教學</button>' +
          '<button type="button" class="l217-btn l217-about-clear-cache" style="color:var(--l217-danger);border-color:#fca5a5;">🧹 清除本機快取並重載</button>' +
        '</div>' +
      '</section>';

    host.querySelector('.l217-about-check-update').addEventListener('click', function () {
      if (Lunch217.PWA) Lunch217.PWA.checkForUpdate(true);
    });
    host.querySelector('.l217-about-install-guide').addEventListener('click', function () {
      if (Lunch217.PWA) Lunch217.PWA.openInstallGuide();
    });
    host.querySelector('.l217-about-clear-cache').addEventListener('click', function () {
      if (Lunch217.PWA) Lunch217.PWA.forceClearCacheAndReload();
    });

    return { version: cfg.version, slogan: cfg.slogan };
  }

  /* =========================================================================
   * 6. 統一一鍵執行所有非破壞性前台文案與元件潤飾
   * ========================================================================= */
  function applyAllDomPolishes(root) {
    const scope = root || document.body;
    if (!scope) return;
    unifyTerminology(scope);
    polishLeaderboardAndWishlist(scope);
    polishFeedbackSection(scope);
    if (Lunch217.PersonalAccount && typeof Lunch217.PersonalAccount.convergeBackupBoard === 'function') {
      Lunch217.PersonalAccount.convergeBackupBoard(scope);
    }
  }

  Lunch217.CommunityAbout = {
    SLOGAN: ABOUT_SLOGAN,
    unifyTerminology: unifyTerminology,
    polishLeaderboardAndWishlist: polishLeaderboardAndWishlist,
    polishFeedbackSection: polishFeedbackSection,
    getNotificationPrefs: getNotificationPrefs,
    saveNotificationPrefs: saveNotificationPrefs,
    renderNotificationSettings: renderNotificationSettings,
    renderAboutSection: renderAboutSection,
    applyAllDomPolishes: applyAllDomPolishes
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      applyAllDomPolishes(document.body);
    });
  } else {
    applyAllDomPolishes(document.body);
  }
})(window);
