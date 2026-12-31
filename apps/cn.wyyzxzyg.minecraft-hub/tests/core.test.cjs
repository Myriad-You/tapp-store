const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../core.js'), 'utf8');

function classList() {
  const set = new Set();
  return {
    set,
    toggle(name, value) { if (value === undefined ? !set.has(name) : value) set.add(name); else set.delete(name); },
    remove(...names) { for (const name of names) set.delete(name); },
    contains: name => set.has(name),
  };
}

function load(overrides = {}) {
  const writes = [];
  const stats = {reads: 0};
  const Tapp = {
    shared: {
      get: async () => undefined,
      set: async (key, value) => { writes.push([key, value]); },
    },
    settings: {getAll: async () => ({})},
    user: {getRole: async () => 'admin', isAdmin: async () => true},
    storage: {get: async () => null, set: async () => {}},
    ui: {showNotification: async () => {}},
    api: async () => ({}),
    i18n: {getLocale: () => 'zh-CN', t: key => key},
  };
  Object.assign(Tapp, overrides.Tapp || {});
  if (overrides.sharedGet) {
    Tapp.shared = {...Tapp.shared, get: async () => { stats.reads++; return overrides.sharedGet(); }};
  }
  const body = classList(), html = classList();
  const document = {
    body: {classList: body},
    documentElement: {classList: html},
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({style: {}, appendChild() {}, focus() {}, select() {}, setAttribute() {}, remove() {}}),
    execCommand: () => true,
  };
  const ctx = vm.createContext({Tapp, document, clearInterval: () => {}, setInterval: () => 1});
  vm.runInContext(source, ctx);
  return {hub: ctx.MinecraftHub, writes, stats, body, html};
}

test('validAddress rejects out-of-range ports and malformed domain labels', () => {
  const {hub} = load();
  for (const bad of ['example.com:0', 'example.com:65536', 'example.com:99999', 'example..com', 'a.-b.com', '-a.com', 'a-.com', '']) {
    assert.equal(hub.validAddress(bad), false, bad);
  }
  for (const good of ['example.com', 'play.example.net:25565', 'localhost', 'mc.hypixel.net:25565', '1.2.3.4:19132']) {
    assert.equal(hub.validAddress(good), true, good);
  }
});

test('playerCount normalizes untrusted values to a bounded non-negative integer', () => {
  const {hub} = load();
  assert.equal(hub.playerCount('12'), 12);
  assert.equal(hub.playerCount(-5), 0);
  assert.equal(hub.playerCount('abc'), 0);
  assert.equal(hub.playerCount(3.9), 3);
  assert.equal(hub.playerCount('1e9'), 1000000);
  assert.equal(hub.playerCount(undefined), 0);
});

test('shared read failure propagates and never rewrites migrated legacy settings', async () => {
  const legacy = {homeServers: [{address: 'a.test', edition: 'java'}], homeSwitchSeconds: 9};
  const {hub, writes} = load({
    sharedGet: () => { throw Error('storage denied'); },
    Tapp: {settings: {getAll: async () => legacy}},
  });
  await assert.rejects(() => hub.loadSharedHome(), /storage denied/);
  assert.equal(writes.length, 0, 'a failed read must not trigger a migration write');
});

test('a genuinely missing shared value migrates legacy settings once', async () => {
  const legacy = {homeServers: [{address: 'a.test', edition: 'java'}], homeSwitchSeconds: 9, homeRefreshSeconds: 45};
  const {hub, writes} = load({Tapp: {settings: {getAll: async () => legacy}}});
  const home = await hub.loadSharedHome();
  assert.equal(home.servers.length, 1);
  assert.equal(home.switchSeconds, 9);
  assert.equal(home.refreshSeconds, 45);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'minecraft-hub.home-servers.v1');
  assert.equal(writes[0][1].servers[0].address, 'a.test');
});

test('applyTheme keeps a single theme source on the document body', () => {
  const {hub, body, html} = load();
  html.toggle('dark', true);
  hub.applyTheme('dark');
  assert.equal(body.contains('dark'), true);
  assert.equal(body.contains('light'), false);
  assert.equal(html.contains('dark'), false, 'stale html.dark must be cleared');
  hub.applyTheme('light');
  assert.equal(body.contains('light'), true);
  assert.equal(body.contains('dark'), false);
  hub.applyTheme(true);
  assert.equal(body.contains('dark'), true);
});

test('destroy is idempotent and safe before init', () => {
  const {hub} = load();
  assert.doesNotThrow(() => hub.destroy());
  assert.doesNotThrow(() => hub.destroy());
});

test('applyI18n translates marked text and attributes, falling back to existing text', () => {
  const table = {'server.online': 'Online', 'server.addressPlaceholder': 'Address', 'versions.switching': 'Switching edition…'};
  const {hub} = load({Tapp: {i18n: {getLocale: () => 'en-US', t: key => table[key] || key}}});
  const make = attrs => ({
    attrs: {...attrs},
    textContent: attrs.__text,
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; },
  });
  const online = make({__text: '在线', 'data-i18n': 'server.online'});
  const placeholder = make({placeholder: 'x', 'data-i18n-placeholder': 'server.addressPlaceholder'});
  const aria = make({'aria-label': 'y', 'data-i18n-aria': 'versions.switching'});
  const unknown = make({__text: '原始文案', 'data-i18n': 'missing.key'});
  const scope = {
    querySelectorAll(selector) {
      return {'[data-i18n]': [online, unknown], '[data-i18n-placeholder]': [placeholder], '[data-i18n-aria]': [aria]}[selector] || [];
    },
  };
  hub.applyI18n(scope);
  assert.equal(online.textContent, 'Online');
  assert.equal(unknown.textContent, '原始文案');
  assert.equal(placeholder.attrs.placeholder, 'Address');
  assert.equal(aria.attrs['aria-label'], 'Switching edition…');
});
