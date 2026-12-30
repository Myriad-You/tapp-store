(function () {
  'use strict';
  var core = require('./main.js');
  var current = null;
  var revision = 0;

  async function refresh() {
    if (!current) return;
    var generation = ++revision;
    var root = current.container.querySelector('[data-brief-widget]') || current.container;
    var config = current.config;
    var snapshot;
    var showSubscriptions;
    try {
      var result = await Promise.all([Tapp.shared.get(core.cacheKey), Tapp.settings.get('showSubscriptions')]);
      snapshot = result[0];
      showSubscriptions = result[1];
    } catch (error) {}
    if (generation !== revision) return;
    var hidden = showSubscriptions === false || (snapshot && snapshot.display && snapshot.display.showSubscriptions === false);
    var items = !hidden && snapshot && Array.isArray(snapshot.items) ? snapshot.items : [];
    var empty = hidden ? '管理员已关闭订阅文章展示' : '暂无公开简报';
    function set(field, value) { core.setNodeText(root.querySelector('[data-widget-' + field + ']'), value); }
    root.classList.toggle('is-compact', config.density === 'compact');
    set('date', new Date().toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }));
    set('count', root.classList.contains('size-2x2') ? String(items.length) : items.length + ' 条');
    set('headline', items.length ? items[0].title : empty);
    set('updated', snapshot && snapshot.updatedAt ? core.formatDate(snapshot.updatedAt) + '更新' : '尚未同步');
    var summary = root.querySelector('[data-widget-summary]');
    if (summary) {
      summary.textContent = config.showSummary !== false && items.length ? core.trimExcerpt(snapshot.summary, 120) : '';
      summary.hidden = !summary.textContent;
    }
    var list = root.querySelector('[data-widget-list]');
    if (list) {
      list.textContent = items.length ? '' : empty;
      var limit = Math.min(root.classList.contains('size-4x4') ? 6 : 3, Math.max(1, Number(config.maxLines) || 3));
      items.slice(0, limit).forEach(function (item) {
        var row = document.createElement('p');
        row.className = 'widget-line';
        var source = document.createElement('span');
        source.textContent = item.source;
        var title = document.createElement('b');
        title.textContent = item.title;
        row.appendChild(source);
        row.appendChild(title);
        list.appendChild(row);
      });
    }
  }

  Tapp.widgets['daily-brief'] = { render: function (container, props) {
    current = { container: container, config: props && props.config || {} };
    if (props && props.theme) document.documentElement.classList.toggle('dark', props.theme === 'dark' || props.theme.mode === 'dark');
    return refresh();
  } };
  var cleanups = [];
  if (Tapp.shared.onChanged) {
    cleanups.push(Tapp.shared.onChanged(function (event) {
      if (!event || !event.key || event.key === core.cacheKey) return refresh();
    }));
  }
  if (Tapp.settings.onChanged) {
    cleanups.push(Tapp.settings.onChanged(function (event) {
      if (!event || !event.key || event.key === 'showSubscriptions') return refresh();
    }));
  }
  Tapp.lifecycle.onDestroy(function () {
    current = null;
    ++revision;
    cleanups.forEach(function (off) { if (typeof off === 'function') off(); });
  });
})();
