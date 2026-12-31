const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../core.js'), 'utf8');
const STORE = 'minecraft-hub.servers.v1';

function baseDocument(overrides = {}) {
  return {
    body: { classList: { toggle() {}, remove() {} } },
    documentElement: { classList: { toggle() {}, remove() {} }, lang: '' },
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, appendChild() {}, focus() {}, select() {}, setAttribute() {}, remove() {} }),
    execCommand: () => true,
    ...overrides,
  };
}

function makeTapp(overrides = {}) {
  const Tapp = {
    shared: { get: async () => undefined, set: async () => {} },
    settings: { getAll: async () => ({}) },
    user: { getRole: async () => 'admin', isAdmin: async () => true },
    storage: { get: async () => null, set: async () => {} },
    ui: { showNotification: async () => {}, getTheme: () => 'light', onThemeChange: () => () => {}, openUrl: async () => {} },
    api: async () => ({}),
    i18n: { getLocale: () => 'zh-CN', t: (key) => key },
  };
  Object.assign(Tapp, overrides);
  return Tapp;
}

function loadCore({ Tapp, document }) {
  const ctx = vm.createContext({ Tapp, document, clearInterval: () => {}, setInterval: () => 1 });
  vm.runInContext(source, ctx);
  return ctx;
}

test('a later save re-reads and merges history after the initial read failed', async () => {
  const existing = [{ address: 'old.test', edition: 'java', online: true, players: 2, checked: new Date().toISOString() }];
  let reads = 0;
  const writes = [];
  const Tapp = makeTapp({
    storage: {
      get: async (key) => {
        if (key === STORE) {
          reads += 1;
          if (reads === 1) throw new Error('storage denied');
          return existing;
        }
        return null;
      },
      set: async (key, value) => { writes.push([key, value]); },
    },
  });
  const ctx = loadCore({ Tapp, document: baseDocument() });

  await ctx.load();
  assert.equal(ctx.state.storageFailed, true);
  assert.equal(ctx.state.items.length, 0);

  await ctx.remember('new.test', 'java', { online: true, players: { online: 5 } });

  const storeWrites = writes.filter(([key]) => key === STORE);
  assert.equal(storeWrites.length, 1, 'a single merged write');
  assert.deepEqual(
    [...storeWrites[0][1]].map((entry) => entry.address).sort(),
    ['new.test', 'old.test'],
    'unread history must survive the save',
  );
  assert.equal(ctx.state.storageFailed, false);
});

test('a still-failing re-read skips persistence instead of overwriting unread history', async () => {
  const writes = [];
  const Tapp = makeTapp({
    storage: {
      get: async (key) => {
        if (key === STORE) throw new Error('storage denied');
        return null;
      },
      set: async (key, value) => { writes.push([key, value]); },
    },
  });
  const ctx = loadCore({ Tapp, document: baseDocument() });

  await ctx.load();
  assert.equal(ctx.state.storageFailed, true);
  ctx.state.items = [{ address: 'new.test', edition: 'java', online: true, players: 1, checked: new Date().toISOString() }];

  await ctx.persist();

  assert.equal(writes.filter(([key]) => key === STORE).length, 0, 'must not clobber stored history');
  assert.equal(ctx.state.storageFailed, true);
  assert.equal(ctx.state.items.length, 1);
});

test('an explicit clear still writes even after a failed read', async () => {
  const writes = [];
  const Tapp = makeTapp({
    storage: {
      get: async (key) => {
        if (key === STORE) throw new Error('storage denied');
        return null;
      },
      set: async (key, value) => { writes.push([key, value]); },
    },
  });
  const ctx = loadCore({ Tapp, document: baseDocument() });

  await ctx.load();
  assert.equal(ctx.state.storageFailed, true);
  ctx.state.items = [];

  await ctx.persist(true);

  const storeWrites = writes.filter(([key]) => key === STORE);
  assert.equal(storeWrites.length, 1);
  assert.deepEqual(storeWrites[0][1], []);
  assert.equal(ctx.state.storageFailed, false);
});

test('a wiki result keeps the locale target captured at search time', async () => {
  let locale = 'ja-JP';
  const apiCalls = [];
  const opened = [];
  const cards = [];
  const container = {
    _html: '',
    set innerHTML(value) { this._html = value; },
    get innerHTML() { return this._html; },
    querySelectorAll(selector) { return selector === '.wiki-card' ? cards : []; },
  };
  const document = baseDocument({
    getElementById: (id) => (id === 'wiki-query' ? { value: 'Redstone' } : id === 'wiki-results' ? container : null),
  });
  const Tapp = makeTapp({
    i18n: { getLocale: () => locale, t: (key) => key },
    api: async (name, params) => {
      apiCalls.push([name, params]);
      return { query: { pages: [{ title: 'Redstone', index: 1, extract: 'Redstone dust' }] } };
    },
    ui: { showNotification: async () => {}, getTheme: () => 'light', onThemeChange: () => () => {}, openUrl: async (arg) => { opened.push(arg); } },
  });
  const card = {
    dataset: { url: 'https://ja.minecraft.wiki/w/Redstone' },
    _title: { textContent: 'Redstone' },
    querySelector(selector) { return selector === 'h3' ? this._title : null; },
  };
  cards.push(card);

  const ctx = loadCore({ Tapp, document });
  await ctx.searchWiki();
  assert.equal(apiCalls[0][0], 'wikiSearchJa');
  assert.match(container.innerHTML, /https:\/\/ja\.minecraft\.wiki\/w\/Redstone/);

  // The user switches the interface language before opening the stored result.
  locale = 'en-US';
  card.onclick();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(opened.length, 1);
  assert.equal(opened[0].id, 'minecraft-wiki-ja', 'must open the wiki that produced the result');
});
