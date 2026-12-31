const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const template = read('widget-4x2.html');
const settle = () => new Promise(resolve => setImmediate(resolve));
const home = {servers: [{address: 'a.test', edition: 'java'}, {address: 'b.test', edition: 'bedrock'}]};

function card() {
  const nodes = Object.fromEntries(Array.from(template.matchAll(/id="([^"]+)"/g), ([, id]) =>
    [id, {style: {}, setAttribute() {}, removeAttribute() {}}]));
  const container = {querySelector: id => nodes[id.slice(1)]};
  nodes['mc-widget'].querySelector = container.querySelector;
  return {nodes, container};
}

function host({legacy, hidden, get = async () => home, api = async () => ({online: true})} = {}) {
  const life = {}, events = {}, timers = new Map(), changes = new Set(), ui = card();
  const stats = {reads: 0, calls: [], subscriptions: 0};
  const document = {hidden, readyState: 'loading',
    documentElement: {classList: {toggle(name, value) { stats.theme = value; }, remove() {}}},
    querySelector: legacy ? ui.container.querySelector : () => { throw Error('Use render container'); },
    addEventListener(id, fn) { assert.ok(!events[id]); events[id] = fn; },
    removeEventListener(id, fn) { if (events[id] === fn) delete events[id]; }};
  const Tapp = {shared: {
    get() { stats.reads++; return get(); },
    onChanged(fn) { stats.subscriptions++; changes.add(fn); return () => changes.delete(fn); }
  }, api(name, params) { stats.calls.push([name, params.address]); return api(); }};
  if (!legacy) {
    Tapp.widgets = {};
    Tapp.lifecycle = Object.fromEntries(['onPause', 'onResume', 'onDestroy'].map(name =>
      [name, fn => { assert.ok(!life[name]); life[name] = fn; }]));
  }
  let seq = 0;
  const ctx = vm.createContext({document, Tapp, clearInterval: id => timers.delete(id),
    setInterval(fn, ms) { timers.set(++seq, {fn, ms}); return seq; }});
  vm.runInContext(read('core.js'), ctx);
  vm.runInContext(read('widget/index.js'), ctx);
  return {...ui, render: Tapp.widgets?.['server-status'].render, life, stats, changes, events,
    hide(value) { document.hidden = value; events.visibilitychange?.(); },
    delays: () => Array.from(timers.values(), t => t.ms).sort((a, b) => a - b),
    tick(ms) { for (const t of [...timers.values()]) if (t.ms === ms) t.fn(); }};
}

test('public render uses its container and props; repeated renders and visibility transitions are idempotent', async () => {
  const w = host();
  assert.equal(w.stats.reads, 0);
  await w.render(w.container, {theme: 'dark'});
  // The host owns body.light/body.dark; the widget must not fork a second theme source.
  assert.equal(w.stats.theme, undefined);
  assert.equal(w.nodes['widget-address'].textContent, 'a.test');
  const next = card();
  await w.render(next.container, {theme: 'light'});
  assert.equal(w.stats.theme, undefined);
  w.tick(8000);
  await settle();
  assert.equal(next.nodes['widget-address'].textContent, 'b.test');
  assert.equal(w.nodes['widget-address'].textContent, 'a.test');
  assert.deepEqual(w.stats.calls, [['javaStatus', 'a.test'], ['bedrockStatus', 'b.test']]);
  assert.deepEqual(w.delays(), [8000, 15000]);
  w.life.onPause(); w.hide(false);
  w.changes.forEach(fn => fn({operation: 'clear'}));
  assert.deepEqual(w.delays(), []);
  assert.equal(w.stats.reads, 1);
  w.hide(true); w.life.onResume();
  assert.deepEqual(w.delays(), []);
  w.hide(false); w.life.onResume(); await settle();
  assert.deepEqual(w.delays(), [8000, 15000]);
  assert.equal(w.stats.reads, 2);
  assert.equal(w.stats.subscriptions, 1);
  next.nodes['widget-pause'].onclick();
  w.life.onPause(); w.life.onResume(); await settle();
  assert.deepEqual(w.delays(), [15000]); // User-paused carousel stays paused.
  w.life.onDestroy(); w.life.onResume(); await w.render(next.container, {});
  assert.deepEqual(w.delays(), []);
  assert.equal(w.changes.size, 0);
  assert.equal(w.events.visibilitychange, undefined);
});

test('pending configuration cannot start work after pause or destroy, or overwrite newer settings', async () => {
  const pending = [];
  const w = host({get: () => new Promise(resolve => pending.push(resolve))});
  const initial = w.render(w.container, {});
  w.life.onPause(); pending.shift()(home); await initial;
  assert.deepEqual(w.delays(), []);
  assert.deepEqual(w.stats.calls, []);
  w.life.onResume(); w.changes.forEach(fn => fn({operation: 'clear'}));
  pending.pop()(home); await settle();
  pending.pop()({servers: []}); await settle();
  assert.equal(w.nodes['widget-address'].textContent, 'a.test');
  assert.deepEqual(w.delays(), [8000, 15000]);
  w.tick(15000); w.life.onDestroy(); pending.pop()(home); await settle();
  assert.deepEqual(w.delays(), []);
  assert.equal(w.stats.calls.length, 1);
});

test('older template-only host uses DOM readiness and document visibility without lifecycle hooks', async () => {
  let finish;
  const w = host({legacy: true, hidden: true, api: () => new Promise(resolve => { finish = resolve; })});
  w.events.DOMContentLoaded(); await settle();
  assert.equal(w.stats.reads, 0);
  w.hide(false); await settle();
  assert.deepEqual(w.delays(), [8000, 15000]);
  w.hide(true); finish({online: true}); await settle();
  assert.equal(w.nodes['widget-status'].textContent, '离线'); // Late response does not paint while hidden.
  assert.deepEqual(w.delays(), []);
  w.hide(false); w.hide(false); await settle();
  assert.equal(w.nodes['widget-status'].textContent, '在线');
  assert.deepEqual(w.delays(), [8000, 15000]);
  assert.equal(w.stats.calls.length, 1); // Retains fresh server cache across pauses.
});
