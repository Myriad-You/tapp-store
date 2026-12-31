(function () {
  const hub = globalThis.MinecraftHub;
  let root, config, signature, index = 0, paused = false;
  let hostPaused = false, running = false, destroyed = false, revision = 0, needsRefresh = true;
  let cycleTimer, settingsTimer, sharedOff, localeOff;
  const el = id => root.querySelector('#widget-' + id);

  function paint(server, error) {
    el('empty').hidden = !!server;
    el('content').hidden = !server;
    if (!server) return;
    const data = server.data, online = !!(data && data.online), count = config.servers.length;
    el('address').textContent = server.address;
    el('edition').textContent = server.edition === 'java' ? 'JAVA' : 'BEDROCK';
    const icon = el('icon'), src = hub.safeIcon(data && data.icon);
    if (src) icon.src = src; else icon.removeAttribute('src');
    icon.style.display = src ? '' : 'none';
    el('position').textContent = count > 1 ? (index + 1) + ' / ' + count : '';
    el('controls').hidden = count < 2;
    el('pause').textContent = hub.i18nT(paused ? 'widget.resume' : 'widget.pause', null, paused ? '继续' : '暂停');
    el('pause').setAttribute('aria-label', hub.i18nT(paused ? 'widget.resumeLabel' : 'widget.pauseLabel', null, paused ? '继续轮播' : '暂停轮播'));
    const message = error && hub.queryError(error);
    const permission = message === hub.i18nT('notes.networkPermission', null, '网络请求错误，请管理员检查是否授予该权限');
    el('status').textContent = permission
      ? hub.i18nT('widget.permission', null, '权限不足')
      : error
        ? hub.i18nT('widget.error', null, '查询失败')
        : online
          ? hub.i18nT('widget.online', null, '在线')
          : hub.i18nT('widget.offline', null, '离线');
    el('status').className = 'widget-status ' + (permission ? 'permission' : error ? 'error' : online ? 'online' : 'offline');
    el('players').textContent = online ? (data.players && data.players.online || 0) + ' / ' + (data.players && data.players.max || '?') : '—';
    el('version').textContent = online ? String(data.version || data.protocol && data.protocol.name || hub.i18nT('common.unknown', null, '未知')) : '—';
    el('motd').textContent = online
      ? hub.motd(data.motd) || hub.i18nT('widget.noMotd', null, '暂无服务器介绍')
      : message || hub.i18nT('widget.offlineHint', null, '服务器当前离线');
    el('updated').textContent = server.checkedAt
      ? hub.i18nT('widget.updatedAt', {time: hub.relativeTime(server.checkedAt)}, '更新于 ' + hub.relativeTime(server.checkedAt))
      : error
        ? hub.i18nT('widget.updateFailed', null, '更新失败')
        : hub.i18nT('widget.updating', null, '正在更新…');
  }

  async function show(delta = 0) {
    if (!running || !config) return;
    const count = config.servers.length;
    if (!count) return paint(null);
    index = (index + delta + count) % count;
    const server = config.servers[index];
    paint(server);
    if (server.busy || (server.data && Date.now() - Date.parse(server.checkedAt) < config.refreshSeconds * 1000)) return;
    server.busy = true;
    try {
      server.data = (await hub.fetchStatus(server.address, server.edition)).data;
      server.checkedAt = new Date().toISOString();
      if (running && config.servers[index] === server) paint(server);
    } catch (error) {
      if (running && config.servers[index] === server) paint(server, error);
    } finally { server.busy = false; }
  }

  function resetCycle() {
    clearInterval(cycleTimer);
    if (!running || !config || !config.servers.length) return;
    const rotate = config.servers.length > 1;
    if (rotate && paused) return;
    cycleTimer = setInterval(() => show(rotate ? 1 : 0), 1000 * (rotate ? config.switchSeconds : config.refreshSeconds));
  }

  async function reload() {
    if (!running) return;
    const request = ++revision;
    let next;
    try {
      next = await hub.loadSharedHome();
    } catch (error) {
      // Keep the last known configuration when shared storage is temporarily unreadable.
      return;
    }
    // A newer read, pause or destroy can win while storage is pending.
    if (!running || request !== revision) return;
    const key = JSON.stringify(hub.sharedHomeValue(next));
    if (key !== signature) {
      signature = key;
      config = next;
      index = 0;
    } else if (!needsRefresh) return;
    needsRefresh = false;
    show();
    resetCycle();
  }

  function sync() {
    const active = !!root && !hostPaused && !document.hidden && !destroyed;
    if (running === active) return;
    running = active;
    if (!active) {
      ++revision;
      clearInterval(cycleTimer);
      clearInterval(settingsTimer);
      return;
    }
    needsRefresh = true;
    settingsTimer = setInterval(reload, 15000);
    return reload();
  }

  function render(container, props) {
    if (destroyed) return;
    // The host injects the declared 4x2 template first; the theme class lives on the host document body.
    root = container.querySelector('#mc-widget');
    if (!root) return;
    hub.applyI18n(root);
    for (const [id, delta] of [['prev', -1], ['next', 1]]) {
      el(id).onclick = () => { if (running) { show(delta); resetCycle(); } };
    }
    el('pause').onclick = () => {
      if (!running || !config || !config.servers.length) return;
      paused = !paused; paint(config.servers[index]); resetCycle();
    };
    if (running && config) show();
    return sync();
  }

  if (Tapp.shared && typeof Tapp.shared.onChanged === 'function') {
    sharedOff = Tapp.shared.onChanged(event => {
      if (!event || event.key === hub.homeKey || event.operation === 'clear') reload();
    });
  }
  if (Tapp.ui && typeof Tapp.ui.onLocaleChange === 'function') {
    localeOff = Tapp.ui.onLocaleChange(() => {
      if (!running || !root) return;
      hub.applyI18n(root);
      if (config && config.servers.length) paint(config.servers[index]);
    });
  }
  // Dashboard visibility and document visibility can change independently.
  const life = Tapp.lifecycle || {};
  document.addEventListener('visibilitychange', sync);
  if (life.onPause) life.onPause(() => { hostPaused = true; sync(); });
  if (life.onResume) life.onResume(() => { hostPaused = false; sync(); });
  if (life.onDestroy) life.onDestroy(() => {
    if (destroyed) return;
    destroyed = true; sync(); root = null;
    document.removeEventListener('visibilitychange', sync);
    if (typeof sharedOff === 'function') sharedOff();
    if (typeof localeOff === 'function') localeOff();
  });

  if (Tapp.widgets) {
    Tapp.widgets['server-status'] = {render};
  } else {
    const start = () => render(document);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
    else start();
  }
})();
