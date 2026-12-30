(function () {
  'use strict';

  var core = require('./main.js');
  var CACHE_KEY = core.cacheKey;
  var summaryRevision = 0;
  var loadRevision = 0;
  var publication = null;
  var writes = Promise.resolve();
  var changingDisplay = false;
  var state = { items: [], totalSources: 0, updatedAt: 0, filter: 'unread', role: 'guest', settings: { maxItems: 12, defaultFilter: 'unread' }, display: { showSubscriptions: true }, loading: false };

  function hasPermission(permission) {
    try {
      if (typeof Tapp === 'undefined') return false;
      if (Array.isArray(Tapp.permissions)) return Tapp.permissions.indexOf(permission) >= 0;
      var info = Tapp.lifecycle && Tapp.lifecycle.getInfo ? Tapp.lifecycle.getInfo() : null;
      return Boolean(info && Array.isArray(info.permissions) && info.permissions.indexOf(permission) >= 0);
    } catch (error) {
      return false;
    }
  }

  function asArray(value) {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'object') return [];
    return value.items || value.articles || value.data || value.results || [];
  }

  function text(value, fallback) {
    var result = value == null ? '' : String(value).trim();
    return result || fallback || '';
  }

  function normalizeItem(raw, index) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var source = raw.source && typeof raw.source === 'object' ? raw.source : {};
    var sourceName = typeof raw.source === 'string' ? raw.source : '';
    return {
      id: text(raw.id || raw.item_id || raw.article_id, 'item-' + index),
      title: text(raw.title || raw.name, '未命名内容'),
      excerpt: text(raw.summary || raw.excerpt || raw.description || raw.content_text || raw.content, ''),
      source: text(raw.source_name || raw.feed_name || sourceName || source.name || source.title, 'Phantasi'),
      url: text(raw.url || raw.link || raw.external_url, ''),
      publishedAt: raw.published_at || raw.publishedAt || raw.created_at || raw.createdAt || null,
      unread: raw.unread === true || raw.is_read === false || raw.read === false,
      starred: raw.starred === true || raw.is_starred === true || raw.favorite === true
    };
  }

  var trimExcerpt = core.trimExcerpt;
  var formatDate = core.formatDate;
  var setNodeText = core.setNodeText;

  async function loadSettings() {
    try {
      var settings = await Tapp.settings.getAll();
      if (settings && typeof settings === 'object') {
        state.settings.maxItems = Math.max(4, Math.min(30, Number(settings.maxItems) || 12));
        if (/^(unread|starred|all)$/.test(settings.defaultFilter)) state.settings.defaultFilter = settings.defaultFilter;
        state.display.showSubscriptions = settings.showSubscriptions !== false;
      }
    } catch (error) {}
    state.filter = state.settings.defaultFilter;
  }

  async function loadRole() {
    try {
      state.role = await Tapp.user.getRole();
    } catch (error) {
      state.role = 'guest';
    }
  }

  function renderAccess() {
    var badge = document.getElementById('roleBadge');
    var title = document.getElementById('accessTitle');
    var note = document.getElementById('accessNote');
    var aiGranted = hasPermission('ai:generate');
    if (state.role === 'admin') {
      setNodeText(badge, '管理员');
      setNodeText(title, '管理员模式');
      setNodeText(note, '可以修改安装设置、生成 AI 摘要、更新缓存并管理主页小组件。');
      if (badge) badge.className = 'role-badge admin';
    } else if (state.role === 'user') {
      setNodeText(badge, aiGranted ? '用户 · AI 已授权' : '登录用户');
      setNodeText(title, '个人访问');
      setNodeText(note, aiGranted ? '可以浏览简报并使用站长已下放的 AI 能力；安装设置仍仅管理员可改。' : '可以浏览简报；AI、安装设置和小组件管理需要管理员授权。');
      if (badge) badge.className = 'role-badge user';
    } else {
      setNodeText(badge, '访客可读');
      setNodeText(title, '访客访问');
      setNodeText(note, '可以浏览公开 Phantasi 简报和切换栏目；不能修改安装设置、生成 AI 摘要或管理小组件。');
      if (badge) badge.className = 'role-badge guest';
    }
  }

  function queryFor(filter) {
    // 宿主 phantasiList.list 读取 filter: 'all' | 'unread' | 'starred' 和 limit（映射为 per_page）。
    return { limit: 100, filter: filter };
  }

  async function fetchItems(filter) {
    if (!Tapp.phantasiList || typeof Tapp.phantasiList.list !== 'function') throw new Error('当前环境不支持 Phantasi 列表');
    var response = await Tapp.phantasiList.list(queryFor(filter));
    return asArray(response).map(normalizeItem);
  }

  async function fetchSourceCount() {
    if (!Tapp.phantasiList || typeof Tapp.phantasiList.sources !== 'function') return 0;
    try {
      var response = await Tapp.phantasiList.sources();
      if (Array.isArray(response)) return response.length;
      if (!response || typeof response !== 'object') return 0;
      var sources = response.items || response.sources || response.data || response.results;
      return Array.isArray(sources) ? sources.length : Number(response.total || response.count) || 0;
    } catch (error) {
      return 0;
    }
  }

  function filteredItems() {
    return state.items.filter(function (item) {
      if (!state.display.showSubscriptions) return false;
      if (state.filter === 'unread') return item.unread;
      if (state.filter === 'starred') return item.starred;
      return true;
    }).slice(0, state.settings.maxItems);
  }

  function queueWrite(fn) {
    var pending = writes.then(fn);
    writes = pending.catch(function () {});
    return pending;
  }

  function resetSummary(message) {
    summaryRevision++;
    setNodeText(document.getElementById('summaryText'), message || '加载简报后，可以重新生成摘要。');
  }

  // JSON-backed hosts may reorder object keys. Compare the published fields, in article order.
  function sameItems(left, right) {
    return Array.isArray(left) && left.length === right.length && right.every(function (item, i) {
      return left[i] && Object.keys(item).every(function (key) { return left[i][key] === item[key]; });
    });
  }

  function saveSnapshot() {
    if (!hasPermission('storage:write')) throw new Error('未获授权更新公开简报。');
    var visible = state.display.showSubscriptions;
    var snapshot = { items: visible ? state.items.slice(0, state.settings.maxItems) : [], filter: 'all', totalSources: visible ? state.totalSources : 0, updatedAt: Date.now(), display: { showSubscriptions: visible }, summary: '' };
    publication = snapshot;
    return queueWrite(async function () {
      if (visible && snapshot.items.length) {
        var old;
        try { old = await Tapp.shared.get(CACHE_KEY); } catch (error) {}
        if (old && old.display && old.display.showSubscriptions && old.summaryVersion === 1 && sameItems(old.items, snapshot.items)) {
          snapshot.summary = old.summary;
          snapshot.summaryVersion = 1;
        }
      }
      await Tapp.shared.set(CACHE_KEY, snapshot);
    });
  }

  async function loadPublicSnapshot(revision) {
    var snapshot = await Tapp.shared.get(CACHE_KEY);
    if (revision !== loadRevision) return;
    if (!snapshot || !Array.isArray(snapshot.items)) throw new Error('管理员尚未发布公开简报，请稍后再试。');
    state.display.showSubscriptions = state.display.showSubscriptions && (!snapshot.display || snapshot.display.showSubscriptions !== false);
    state.items = state.display.showSubscriptions ? snapshot.items.map(normalizeItem) : [];
    state.totalSources = state.display.showSubscriptions ? Number(snapshot.totalSources) || 0 : 0;
    state.updatedAt = Number(snapshot.updatedAt) || 0;
  }

  async function loadBrief(propagateError) {
    var revision = ++loadRevision;
    resetSummary();
    state.loading = true;
    state.items = [];
    renderPage();
    renderLoading();
    try {
      var show = await Tapp.settings.get('showSubscriptions');
      if (revision !== loadRevision) return;
      state.display.showSubscriptions = show !== false;
      var input = document.querySelector('[data-content-toggle="showSubscriptions"]');
      if (input) input.checked = state.display.showSubscriptions;
      if (state.role === 'admin') {
        var result = state.display.showSubscriptions ? await Promise.all([fetchItems('all'), fetchSourceCount()]) : [[], 0];
        if (revision !== loadRevision) return;
        state.items = result[0];
        state.totalSources = result[1];
        state.updatedAt = Date.now();
        if (hasPermission('storage:write')) await saveSnapshot();
      } else {
        await loadPublicSnapshot(revision);
      }
      if (revision !== loadRevision) return;
      state.loading = false;
      renderPage();
    } catch (error) {
      if (revision !== loadRevision) return;
      if (propagateError === true) throw error;
      renderError(error && error.message ? error.message : '读取 Phantasi 失败');
    } finally {
      if (revision === loadRevision) state.loading = false;
    }
  }

  function renderLoading() {
    setNodeText(document.getElementById('statusText'), '正在整理…');
    var list = document.getElementById('feedList');
    if (list) list.innerHTML = '<div class="loading-card"><span></span><span></span><span></span></div>';
  }

  function make(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  function renderPage() {
    var items = filteredItems();
    var unread = state.items.filter(function (item) { return item.unread && state.display.showSubscriptions; }).length;
    var sources = {};
    items.forEach(function (item) { sources[item.source] = true; });
    setNodeText(document.getElementById('itemCount'), String(items.length));
    setNodeText(document.getElementById('unreadCount'), String(unread));
    setNodeText(document.getElementById('sourceCount'), String(Object.keys(sources).length));
    setNodeText(document.getElementById('updatedTime'), new Date(state.updatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    setNodeText(document.getElementById('statusText'), items.length ? '已整理 ' + items.length + ' 条' : '当前栏目暂无内容');
    var summaryButton = document.getElementById('summarizeButton');
    if (summaryButton) {
      var canUseAi = hasPermission('ai:generate') && state.role !== 'guest' && Tapp.ai && Tapp.ai.tasks;
      summaryButton.disabled = state.loading || !items.length;
      summaryButton.textContent = state.role === 'guest' ? '登录后生成摘要' : (canUseAi ? '生成摘要' : '生成本地摘要');
      summaryButton.title = state.role === 'guest' ? 'AI 摘要需要登录后使用' : (canUseAi ? '' : '当前使用无需 AI 权限的本地提炼');
    }
    document.querySelectorAll('[data-filter]').forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-filter') === state.filter);
    });

    var list = document.getElementById('feedList');
    if (!list) return;
    list.textContent = '';
    if (!items.length) {
      var empty = make('div', 'empty-state');
      empty.appendChild(make('strong', '', state.filter === 'unread' ? '已经读完了' : '这里暂时是空的'));
      empty.appendChild(make('p', '', !state.display.showSubscriptions ? '管理员已关闭订阅文章展示。' : '去 Phantasi 添加订阅或收藏文章，回来后刷新简报。'));
      list.appendChild(empty);
      return;
    }
    items.forEach(function (item, index) {
      var card = make('article', 'feed-card');
      card.style.setProperty('--delay', Math.min(index, 8) * 35 + 'ms');
      var meta = make('div', 'feed-meta');
      meta.appendChild(make('span', 'source-pill', item.source));
      meta.appendChild(make('time', '', formatDate(item.publishedAt)));
      card.appendChild(meta);
      card.appendChild(make('h3', '', item.title));
      if (item.excerpt) card.appendChild(make('p', '', trimExcerpt(item.excerpt, 180)));
      list.appendChild(card);
    });
  }

  function renderError(message) {
    setNodeText(document.getElementById('statusText'), '加载失败');
    var list = document.getElementById('feedList');
    if (list) {
      list.textContent = '';
      var error = make('div', 'empty-state error-state');
      error.appendChild(make('strong', '', '暂时无法生成简报'));
      error.appendChild(make('p', '', message));
      list.appendChild(error);
    }
  }

  function extractAiText(value) {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object') return '';
    var queue = [value];
    var seen = [];
    while (queue.length) {
      var current = queue.shift();
      if (typeof current === 'string' && current.trim()) return current.trim();
      if (!current || typeof current !== 'object' || seen.indexOf(current) >= 0) continue;
      seen.push(current);
      var keys = ['text', 'output_text', 'content', 'result', 'output', 'data', 'message', 'value'];
      for (var index = 0; index < keys.length; index++) {
        if (current[keys[index]] != null) queue.push(current[keys[index]]);
      }
      if (Array.isArray(current)) current.forEach(function (entry) { queue.push(entry); });
    }
    return '';
  }

  function localSummary(items) {
    var selected = items.slice(0, 3);
    var lines = selected.map(function (item, index) {
      var detail = trimExcerpt(item.excerpt, 54);
      return (index + 1) + '. ' + item.title + (detail ? '：' + detail : '');
    });
    if (selected[0]) lines.push('建议先读：《' + selected[0].title + '》，它位于当前简报首位。');
    return lines.join('\n');
  }

  async function waitForAiTask(initial, revision) {
    var result = initial;
    var taskId = text(initial && (initial.taskId || initial.task_id || initial.id), '');
    if (!taskId && initial && initial.data) taskId = text(initial.data.taskId || initial.data.task_id || initial.data.id, '');
    for (var attempt = 0; attempt < 80 && revision === summaryRevision; attempt++) {
      var candidate = extractAiText(result && (result.result || result.output || result));
      if (candidate) return candidate;
      var status = text(result && result.status, '').toLowerCase();
      if (/^(failed|cancelled|expired)$/.test(status)) throw new Error('AI 摘要任务未完成');
      if (!taskId || !Tapp.ai.tasks.get) break;
      await new Promise(function (resolve) { setTimeout(resolve, 1500); });
      if (revision !== summaryRevision) break;
      result = await Tapp.ai.tasks.get(taskId);
    }
    throw new Error('AI 暂未返回摘要');
  }

  async function summarize() {
    var button = document.getElementById('summarizeButton');
    var output = document.getElementById('summaryText');
    var items = filteredItems();
    if (state.loading || !items.length || !button || !output) return;
    var revision = ++summaryRevision;
    var source = publication;
    if (state.role === 'guest') {
      output.textContent = '请先登录 Myriad，再使用 AI 生成本期摘要。访客可以继续浏览公开简报。';
      button.textContent = '登录后生成摘要';
      return;
    }
    var canUseAi = state.role !== 'guest' && hasPermission('ai:generate') && Tapp.ai && Tapp.ai.tasks && typeof Tapp.ai.tasks.create === 'function';
    if (!canUseAi) {
      output.textContent = localSummary(items);
      return;
    }
    button.disabled = true;
    button.textContent = '正在提炼…';
    output.textContent = 'Myriad AI 正在阅读当前标题与摘要。';
    try {
      var data = items.slice(0, 12).map(function (item, index) {
        return (index + 1) + '. [' + item.source + '] ' + item.title + (item.excerpt ? '\n' + trimExcerpt(item.excerpt, 260) : '');
      }).join('\n\n');
      var task = await Tapp.ai.tasks.create({
        version: 2,
        operation: 'generate',
        input: { prompt: '你是阅读简报编辑。请只根据下面提供的文章标题和摘要，用中文生成三条今日阅读重点，每条不超过45字；最后给出一条建议先读哪篇及原因。不要虚构原文信息。\n\n' + data },
        output: { format: 'text' },
        delivery: 'result',
        idempotencyKey: 'daily-brief-' + new Date().toISOString().slice(0, 10) + '-' + state.filter + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
      });
      var summary = await waitForAiTask(task, revision);
      if (revision !== summaryRevision) return;
      output.textContent = summary;
      try {
        if (state.role === 'admin' && hasPermission('storage:write') && source && items.every(function (item) { return source.items.indexOf(item) >= 0; })) {
          await queueWrite(async function () {
            var current = await Promise.all([Tapp.shared.get(CACHE_KEY), Tapp.settings.get('showSubscriptions')]);
            var snapshot = current[0];
            if (revision !== summaryRevision || source !== publication || current[1] === false || !snapshot || !snapshot.display || !snapshot.display.showSubscriptions || snapshot.updatedAt !== source.updatedAt || !sameItems(snapshot.items, source.items)) return;
            await Tapp.shared.set(CACHE_KEY, Object.assign({}, snapshot, { summary: summary, summaryVersion: 1 }));
          });
        }
      } catch (error) {}
    } catch (error) {
      if (revision === summaryRevision) output.textContent = localSummary(items) + '\n\n（AI 服务暂不可用，已自动使用本地提炼）';
    } finally {
      if (revision === summaryRevision) {
        button.disabled = false;
        button.textContent = '重新生成';
      }
    }
  }

  async function initPage() {
    await loadRole();
    await loadSettings();
    renderAccess();
    var toggles = document.getElementById('contentToggles');
    if (toggles && state.role === 'admin' && hasPermission('storage:write')) {
      toggles.hidden = false;
      toggles.querySelectorAll('[data-content-toggle]').forEach(function (input) {
        var key = input.getAttribute('data-content-toggle');
        input.checked = state.display[key];
        input.addEventListener('change', async function () {
          var previous = state.display[key];
          changingDisplay = true;
          input.disabled = true;
          ++loadRevision;
          resetSummary('展示内容已更新，可以重新生成对应的摘要。');
          state.loading = true;
          state.display[key] = input.checked;
          renderPage();
          try {
            await Tapp.settings.set(key, input.checked);
            if (input.checked) await loadBrief(true);
            else {
              await saveSnapshot();
              state.items = [];
              state.totalSources = 0;
              state.loading = false;
              renderPage();
            }
          } catch (error) {
            state.loading = false;
            state.display[key] = previous;
            input.checked = previous;
            // 尽力回滚已持久化的设置，保持设置与公开快照一致。
            try { await Tapp.settings.set(key, previous); } catch (rollbackError) {}
            renderError('保存展示设置失败，请重试。');
          } finally {
            changingDisplay = false;
            input.disabled = false;
          }
        });
      });
    }
    setNodeText(document.getElementById('todayLabel'), new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }));
    document.querySelectorAll('[data-filter]').forEach(function (button) {
      button.addEventListener('click', function () {
        state.filter = button.getAttribute('data-filter');
        resetSummary('当前栏目已切换，可以重新生成对应的 AI 摘要。');
        renderPage();
      });
    });
    document.getElementById('refreshButton').addEventListener('click', function () { if (!changingDisplay) return loadBrief(); });
    document.getElementById('summarizeButton').addEventListener('click', summarize);
    if (state.role !== 'admin' && Tapp.shared.onChanged) {
      var unsubscribe = Tapp.shared.onChanged(function (event) {
        if (!event || !event.key || event.key === CACHE_KEY) return loadBrief();
      });
      Tapp.lifecycle.onDestroy(unsubscribe);
    }
    if (Tapp.settings.onChanged) {
      var offSettings = Tapp.settings.onChanged(function (event) {
        if (!changingDisplay && (!event || !event.key || event.key === 'showSubscriptions')) return loadBrief();
      });
      Tapp.lifecycle.onDestroy(offSettings);
    }
    Tapp.lifecycle.onDestroy(function () { ++loadRevision; ++summaryRevision; });
    await loadBrief();
  }

  Tapp.lifecycle.onReady(async function () {
    try {
      if (Tapp.ui && Tapp.ui.getTheme) {
        var theme = await Tapp.ui.getTheme();
        document.documentElement.classList.toggle('dark', theme === 'dark' || (theme && theme.mode === 'dark'));
      }
    } catch (error) {}
    await initPage();
  });
})();
