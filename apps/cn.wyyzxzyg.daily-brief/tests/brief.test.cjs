const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const widget = manifest.widgets[0];
const core = require('../' + manifest.core.entry);
const article = { id: 'p1', title: '原文章标题', summary: '原文章细节', source: '原来源', unread: true };

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

class Element {
  children = []; selectors = {}; handlers = {}; attrs = {}; text = ''; style = { setProperty() {} };
  classes = new Set(); classList = {
    contains: name => this.classes.has(name),
    toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name)
  };
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  appendChild(child) { this.children.push(child); }
  getAttribute(name) { return this.attrs[name]; }
  addEventListener(event, fn) { assert.ok(!this.handlers[event], 'one binding per event'); this.handlers[event] = fn; }
  querySelector(selector) { return this.selectors[selector] || null; }
  querySelectorAll(selector) { return this.selectors[selector] || []; }
}

function bus() {
  const handlers = new Set();
  return { on: fn => { handlers.add(fn); return () => handlers.delete(fn); },
    emit: event => Promise.all([...handlers].map(fn => fn(event))) };
}

function runtime(role = 'admin') {
  const shared = bus(), settings = bus(), destroy = bus();
  const h = { show: true, snapshot: null, writes: [], shared, settings, destroy, article };
  h.Tapp = {
    lifecycle: { onReady: fn => { h.ready = fn; }, onDestroy: destroy.on },
    widgets: {}, permissions: ['storage:write', 'ai:generate'],
    user: { getRole: async () => role },
    settings: { getAll: async () => ({ showSubscriptions: h.show }), get: async () => h.show,
      set: async (_, value) => { h.show = value; }, onChanged: settings.on },
    shared: { get: async () => structuredClone(h.snapshot), set: async (_, value) => {
      h.snapshot = structuredClone(value); h.writes.push(h.snapshot);
    }, onChanged: shared.on },
    ai: { tasks: { create: async () => ({ result: '本期 AI 结果' }) } },
    phantasiList: { list: async () => [h.article], sources: async () => ['原来源'] }
  };
  h.run = (file, document) => vm.runInNewContext(read(file), { Tapp: h.Tapp, document,
    require: path => { assert.equal(path, './' + manifest.core.entry); return core; }, setTimeout });
  return h;
}

async function openPage(h) {
  const html = read(manifest.page.template);
  const ids = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, new Element()]));
  const toggle = new Element(); toggle.attrs['data-content-toggle'] = 'showSubscriptions';
  ids.contentToggles.selectors['[data-content-toggle]'] = [toggle];
  const filters = [...html.matchAll(/data-filter="([^"]+)"/g)].map(([, value]) => {
    const el = new Element(); el.attrs['data-filter'] = value; return el;
  });
  h.run(manifest.page.entry, { getElementById: id => ids[id], documentElement: new Element(), createElement: () => new Element(),
    querySelectorAll: selector => selector === '[data-filter]' ? filters : [], querySelector: () => toggle });
  await h.ready();
  return { ...ids, filters, toggle, show: value => { toggle.checked = value; return toggle.handlers.change(); } };
}

test('page and widget have separate real entries; core runs with no DOM or SDK', () => {
  assert.equal(new Set([manifest.core.entry, manifest.page.entry, widget.entry]).size, 3);
  vm.runInNewContext(read(manifest.core.entry), { module: { exports: {} } });
});

for (const outcome of ['resolve', 'reject']) {
  test(`关闭展示后，延迟 AI ${outcome} 都不能恢复原摘要、条目或按钮`, async () => {
    const h = runtime(), page = await openPage(h);
    assert.match(page.feedList.textContent, /原文章标题/);
    const pending = deferred(); h.Tapp.ai.tasks.create = () => pending.promise;
    const task = page.summarizeButton.handlers.click();
    await page.show(false);
    pending[outcome](outcome === 'resolve' ? { result: '过期结果' } : new Error('offline'));
    await task;
    assert.equal(page.summarizeButton.disabled, true);
    assert.doesNotMatch(page.feedList.textContent + page.summaryText.textContent, /原文章|过期结果/);
    assert.deepEqual(h.snapshot.items, []);
    assert.equal(h.snapshot.totalSources, 0);
    assert.equal(h.snapshot.summary, '');
    assert.equal(h.snapshot.display.showSubscriptions, false);
    await page.show(true);
    assert.match(page.feedList.textContent, /原文章标题/);
    assert.equal(page.summarizeButton.disabled, false);
  });
}

