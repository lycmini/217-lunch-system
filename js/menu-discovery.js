/**
 * 217 午餐訂購系統 v3.2.0 - 前台菜單探索、分類膠囊、總覽卡片與隨機挑餐模組
 * 路徑：js/menu-discovery.js
 * 依賴：js/core-utils.js (window.Lunch217), css/v320-layout-ui.css
 */
(function (global) {
  'use strict';

  const Lunch217 = (global.Lunch217 = global.Lunch217 || {});
  const FAV_KEY_PREFIX = 'favorites_seat_';
  const SEARCH_HISTORY_KEY = 'menu_search_history_v320';
  const MAX_SEARCH_HISTORY = 10;

  let _countdownTimerId = null;

  function esc(str) {
    return Lunch217.Safe ? Lunch217.Safe.escapeHtml(str) : String(str || '');
  }

  function formatMoney(n) {
    return Lunch217.Money ? Lunch217.Money.format(n) : '$' + Number(n || 0);
  }

  function getSeatStorageKey(seatNo) {
    return FAV_KEY_PREFIX + String(seatNo || 'guest');
  }

  /* =========================================================================
   * 1. 收藏／最愛與搜尋歷史（本機持久化）
   * ========================================================================= */
  function getFavorites(seatNo) {
    const list = Lunch217.Safe ? Lunch217.Safe.storageGet(getSeatStorageKey(seatNo), []) : [];
    return Array.isArray(list) ? list : [];
  }

  function isFavorite(seatNo, dishKey) {
    return getFavorites(seatNo).indexOf(String(dishKey)) !== -1;
  }

  function toggleFavorite(seatNo, dishKey, dishName) {
    const key = String(dishKey || '');
    if (!key) return false;
    const list = getFavorites(seatNo);
    const idx = list.indexOf(key);
    let added = false;
    if (idx === -1) {
      list.unshift(key);
      added = true;
    } else {
      list.splice(idx, 1);
      added = false;
    }
    if (Lunch217.Safe) {
      Lunch217.Safe.storageSet(getSeatStorageKey(seatNo), list);
    }
    if (Lunch217.UI) {
      Lunch217.UI.toast(
        added ? '已將「' + (dishName || '品項') + '」加入最愛' : '已取消收藏「' + (dishName || '品項') + '」',
        added ? 'success' : 'info',
        1800
      );
    }
    if (Lunch217.Events) {
      Lunch217.Events.emit('menu:favorites-changed', { seatNo: seatNo, dishKey: key, added: added, list: list });
    }
    return added;
  }

  function getSearchHistory() {
    const list = Lunch217.Safe ? Lunch217.Safe.storageGet(SEARCH_HISTORY_KEY, []) : [];
    return Array.isArray(list) ? list : [];
  }

  function pushSearchHistory(keyword) {
    const clean = Lunch217.Safe ? Lunch217.Safe.sanitizeText(keyword, 40) : String(keyword || '').trim();
    if (!clean) return getSearchHistory();
    const next = getSearchHistory().filter(function (w) { return w !== clean; });
    next.unshift(clean);
    const trimmed = next.slice(0, MAX_SEARCH_HISTORY);
    if (Lunch217.Safe) Lunch217.Safe.storageSet(SEARCH_HISTORY_KEY, trimmed);
    return trimmed;
  }

  function clearSearchHistory(targetWord) {
    if (!targetWord) {
      if (Lunch217.Safe) Lunch217.Safe.storageSet(SEARCH_HISTORY_KEY, []);
      return [];
    }
    const next = getSearchHistory().filter(function (w) { return w !== targetWord; });
    if (Lunch217.Safe) Lunch217.Safe.storageSet(SEARCH_HISTORY_KEY, next);
    return next;
  }

  /* =========================================================================
   * 2. 上方滑動分類膠囊選單（v3.2.0 定案第 9 項）
   * ========================================================================= */
  function renderCategoryPills(containerOrSelector, categories, options) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const opts = Object.assign({
      activeId: 'all',
      onSelect: null
    }, options || {});

    let activeId = String(opts.activeId || 'all');

    function updateOverflowState(wrapEl, barEl) {
      const canScrollRight = barEl.scrollWidth - barEl.clientWidth - barEl.scrollLeft > 8;
      wrapEl.classList.toggle('has-overflow-right', canScrollRight);
    }

    function render() {
      const items = Array.isArray(categories) ? categories : [];
      const pillsHtml = items.map(function (cat) {
        const id = String(cat.id !== undefined ? cat.id : cat);
        const label = String(cat.label !== undefined ? cat.label : cat);
        const count = typeof cat.count === 'number' ? ' <span style="opacity:0.75;font-size:12px;">(' + cat.count + ')</span>' : '';
        const active = id === activeId;
        return (
          '<button type="button" class="l217-cat-pill' + (active ? ' is-active' : '') + '" ' +
            'data-cat-id="' + esc(id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
            esc(label) + count +
          '</button>'
        );
      }).join('');

      host.innerHTML =
        '<div class="l217-category-bar-wrap">' +
          '<div class="l217-category-bar" role="tablist" aria-label="餐點分類選單">' +
            pillsHtml +
          '</div>' +
        '</div>';

      const wrapEl = host.querySelector('.l217-category-bar-wrap');
      const barEl = host.querySelector('.l217-category-bar');

      barEl.querySelectorAll('.l217-cat-pill').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeId = btn.getAttribute('data-cat-id') || 'all';
          barEl.querySelectorAll('.l217-cat-pill').forEach(function (other) {
            const isSel = other.getAttribute('data-cat-id') === activeId;
            other.classList.toggle('is-active', isSel);
            other.setAttribute('aria-pressed', isSel ? 'true' : 'false');
          });
          btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
          if (typeof opts.onSelect === 'function') {
            opts.onSelect(activeId);
          }
          if (Lunch217.Events) {
            Lunch217.Events.emit('menu:category-changed', { categoryId: activeId });
          }
        });
      });

      barEl.addEventListener('scroll', function () { updateOverflowState(wrapEl, barEl); }, { passive: true });
      global.addEventListener('resize', function () { updateOverflowState(wrapEl, barEl); }, { passive: true });
      global.requestAnimationFrame(function () { updateOverflowState(wrapEl, barEl); });
    }

    render();
    return {
      setActive: function (nextId) {
        activeId = String(nextId || 'all');
        render();
      }
    };
  }

  /* =========================================================================
   * 3. 截單倒數計時器元件（v3.2.0 定案第 19 項）
   * ========================================================================= */
  function mountCutoffCountdown(containerOrSelector, options) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const opts = Object.assign({
      cutoffTime: '10:00',
      isManuallyClosed: false,
      restaurantName: '',
      closedNote: '今日已截單，仍可查詢既有訂單與繳費資訊'
    }, options || {});

    function paint() {
      if (opts.isManuallyClosed) {
        host.innerHTML =
          '<div class="l217-cutoff-bar is-passed" role="status">' +
            '<span>🔒 ' + esc(opts.closedNote) + '</span>' +
            '<span class="l217-badge is-danger">已截單</span>' +
          '</div>';
        return;
      }

      const info = Lunch217.Time
        ? Lunch217.Time.getCutoffCountdown(opts.cutoffTime)
        : { valid: true, isPassed: false, isUrgent15: false, isUrgent5: false, label: '截單時間 ' + opts.cutoffTime };

      let cls = 'l217-cutoff-bar';
      let icon = '⏰';
      if (info.isPassed) {
        cls += ' is-passed';
        icon = '🔒';
      } else if (info.isUrgent5) {
        cls += ' is-urgent-5';
        icon = '⚡';
      } else if (info.isUrgent15) {
        cls += ' is-urgent-15';
        icon = '⏳';
      }

      const prefix = opts.restaurantName ? esc(opts.restaurantName) + ' · ' : '';
      const subText = info.isPassed
        ? '已超過今日截單時間 (' + esc(opts.cutoffTime) + ')'
        : (info.isUrgent5 ? '即將截單，請儘速送出訂單' : '截單時間 ' + esc(opts.cutoffTime));

      host.innerHTML =
        '<div class="' + cls + '" role="status">' +
          '<span>' + icon + ' ' + prefix + esc(info.label) + '</span>' +
          '<span style="font-size:12.5px;opacity:0.9;">' + subText + '</span>' +
        '</div>';
    }

    paint();
    if (_countdownTimerId) global.clearInterval(_countdownTimerId);
    _countdownTimerId = global.setInterval(paint, 1000);

    return {
      update: function (nextOpts) {
        Object.assign(opts, nextOpts || {});
        paint();
      },
      destroy: function () {
        if (_countdownTimerId) {
          global.clearInterval(_countdownTimerId);
          _countdownTimerId = null;
        }
      }
    };
  }

  /* =========================================================================
   * 4. 關鍵字＋價格上限＋標籤過濾核心（含關鍵字高亮）
   * ========================================================================= */
  function highlightKeyword(text, keyword) {
    const safeText = esc(text);
    const cleanKey = String(keyword || '').trim();
    if (!cleanKey) return safeText;
    const escapedRegex = cleanKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safeText.replace(new RegExp('(' + escapedRegex + ')', 'gi'), '<mark style="background:#fef08a;color:#0f172a;padding:0 2px;border-radius:3px;">$1</mark>');
    } catch (_) {
      return safeText;
    }
  }

  function filterDishes(restaurants, filterState) {
    const f = Object.assign({
      keyword: '',
      maxPrice: null,
      onlyFavorites: false,
      onlyCustomizable: false,
      onlyUnder100: false,
      category: 'all',
      seatNo: '',
      favoritesSet: null
    }, filterState || {});

    const kw = String(f.keyword || '').trim().toLowerCase();
    const maxP = f.onlyUnder100 ? 100 : (Number(f.maxPrice) > 0 ? Number(f.maxPrice) : null);
    const favSet = f.favoritesSet || new Set(getFavorites(f.seatNo));

    return (restaurants || []).map(function (rest) {
      const restNameLower = String(rest.name || '').toLowerCase();
      const matchedItems = (rest.items || []).filter(function (item) {
        const dishKey = String(item.key || (rest.id + '::' + item.name));
        const price = Number(item.price || 0);

        if (maxP !== null && price > maxP) return false;
        if (f.onlyFavorites && !favSet.has(dishKey)) return false;
        if (f.onlyCustomizable && !item.customizable && !(item.options && item.options.length)) return false;
        if (f.category && f.category !== 'all') {
          const itemCat = String(item.category || rest.category || '');
          if (itemCat !== f.category && String(rest.id) !== f.category) return false;
        }
        if (kw) {
          const hay = (restNameLower + ' ' + String(item.name || '') + ' ' + String(item.description || '') + ' ' + String(item.tags || '')).toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      });

      return Object.assign({}, rest, { items: matchedItems });
    }).filter(function (rest) {
      return rest.items.length > 0 || (!kw && maxP === null && !f.onlyFavorites && f.category === 'all');
    });
  }

  /* =========================================================================
   * 5. 手機版菜單總覽重整：每家餐廳獨立卡片、可收合、不截斷文字、含避雷與熱度標籤
   *    （v3.2.0 定案第 6、17、20、36、37、41、42、47、48 項）
   * ========================================================================= */
  function renderMenuOverview(containerOrSelector, config) {
    const host = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!host) return null;

    const cfg = Object.assign({
      restaurants: [],
      seatNo: '',
      recentEatenMap: {},   // { "restId::dishName": "yesterday" | "week" }
      popularSet: new Set(),
      avoidKeywords: [],    // 個人忌口關鍵字陣列，例如 ['牛', '辣']
      defaultOpenFirst: true,
      onPickDish: null
    }, config || {});

    const filterState = {
      keyword: '',
      maxPrice: '',
      onlyFavorites: false,
      onlyUnder100: false,
      onlyCustomizable: false,
      category: 'all'
    };

    const openState = Object.create(null);
    (cfg.restaurants || []).forEach(function (r, idx) {
      openState[String(r.id || idx)] = cfg.defaultOpenFirst ? idx === 0 : false;
    });

    function renderFilterBar() {
      const history = getSearchHistory();
      const historyChips = history.length
        ? '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;font-size:12px;">' +
            '<span style="color:var(--l217-text-secondary);">最近搜尋：</span>' +
            history.map(function (w) {
              return '<button type="button" class="l217-hist-chip" data-word="' + esc(w) + '" ' +
                'style="padding:3px 9px;border-radius:999px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);cursor:pointer;font-size:12px;">' +
                esc(w) + '</button>';
            }).join('') +
            '<button type="button" class="l217-hist-clear" style="background:none;border:none;color:var(--l217-text-secondary);cursor:pointer;text-decoration:underline;font-size:12px;">清除</button>' +
          '</div>'
        : '';

      return (
        '<div class="l217-status-card" style="margin-bottom:14px;">' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
            '<div style="position:relative;flex:1 1 180px;min-width:0;">' +
              '<input type="search" class="l217-menu-kw" value="' + esc(filterState.keyword) + '" ' +
                'placeholder="搜尋餐點或餐廳名稱..." aria-label="搜尋餐點或餐廳" ' +
                'style="width:100%;box-sizing:border-box;padding:9px 32px 9px 12px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' +
              (filterState.keyword ? '<button type="button" class="l217-kw-clear" aria-label="清除搜尋" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);border:none;background:none;color:var(--l217-text-secondary);font-size:16px;cursor:pointer;">×</button>' : '') +
            '</div>' +
            '<input type="number" inputmode="numeric" min="0" step="5" class="l217-menu-max-price" value="' + esc(filterState.maxPrice) + '" ' +
              'placeholder="預算上限($)" aria-label="價格上限" ' +
              'style="width:118px;box-sizing:border-box;padding:9px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:14px;">' +
            '<button type="button" class="l217-btn l217-btn-random-pick">🎲 隨機挑一餐</button>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">' +
            '<button type="button" class="l217-cat-pill l217-filter-under100' + (filterState.onlyUnder100 ? ' is-active' : '') + '" style="padding:6px 12px;font-size:13px;">💰 百元內</button>' +
            '<button type="button" class="l217-cat-pill l217-filter-fav' + (filterState.onlyFavorites ? ' is-active' : '') + '" style="padding:6px 12px;font-size:13px;">⭐ 只看最愛</button>' +
            '<button type="button" class="l217-cat-pill l217-filter-custom' + (filterState.onlyCustomizable ? ' is-active' : '') + '" style="padding:6px 12px;font-size:13px;">🛠️ 可客製化</button>' +
            '<button type="button" class="l217-btn l217-btn-toggle-all" style="padding:6px 12px;font-size:13px;">全部展開／收合</button>' +
          '</div>' +
          historyChips +
        '</div>'
      );
    }

    function renderDishRow(rest, item, favSet) {
      const dishKey = String(item.key || (rest.id + '::' + item.name));
      const isFav = favSet.has(dishKey);
      const eatenStatus = (cfg.recentEatenMap || {})[dishKey];
      const isPop = (cfg.popularSet instanceof Set && cfg.popularSet.has(dishKey)) || Boolean(item.isPopular);
      const isSoldOut = Boolean(item.soldOut) || (typeof item.remaining === 'number' && item.remaining <= 0);
      const isClosedRest = Boolean(rest.isClosedToday);

      // 個人忌口溫和提醒檢查
      const avoidList = Array.isArray(cfg.avoidKeywords) ? cfg.avoidKeywords : [];
      const dishText = String(item.name || '') + ' ' + String(item.description || '');
      const hitAvoid = avoidList.filter(function (k) { return k && dishText.indexOf(k) !== -1; });

      const badges = [];
      if (isPop) badges.push('<span class="l217-badge is-warn">🔥 班上熱門</span>');
      if (item.isNew) badges.push('<span class="l217-badge is-info">🆕 本週新菜</span>');
      if (eatenStatus === 'yesterday') badges.push('<span class="l217-badge">昨天吃過</span>');
      else if (eatenStatus === 'week') badges.push('<span class="l217-badge">本週吃過</span>');
      if (typeof item.remaining === 'number' && item.remaining > 0) {
        badges.push('<span class="l217-badge is-warn">限量剩 ' + item.remaining + ' 份</span>');
      }
      if (isSoldOut) badges.push('<span class="l217-badge is-danger">今日已售完</span>');
      if (hitAvoid.length) {
        badges.push('<span class="l217-badge is-danger">⚠ 含忌口：' + esc(hitAvoid.join('、')) + '</span>');
      }

      const origPriceHtml = item.originalPrice && Number(item.originalPrice) > Number(item.price)
        ? '<span style="text-decoration:line-through;font-size:12px;color:var(--l217-text-secondary);margin-right:4px;">' + esc(formatMoney(item.originalPrice)) + '</span>'
        : '';

      const comboHtml = Array.isArray(item.comboParts) && item.comboParts.length
        ? '<div class="l217-dish-desc">📦 套餐內容：' + esc(item.comboParts.join(' ＋ ')) + '</div>'
        : '';

      const imgHtml = item.imageUrl
        ? '<img src="' + esc(item.imageUrl) + '" alt="' + esc(item.name) + '" loading="lazy" ' +
            'onerror="this.style.display=\'none\';if(this.nextElementSibling)this.nextElementSibling.style.display=\'flex\';" ' +
            'style="width:56px;height:56px;border-radius:10px;object-fit:cover;flex-shrink:0;border:1px solid var(--l217-border);">' +
          '<div style="display:none;width:56px;height:56px;border-radius:10px;align-items:center;justify-content:center;background:var(--l217-surface-muted);font-size:20px;flex-shrink:0;">🍱</div>'
        : '';

      const disabledAttr = (isSoldOut || isClosedRest) ? ' disabled style="opacity:0.45;cursor:not-allowed;padding:6px 10px;font-size:12.5px;"' : ' style="padding:6px 10px;font-size:12.5px;"';

      return (
        '<div class="l217-dish-row" data-dish-key="' + esc(dishKey) + '">' +
          imgHtml +
          '<div class="l217-dish-info">' +
            '<div class="l217-dish-name">' + highlightKeyword(item.name, filterState.keyword) + '</div>' +
            (item.description ? '<div class="l217-dish-desc">' + esc(item.description) + '</div>' : '') +
            comboHtml +
            (badges.length ? '<div class="l217-dish-badges">' + badges.join('') + '</div>' : '') +
          '</div>' +
          '<div class="l217-dish-price-col">' +
            '<div class="l217-dish-price">' + origPriceHtml + esc(formatMoney(item.price)) + '</div>' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
              '<button type="button" class="l217-btn l217-fav-toggle" data-dish-key="' + esc(dishKey) + '" data-dish-name="' + esc(item.name) + '" ' +
                'aria-label="' + (isFav ? '取消收藏' : '加入最愛') + '" style="padding:5px 8px;min-height:34px;">' +
                (isFav ? '⭐' : '☆') +
              '</button>' +
              (typeof cfg.onPickDish === 'function'
                ? '<button type="button" class="l217-btn l217-btn-primary l217-pick-dish" data-rest-id="' + esc(rest.id) + '" data-dish-key="' + esc(dishKey) + '"' + disabledAttr + '>' +
                    (isSoldOut ? '已售完' : (isClosedRest ? '公休中' : '選擇')) +
                  '</button>'
                : '') +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    function render() {
      const favSet = new Set(getFavorites(cfg.seatNo));
      const filtered = filterDishes(cfg.restaurants, Object.assign({}, filterState, {
        seatNo: cfg.seatNo,
        favoritesSet: favSet
      }));

      let cardsHtml = '';
      if (!filtered.length) {
        cardsHtml =
          '<div class="l217-status-card" style="text-align:center;padding:28px 16px;">' +
            '<div style="font-size:28px;margin-bottom:8px;">🍽️</div>' +
            '<div style="font-weight:700;margin-bottom:6px;">找不到符合條件的餐點</div>' +
            '<div style="font-size:13px;color:var(--l217-text-secondary);margin-bottom:14px;">試試調整預算上限、清除關鍵字或取消篩選條件</div>' +
            '<button type="button" class="l217-btn l217-btn-primary l217-reset-filters">清除所有篩選條件</button>' +
          '</div>';
      } else {
        cardsHtml = '<div class="l217-menu-overview-list">' + filtered.map(function (rest, idx) {
          const rid = String(rest.id || idx);
          const isOpen = Boolean(filterState.keyword || filterState.onlyFavorites || filterState.onlyUnder100 || filterState.maxPrice || openState[rid]);
          const closedBadge = rest.isClosedToday
            ? '<span class="l217-badge is-danger">今日公休' + (rest.closedReason ? '：' + esc(rest.closedReason) : '') + '</span>'
            : '';
          const metaParts = [];
          if (rest.businessHours) metaParts.push('🕒 營業 ' + esc(rest.businessHours));
          if (rest.cutoffTime) metaParts.push('⏰ 截單 ' + esc(rest.cutoffTime));
          metaParts.push('共 ' + rest.items.length + ' 道');

          return (
            '<article class="l217-rest-card' + (isOpen ? ' is-open' : '') + '" data-rest-id="' + esc(rid) + '">' +
              '<button type="button" class="l217-rest-card-header" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
                '<div style="min-width:0;flex:1 1 auto;">' +
                  '<div class="l217-rest-card-title">' + esc(rest.name) + ' ' + closedBadge + '</div>' +
                  '<div class="l217-rest-card-meta">' + metaParts.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div>' +
                '</div>' +
                '<span class="l217-rest-chevron" aria-hidden="true">▼</span>' +
              '</button>' +
              '<div class="l217-rest-card-body">' +
                rest.items.map(function (item) { return renderDishRow(rest, item, favSet); }).join('') +
              '</div>' +
            '</article>'
          );
        }).join('') + '</div>';
      }

      host.innerHTML = renderFilterBar() + cardsHtml;
      bindEvents(filtered);
    }

    function bindEvents(filteredRestaurants) {
      const kwInput = host.querySelector('.l217-menu-kw');
      const priceInput = host.querySelector('.l217-menu-max-price');

      if (kwInput) {
        kwInput.addEventListener('change', function () {
          filterState.keyword = kwInput.value.trim();
          if (filterState.keyword) pushSearchHistory(filterState.keyword);
          render();
        });
        kwInput.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            filterState.keyword = kwInput.value.trim();
            if (filterState.keyword) pushSearchHistory(filterState.keyword);
            render();
          }
        });
      }

      const kwClear = host.querySelector('.l217-kw-clear');
      if (kwClear) {
        kwClear.addEventListener('click', function () {
          filterState.keyword = '';
          render();
        });
      }

      if (priceInput) {
        priceInput.addEventListener('change', function () {
          filterState.maxPrice = priceInput.value.trim();
          filterState.onlyUnder100 = false;
          render();
        });
      }

      host.querySelectorAll('.l217-hist-chip').forEach(function (btn) {
        btn.addEventListener('click', function () {
          filterState.keyword = btn.getAttribute('data-word') || '';
          render();
        });
      });

      const histClear = host.querySelector('.l217-hist-clear');
      if (histClear) {
        histClear.addEventListener('click', function () {
          clearSearchHistory();
          render();
        });
      }

      const under100Btn = host.querySelector('.l217-filter-under100');
      if (under100Btn) {
        under100Btn.addEventListener('click', function () {
          filterState.onlyUnder100 = !filterState.onlyUnder100;
          if (filterState.onlyUnder100) filterState.maxPrice = '100';
          else if (filterState.maxPrice === '100') filterState.maxPrice = '';
          render();
        });
      }

      const favFilterBtn = host.querySelector('.l217-filter-fav');
      if (favFilterBtn) {
        favFilterBtn.addEventListener('click', function () {
          filterState.onlyFavorites = !filterState.onlyFavorites;
          render();
        });
      }

      const customFilterBtn = host.querySelector('.l217-filter-custom');
      if (customFilterBtn) {
        customFilterBtn.addEventListener('click', function () {
          filterState.onlyCustomizable = !filterState.onlyCustomizable;
          render();
        });
      }

      const toggleAllBtn = host.querySelector('.l217-btn-toggle-all');
      if (toggleAllBtn) {
        toggleAllBtn.addEventListener('click', function () {
          const allOpen = (cfg.restaurants || []).every(function (r, idx) {
            return Boolean(openState[String(r.id || idx)]);
          });
          (cfg.restaurants || []).forEach(function (r, idx) {
            openState[String(r.id || idx)] = !allOpen;
          });
          render();
        });
      }

      const resetBtn = host.querySelector('.l217-reset-filters');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          filterState.keyword = '';
          filterState.maxPrice = '';
          filterState.onlyFavorites = false;
          filterState.onlyUnder100 = false;
          filterState.onlyCustomizable = false;
          filterState.category = 'all';
          render();
        });
      }

      const randomBtn = host.querySelector('.l217-btn-random-pick');
      if (randomBtn) {
        randomBtn.addEventListener('click', function () {
          openRandomMealPicker(filteredRestaurants.length ? filteredRestaurants : cfg.restaurants, cfg.onPickDish);
        });
      }

      // 餐廳卡片收合切換
      host.querySelectorAll('.l217-rest-card-header').forEach(function (headBtn) {
        headBtn.addEventListener('click', function () {
          const card = headBtn.closest('.l217-rest-card');
          const rid = card.getAttribute('data-rest-id');
          const nextOpen = !card.classList.contains('is-open');
          openState[rid] = nextOpen;
          card.classList.toggle('is-open', nextOpen);
          headBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        });
      });

      // 收藏星號切換
      host.querySelectorAll('.l217-fav-toggle').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          const key = btn.getAttribute('data-dish-key');
          const name = btn.getAttribute('data-dish-name');
          const added = toggleFavorite(cfg.seatNo, key, name);
          btn.textContent = added ? '⭐' : '☆';
          if (filterState.onlyFavorites && !added) render();
        });
      });

      // 選擇品項回呼
      host.querySelectorAll('.l217-pick-dish').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (btn.disabled || typeof cfg.onPickDish !== 'function') return;
          const rid = btn.getAttribute('data-rest-id');
          const dkey = btn.getAttribute('data-dish-key');
          const rest = (cfg.restaurants || []).find(function (r) { return String(r.id) === String(rid); });
          if (!rest) return;
          const item = (rest.items || []).find(function (it) {
            return String(it.key || (rest.id + '::' + it.name)) === String(dkey);
          });
          if (item) cfg.onPickDish(rest, item);
        });
      });
    }

    render();
    return {
      refresh: function (nextCfg) {
        Object.assign(cfg, nextCfg || {});
        render();
      },
      setCategory: function (catId) {
        filterState.category = String(catId || 'all');
        render();
      }
    };
  }

  /* =========================================================================
   * 6. 「隨機幫我挑一餐」小工具彈窗（v3.2.0 定案第 42 項）
   * ========================================================================= */
  function openRandomMealPicker(restaurants, onSelectDish) {
    const pool = [];
    (restaurants || []).forEach(function (rest) {
      if (rest.isClosedToday) return;
      (rest.items || []).forEach(function (item) {
        const isSoldOut = Boolean(item.soldOut) || (typeof item.remaining === 'number' && item.remaining <= 0);
        if (!isSoldOut) {
          pool.push({ rest: rest, item: item });
        }
      });
    });

    if (!pool.length) {
      if (Lunch217.UI) Lunch217.UI.toast('目前沒有可供隨機挑選的營業中餐點', 'warn');
      return;
    }

    let currentPick = null;
    let budgetLimit = '';
    let selectedRestId = 'all';

    function roll() {
      const candidates = pool.filter(function (entry) {
        if (selectedRestId !== 'all' && String(entry.rest.id) !== String(selectedRestId)) return false;
        if (Number(budgetLimit) > 0 && Number(entry.item.price || 0) > Number(budgetLimit)) return false;
        return true;
      });
      if (!candidates.length) {
        currentPick = null;
        return;
      }
      currentPick = candidates[Math.floor(Math.random() * candidates.length)];
    }

    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10055;background:rgba(15,23,42,0.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px;';

    const restOptions = '<option value="all">不限餐廳</option>' + (restaurants || []).filter(function (r) {
      return !r.isClosedToday;
    }).map(function (r) {
      return '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>';
    }).join('');

    function close() {
      if (Lunch217.UI) Lunch217.UI.lockBodyScroll(false);
      overlay.remove();
    }

    function paint() {
      const resultHtml = currentPick
        ? '<div style="padding:16px;border-radius:14px;background:var(--l217-surface-muted);border:1px solid var(--l217-border);text-align:center;margin:14px 0;">' +
            '<div style="font-size:12.5px;color:var(--l217-text-secondary);">' + esc(currentPick.rest.name) + '</div>' +
            '<div style="font-size:19px;font-weight:800;margin:6px 0;color:var(--l217-text);">' + esc(currentPick.item.name) + '</div>' +
            '<div style="font-size:16px;font-weight:700;color:var(--l217-accent);">' + esc(formatMoney(currentPick.item.price)) + '</div>' +
          '</div>'
        : '<div style="padding:18px;border-radius:14px;background:var(--l217-warn-bg);color:var(--l217-warn);text-align:center;margin:14px 0;font-size:13.5px;font-weight:600;">此條件下沒有符合的餐點，請調高預算或改為不限餐廳</div>';

      overlay.innerHTML =
        '<div style="width:100%;max-width:400px;background:var(--l217-surface);color:var(--l217-text);border-radius:18px;padding:20px;box-shadow:0 20px 45px rgba(0,0,0,0.25);">' +
          '<h3 style="margin:0 0 12px;font-size:17px;font-weight:700;">🎲 隨機幫我挑一餐</h3>' +
          '<div style="display:flex;gap:8px;">' +
            '<select class="l217-rnd-rest" style="flex:1 1 auto;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' + restOptions + '</select>' +
            '<input type="number" inputmode="numeric" class="l217-rnd-budget" value="' + esc(budgetLimit) + '" placeholder="預算上限" style="width:104px;padding:8px 10px;border-radius:10px;border:1px solid var(--l217-border);background:var(--l217-surface);color:var(--l217-text);font-size:13.5px;">' +
          '</div>' +
          resultHtml +
          '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">' +
            '<button type="button" class="l217-btn l217-rnd-close">關閉</button>' +
            '<button type="button" class="l217-btn l217-rnd-reroll">🔄 換一道</button>' +
            (currentPick && typeof onSelectDish === 'function'
              ? '<button type="button" class="l217-btn l217-btn-primary l217-rnd-go">直接去點這道</button>'
              : '') +
          '</div>' +
        '</div>';

      const restSel = overlay.querySelector('.l217-rnd-rest');
      restSel.value = selectedRestId;
      restSel.addEventListener('change', function () {
        selectedRestId = restSel.value;
        roll();
        paint();
      });

      const budgetEl = overlay.querySelector('.l217-rnd-budget');
      budgetEl.addEventListener('change', function () {
        budgetLimit = budgetEl.value.trim();
        roll();
        paint();
      });

      overlay.querySelector('.l217-rnd-close').addEventListener('click', close);
      overlay.querySelector('.l217-rnd-reroll').addEventListener('click', function () {
        roll();
        paint();
      });

      const goBtn = overlay.querySelector('.l217-rnd-go');
      if (goBtn) {
        goBtn.addEventListener('click', function () {
          const picked = currentPick;
          close();
          if (picked && typeof onSelectDish === 'function') {
            onSelectDish(picked.rest, picked.item);
          }
        });
      }
    }

    roll();
    paint();
    if (Lunch217.UI) {
      Lunch217.UI.bindModalDismiss(overlay, close);
      Lunch217.UI.lockBodyScroll(true);
    }
    document.body.appendChild(overlay);
  }

  Lunch217.MenuDiscovery = {
    getFavorites: getFavorites,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    getSearchHistory: getSearchHistory,
    pushSearchHistory: pushSearchHistory,
    clearSearchHistory: clearSearchHistory,
    filterDishes: filterDishes,
    highlightKeyword: highlightKeyword,
    renderCategoryPills: renderCategoryPills,
    mountCutoffCountdown: mountCutoffCountdown,
    renderMenuOverview: renderMenuOverview,
    openRandomMealPicker: openRandomMealPicker
  };
})(window);
