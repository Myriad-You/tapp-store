const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const i18nDir = path.join(root, 'i18n');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const locales = fs.readdirSync(i18nDir).filter(n => n.endsWith('.json'));
const tables = Object.fromEntries(locales.map(n => [n.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(i18nDir, n), 'utf8'))]));
const base = tables['en-US'];

test('every supported locale ships the same key set with no empty values', () => {
  assert.deepEqual(locales.map(n => n.replace(/\.json$/, '')).sort(), ['de-DE', 'en-US', 'fr-FR', 'ja-JP', 'ko-KR', 'zh-CN', 'zh-TW']);
  const baseKeys = Object.keys(base).sort();
  for (const [lang, table] of Object.entries(tables)) {
    assert.deepEqual(Object.keys(table).sort(), baseKeys, `${lang} key set differs`);
    for (const [key, value] of Object.entries(table)) {
      assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
    }
  }
});

test('placeholders stay consistent with the English source', () => {
  const placeholder = value => (value.match(/\{[a-zA-Z]+\}/g) || []).sort().join(',');
  for (const [lang, table] of Object.entries(tables)) {
    for (const [key, value] of Object.entries(base)) {
      assert.equal(placeholder(table[key]), placeholder(value), `${lang}.${key} placeholder mismatch`);
    }
  }
});

test('every template i18n key exists in the shipped tables', () => {
  const check = file => {
    const html = read(file);
    const keys = [...html.matchAll(/data-i18n(?:-placeholder|-aria)?="([^"]+)"/g)].map(m => m[1]);
    assert.ok(keys.length > 0, `${file} has no i18n markers`);
    for (const key of keys) {
      assert.ok(Object.prototype.hasOwnProperty.call(tables['zh-CN'], key), `${file} key ${key} missing from zh-CN`);
      assert.ok(Object.prototype.hasOwnProperty.call(base, key), `${file} key ${key} missing from en-US`);
    }
  };
  check('page.html');
  check('widget-4x2.html');
});

function loadCore(locale) {
  const document = {
    body: {classList: {toggle() {}, remove() {}}},
    documentElement: {classList: {toggle() {}, remove() {}}, lang: ''},
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({style: {}, appendChild() {}, focus() {}, select() {}, setAttribute() {}, remove() {}}),
    execCommand: () => true,
  };
  const Tapp = {
    i18n: {
      getLocale: () => locale,
      t: (key, params) => (tables[locale] && tables[locale][key]) || (tables['en-US'][key]) || key,
    },
    shared: {get: async () => undefined, set: async () => {}},
    settings: {getAll: async () => ({})},
    user: {getRole: async () => 'user', isAdmin: async () => false},
    storage: {get: async () => null, set: async () => {}},
    ui: {showNotification: async () => {}},
    api: async () => ({}),
  };
  const ctx = vm.createContext({Tapp, document, clearInterval: () => {}, setInterval: () => 1});
  vm.runInContext(fs.readFileSync(path.join(root, 'core.js'), 'utf8'), ctx);
  return ctx.MinecraftHub;
}

test('wiki lookups follow the interface language', () => {
  assert.equal(loadCore('zh-CN').wikiTarget().host, 'https://zh.minecraft.wiki');
  assert.equal(loadCore('zh-TW').wikiTarget().host, 'https://zh.minecraft.wiki');
  assert.equal(loadCore('ja-JP').wikiTarget().host, 'https://ja.minecraft.wiki');
  assert.equal(loadCore('ko-KR').wikiTarget().host, 'https://ko.minecraft.wiki');
  assert.equal(loadCore('de-DE').wikiTarget().host, 'https://de.minecraft.wiki');
  assert.equal(loadCore('fr-FR').wikiTarget().host, 'https://fr.minecraft.wiki');
  assert.equal(loadCore('en-US').wikiTarget().host, 'https://minecraft.wiki');
  // Unsupported UI locales fall back to the English wiki.
  assert.equal(loadCore('es-ES').wikiTarget().host, 'https://minecraft.wiki');
  assert.equal(loadCore('ja-JP').wikiTarget().api, 'wikiSearchJa');
});

test('i18nT keeps the Chinese fallback when a translation is missing', () => {
  const hub = loadCore('en-US');
  assert.equal(hub.i18nT('app.name'), 'Minecraft Toolbox');
  assert.equal(hub.i18nT('missing.key', null, '兜底'), '兜底');
});