test('关闭在已派发的 AI 写入之后发布空快照，不受写入的完成顺序影响', async () => {
  const h = runtime(), page = await openPage(h), persist = h.Tapp.shared.set;
  const writing = deferred(), finish = deferred();
  h.Tapp.shared.set = async (key, value) => {
    if (value.summary) { writing.resolve(); await finish.promise; }
    await persist(key, value);
  };
  const task = page.summarizeButton.handlers.click();
  await writing.promise;
  const closing = page.show(false);
  finish.resolve(); await Promise.all([task, closing]);
  assert.equal(h.snapshot.summary, '');
  assert.deepEqual(h.snapshot.items, []);
});

test('切换栏目后旧任务不覆盖新任务；未公开条目的摘要只留在管理员页面', async () => {
  const h = runtime(), pending = deferred();
  h.Tapp.settings.getAll = async () => ({ maxItems: 4 });
  h.Tapp.phantasiList.list = async () => Array.from({ length: 5 }, (_, i) => ({ ...article, id: String(i), starred: i === 4 }));
  const page = await openPage(h);
  h.Tapp.ai.tasks.create = () => pending.promise;
  const first = page.summarizeButton.handlers.click();
  page.filters.find(f => f.attrs['data-filter'] === 'starred').handlers.click();
  h.Tapp.ai.tasks.create = async () => ({ result: '收藏摘要' });
  await page.summarizeButton.handlers.click();
  pending.resolve({ result: '旧未读摘要' }); await first;
  assert.equal(page.summaryText.textContent, '收藏摘要');
  assert.equal(h.snapshot.summary, '');
});

test('访客读取共享简报，但关闭的安装设置优先于旧公开快照', async () => {
  const h = runtime('guest'); h.snapshot = { items: [article], summary: '旧摘要' };
  h.Tapp.phantasiList = null;
  const page = await openPage(h);
  assert.match(page.feedList.textContent, /原文章标题/);
  h.show = false; await h.settings.emit({ key: 'showSubscriptions' });
  assert.doesNotMatch(page.feedList.textContent, /原文章/);
  assert.equal(h.writes.length, 0);
});

test('合法 AI 摘要可发布，相同数据刷新保留，更换条目后清除', async () => {
  const h = runtime(), page = await openPage(h);
  await page.summarizeButton.handlers.click();
  assert.equal(h.snapshot.summary, '本期 AI 结果');
  await page.refreshButton.handlers.click();
  assert.equal(h.snapshot.summary, '本期 AI 结果');
  h.article = { ...article, title: '替换后的新文章' };
  await page.refreshButton.handlers.click();
  assert.match(page.feedList.textContent, /替换后的新文章/);
  assert.equal(h.snapshot.summary, '');
});

test('已关闭的管理员刷新：即使 Phantasi 离线也能清理旧共享数据', async () => {
  const h = runtime(); h.show = false; h.Tapp.phantasiList = null;
  h.snapshot = { items: [article], summary: '旧摘要', totalSources: 22 };
  const page = await openPage(h);
  assert.match(page.feedList.textContent, /已关闭/);
  assert.doesNotMatch(JSON.stringify(h.snapshot), /原文章|原来源|旧摘要/);
  assert.equal(h.snapshot.totalSources, 0);
});

for (const size of widget.sizes) {
  test(`真实 ${size} 模板重复渲染：关闭、旧异步读取和移除均不留残影`, async () => {
    const h = runtime(); const root = new Element(); root.classes.add('size-' + size);
    const html = read(widget.templates[size]);
    for (const [field] of html.matchAll(/data-widget-[a-z]+/g)) root.selectors[`[${field}]`] = new Element();
    const content = () => Object.values(root.selectors).map(el => el.textContent).join('|');
    h.run(widget.entry, { documentElement: new Element(), createElement: () => new Element() });
    const render = async config => h.Tapp.widgets[widget.id].render(root, { config });
    h.snapshot = { items: [article], summary: '原摘要', updatedAt: Date.now() };
    await render({}); assert.match(content(), /原文章标题/);
    const summary = root.querySelector('[data-widget-summary]');
    if (summary) {
      await render({ showSummary: false }); assert.equal(summary.hidden, true); assert.equal(summary.textContent, '');
      await render({ showSummary: true }); assert.equal(summary.hidden, false); assert.equal(summary.textContent, '原摘要');
    }
    const pending = deferred(), initial = h.Tapp.shared.get;
    h.Tapp.shared.get = () => pending.promise;
    const oldRead = render({});
    h.Tapp.shared.get = initial; h.snapshot.display = { showSubscriptions: false };
    await h.shared.emit({ key: core.cacheKey });
    pending.resolve({ items: [article], summary: '旧摘要' }); await oldRead;
    assert.doesNotMatch(content(), /原文章|原摘要|旧摘要|原来源/);
    assert.match(content(), /已关闭/);
    h.snapshot = null; await h.shared.emit({ operation: 'clear' });
    assert.match(content(), /暂无公开简报/);
    if (size === '4x4') assert.match(content(), /尚未同步/);
    await h.destroy.emit();
  });
}
