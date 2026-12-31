/**
 * Page 层界面冒烟测试：在 jsdom 里用真的 page.html 挂载界面，
 * 覆盖管理员 / 非管理员、自动提交，以及真实七语字典下的挂载和语言切换。
 *
 * 需要外部 jsdom：见 README「本地校验」。
 * 运行：JSDOM_MODULE_PATH=<dir with node_modules/jsdom> node --test <本文件>
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const jsdomPath = process.env.JSDOM_MODULE_PATH
if (!jsdomPath) {
  throw new Error('请设置 JSDOM_MODULE_PATH 指向含 node_modules/jsdom 的目录')
}
const { JSDOM } = require(jsdomPath + '/node_modules/jsdom')

const APP = new URL('..', import.meta.url)
const CORE_SOURCE = await readFile(new URL('core.js', APP), 'utf8')
const UI_SOURCE = await readFile(new URL('page/ui.js', APP), 'utf8')
const PAGE_HTML = await readFile(new URL('page.html', APP), 'utf8')
const LOCALES = ['zh-CN', 'zh-TW', 'en-US', 'ja-JP', 'ko-KR', 'fr-FR', 'de-DE']
const DICTIONARIES = Object.fromEntries(await Promise.all(LOCALES.map(async (locale) => [
  locale, JSON.parse(await readFile(new URL(`i18n/${locale}.json`, APP), 'utf8'))
])))

async function boot({ role = 'admin', i18n = null, locale = null } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><div id="tapp-content">${PAGE_HTML}</div></body></html>`, {
    url: 'https://myriad.example/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  })
  const { window } = dom
  const storage = new Map()
  const apiCalls = []
  const registered = new Map()
  const notifications = []
  const confirms = []
  const notes = []
  let currentLocale = locale || 'zh-CN'
  const localeListeners = []
  const themeListeners = []

  const Tapp = {
    storage: {
      async get(key) {
        return storage.has(key) ? JSON.parse(JSON.stringify(storage.get(key))) : null
      },
      async set(key, value) {
        storage.set(key, JSON.parse(JSON.stringify(value)))
        return true
      }
    },
    user: {
      async getRole() {
        return role
      },
      async isAdmin() {
        return role === 'admin'
      }
    },
    ui: {
      getTheme() {
        return 'dark'
      },
      onThemeChange(listener) { themeListeners.push(listener) },
      onLocaleChange(listener) { localeListeners.push(listener) },
      async showNotification(options) {
        notifications.push(options)
      },
      async confirm(message) {
        confirms.push(message)
        return true
      }
    },
    api: async (name, params) => {
      apiCalls.push({ name, params })
      return { success: true }
    },
    phantasiList: {
      async list() {
        return { items: notes }
      },
      async sources() {
        return []
      }
    },
    scheduler: {
      async register(task) {
        registered.set(task.taskId, task)
        return { success: true }
      },
      async unregister(taskId) {
        registered.delete(taskId)
        return true
      },
      async get(taskId) {
        return registered.get(taskId) || null
      },
      onTask() {
        return () => {}
      }
    },
    lifecycle: { onReady() {} }
  }
  if (i18n || locale) {
    Tapp.i18n = {
      getLocale() { return currentLocale },
      t(key, params) {
        // Mirror the host's locale -> language -> en-US -> zh-CN lookup.
        const text = i18n ? i18n[key] : [currentLocale, currentLocale.split('-')[0], 'en-US', 'zh-CN']
          .map((name) => DICTIONARIES[name]?.[key]).find((value) => value != null)
        if (text == null) return key;
        return String(text).replace(/\{(\w+)\}/g, (m, k) => (params && params[k] != null ? String(params[k]) : m))
      }
    }
  }

  window.Tapp = Tapp
  window.eval(CORE_SOURCE)
  assert.ok(window.CdnCacheCore, 'core.js 应当注册 window.CdnCacheCore')
  const core = window.CdnCacheCore
  window.eval(`${UI_SOURCE}\n;window.__ui = createUi(window.CdnCacheCore)`)
  await window.__ui.mount()

  function switchLocale(nextLocale, dictionary) {
    currentLocale = nextLocale
    if (dictionary !== undefined) i18n = dictionary
    localeListeners.forEach((listener) => listener(nextLocale))
  }
  function switchTheme(theme) { themeListeners.forEach((listener) => listener(theme)) }
  return { dom, window, core, storage, apiCalls, registered, notifications, confirms, notes, switchLocale, switchTheme }
}

function click(window, id) {
  const node = window.document.getElementById(id)
  assert.ok(node, `缺少 #${id}`)
  node.dispatchEvent(new window.Event('click', { bubbles: true }))
}

/** 等待挂起的 promise 链跑完（界面处理器是 async 的）。 */
async function settle(times = 12) {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setImmediate(resolve))
}

test('非管理员只看到只读页，不读取配置', async () => {
  const { window, storage } = await boot({ role: 'user' })
  assert.equal(window.document.getElementById('admin-ui').hidden, true)
  assert.equal(window.document.getElementById('public-ui').hidden, false)
  assert.equal(storage.size, 0, '非管理员不应写入任何存储')
})

test('管理员界面挂载后显示控制台与自动化面板', async () => {
  const { window } = await boot()
  assert.equal(window.document.getElementById('admin-ui').hidden, false)
  assert.equal(window.document.getElementById('public-ui').hidden, true)
  assert.equal(window.document.getElementById('auto-state').textContent, '已关闭')
  assert.equal(window.document.getElementById('auto-capability').textContent, 'Phantasi 阅读订阅与订阅源接口可用')
  assert.equal(window.document.getElementById('auto-plan').textContent, '未注册任何定时任务')
})

test('保存配置校验站点地址', async () => {
  const { window, notifications, storage } = await boot()
  window.document.getElementById('site-url').value = 'http://not-https.example'
  click(window, 'save-btn')
  await settle()
  assert.ok(notifications.some((item) => /HTTPS/.test(item.message)), '应提示站点地址必须是 HTTPS')
  assert.equal(storage.has('cdn-cache.config.v1'), false)
})

test('保存自动提交设置会落盘配置并注册定时任务', async () => {
  const { window, storage, registered } = await boot()
  window.document.getElementById('provider').value = 'cloudflare'
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  window.document.getElementById('auto-interval').value = '11'
  window.document.getElementById('periodic-enabled').checked = true
  window.document.getElementById('periodic-interval').value = '45'
  window.document.getElementById('periodic-scope').value = 'list'
  window.document.getElementById('periodic-urls').value = '/\n/index.json'
  click(window, 'auto-save-btn')
  await settle(30)

  const config = storage.get('cdn-cache.config.v1')
  assert.equal(config.siteUrl, 'https://myriad.example')
  assert.equal(config.zoneId, 'zone-1')

  const auto = storage.get('cdn-cache.auto.v1')
  assert.equal(auto.enabled, true)
  assert.equal(auto.intervalMinutes, 11)
  assert.equal(auto.periodicEnabled, true)
  assert.equal(auto.periodicMinutes, 45)
  assert.equal(auto.periodicScope, 'list')
  // 固定 URL 列表原样保存；`/` 开头的路径在执行时才按站点地址展开
  assert.equal(auto.periodicManualUrls, '/\n/index.json')
  // wildcard 是「始终一起刷新」的地址，这里没填
  assert.equal(JSON.stringify(auto.wildcard), '[]')

  assert.equal(registered.size, 2)
  assert.equal(registered.get('cdn-cache-auto-refresh').schedule.interval, 11 * 60000)
  assert.equal(registered.get('cdn-cache-periodic-purge').schedule.interval, 45 * 60000)
})

test('关闭自动提交会注销定时任务', async () => {
  const { window, registered } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  click(window, 'auto-save-btn')
  await settle(30)
  assert.equal(registered.size, 1)

  window.document.getElementById('auto-enabled').checked = false
  click(window, 'auto-save-btn')
  await settle(30)
  assert.equal(registered.size, 0)
})

test('始终一起刷新的地址会展开为绝对 URL 并随变更提交', async () => {
  const { window, storage, notes, apiCalls } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  window.document.getElementById('auto-wildcard').value = '/\n/index.json'
  click(window, 'auto-save-btn')
  await settle(30)

  const auto = storage.get('cdn-cache.auto.v1')
  assert.equal(
    JSON.stringify(auto.wildcard),
    JSON.stringify(['https://myriad.example/', 'https://myriad.example/index.json'])
  )
  const baselineAt = storage.get('cdn-cache.record.v1').acceptedAt
  notes.push({
    id: 'n1',
    link: 'https://myriad.example/notes/n1',
    published_at: new Date(baselineAt + 60000).toISOString()
  })
  click(window, 'auto-check-btn')
  await settle(40)

  const purge = apiCalls.filter((call) => call.name === 'cloudflarePurgeUrls')
  assert.equal(purge.length, 1)
  const files = purge[0].params.files.slice().sort()
  assert.equal(
    JSON.stringify(files),
    JSON.stringify([
      'https://myriad.example/',
      'https://myriad.example/index.json',
      'https://myriad.example/notes/n1'
    ])
  )
})

test('立即核对一次会抽取新增 Phantasi 订阅条目并写入队列', async () => {
  const { window, storage, notes, apiCalls } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  click(window, 'auto-save-btn')
  await settle(30)

  const baselineAt = storage.get('cdn-cache.record.v1').acceptedAt
  notes.push({
    id: 'n1',
    link: 'https://offsite.test/original/n1',
    title: 'hi',
    published_at: new Date(baselineAt + 60000).toISOString()
  })
  click(window, 'auto-check-btn')
  await settle(40)

  const enriched = apiCalls.filter((call) => call.name === 'cloudflarePurgeUrls')
  assert.equal(enriched.length, 1, '应立即核对并提交同源订阅条目 URL 与首页')
  assert.equal(
    JSON.stringify(enriched[0].params.files.slice().sort()),
    JSON.stringify(['https://myriad.example/'])
  )
  assert.match(window.document.getElementById('auto-check-result').textContent, /发现 1 个需刷新路径并已入队/)
  assert.equal(storage.has('cdn-cache.queue.v1'), true)
})

test('新增同源订阅 URL 时默认刷新真实 URL，不拼接博客 slug', async () => {
  const { window, storage, notes, apiCalls } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  click(window, 'auto-save-btn')
  await settle(30)
  const baselineAt = storage.get('cdn-cache.record.v1').acceptedAt
  notes.push({
    id: 'n2',
    link: 'https://myriad.example/reading/n2',
    published_at: new Date(baselineAt + 60000).toISOString()
  })
  click(window, 'auto-check-btn')
  await settle(40)
  const purge = apiCalls.find((call) => call.name === 'cloudflarePurgeUrls')
  assert.deepEqual(purge.params.files.sort(), ['https://myriad.example/', 'https://myriad.example/reading/n2'])
  assert.ok(purge.params.files.every((url) => !url.includes('/blog/posts/')))
})

test('清理全站按钮走二次确认与全站清理接口', async () => {
  const { window, confirms, apiCalls } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('urls').value = 'https://myriad.example/a'
  click(window, 'save-btn')
  await settle()

  click(window, 'auto-all-btn')
  await settle(30)
  assert.equal(confirms.length, 1)
  assert.ok(apiCalls.some((call) => call.name === 'cloudflarePurgeAll'))
})

test('重新挂载会读回已保存的设置', async () => {
  const { window, storage } = await boot()
  window.document.getElementById('zone-id').value = 'zone-1'
  window.document.getElementById('cf-token').value = 'token-1'
  window.document.getElementById('site-url').value = 'https://myriad.example'
  window.document.getElementById('auto-enabled').checked = true
  window.document.getElementById('auto-interval').value = '13'
  click(window, 'auto-save-btn')
  await settle(30)

  const dom = new JSDOM(`<!doctype html><html><body><div id="tapp-content">${PAGE_HTML}</div></body></html>`, {
    url: 'https://myriad.example/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  })
  const win = dom.window
  const Tapp = {
    storage: {
      async get(key) {
        return storage.has(key) ? JSON.parse(JSON.stringify(storage.get(key))) : null
      },
      async set(key, value) {
        storage.set(key, JSON.parse(JSON.stringify(value)))
        return true
      }
    },
    user: { async getRole() { return 'admin' }, async isAdmin() { return true } },
    ui: { getTheme() { return 'light' }, onThemeChange() {}, async showNotification() {}, async confirm() { return true } },
    api: async () => ({ success: true }),
    phantasiList: { async list() { return { items: [] } }, async sources() { return [] } },
    scheduler: { async register() { return {} }, async unregister() { return {} }, async get() { return null }, onTask() {} },
    lifecycle: { onReady() {} }
  }
  win.Tapp = Tapp
  win.eval(CORE_SOURCE)
  win.eval(`${UI_SOURCE}\n;window.__ui = createUi(window.CdnCacheCore)`)
  await win.__ui.mount()

  assert.equal(win.document.getElementById('zone-id').value, 'zone-1')
  assert.equal(win.document.getElementById('site-url').value, 'https://myriad.example')
  assert.equal(win.document.getElementById('auto-enabled').checked, true)
  assert.equal(win.document.getElementById('auto-interval').value, '13')
  assert.equal(win.document.getElementById('auto-state').textContent, '已开启')
})

test('界面文案跟随 Tapp.i18n 使用当前语言', async () => {
  const en = {
    'admin.title': 'CDN Cache Purge',
    'config.save': 'Save configuration',
    'auto.heading': 'Scheduled purge & auto refresh',
    'auto.stateOff': 'Disabled',
    'auto.planNone': 'No scheduled task registered',
    'auto.cardMonitor': 'Watching',
    'monitor.articles': 'New Phantasi feed items',
    'msg.found': 'Found {n} path(s) to purge and queued them'
  }
  const { window } = await boot({ i18n: en })
  assert.equal(window.document.querySelector('h1[data-i18n="admin.title"]').textContent, 'CDN Cache Purge')
  assert.equal(window.document.getElementById('save-btn').textContent, 'Save configuration')
  assert.equal(window.document.getElementById('auto-state').textContent, 'Disabled')
  assert.equal(window.document.getElementById('auto-plan').textContent, 'No scheduled task registered')
})

function formSnapshot(document) {
  return [...document.querySelectorAll('input, textarea, select')].map((node) => ({
    id: node.id, value: node.value, checked: node.checked
  }))
}

function fillValidConfig(document) {
  document.getElementById('zone-id').value = 'zone-1'
  document.getElementById('cf-token').value = 'token-1'
  document.getElementById('site-url').value = 'https://myriad.example'
}

function translated(locale, key, params = {}) {
  return DICTIONARIES[locale][key].replace(/\{(\w+)\}/g, (match, name) => params[name] == null ? match : String(params[name]))
}

function assertStaticTranslations(document, locale) {
  const dynamicIds = new Set(['resource-id-label', 'auto-status', 'auto-capability'])
  for (const node of document.querySelectorAll('[data-i18n]')) {
    if (dynamicIds.has(node.id)) continue
    const key = node.getAttribute('data-i18n')
    assert.equal(node.textContent, DICTIONARIES[locale][key], `${locale}: ${key}`)
  }
  for (const attribute of ['placeholder', 'aria-label']) {
    for (const node of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      const key = node.getAttribute(`data-i18n-${attribute}`)
      assert.equal(node.getAttribute(attribute), DICTIONARIES[locale][key], `${locale}: ${attribute} ${key}`)
    }
  }
}

for (const locale of LOCALES) {
  test(`${locale}: 实际字典挂载并切换七语，保留全部未保存表单及主题`, async (t) => {
    const { dom, window, storage, switchLocale, switchTheme } = await boot({ locale })
    t.after(() => dom.window.close())
    const { document } = window
    const get = (id) => document.getElementById(id)
    assertStaticTranslations(document, locale)
    assert.equal(get('auto-state').textContent, DICTIONARIES[locale]['auto.stateOff'])
    assert.equal(get('auto-capability').textContent, DICTIONARIES[locale]['cap.ok'])
    assert.equal(get('last-result').textContent, DICTIONARIES[locale]['purge.waiting'])
    assert.equal(get('provider-badge').textContent, DICTIONARIES[locale]['provider.cloudflare'])
    assert.equal(document.documentElement.classList.contains('dark'), true)

    for (const node of document.querySelectorAll('input, textarea')) {
      if (node.type === 'checkbox') node.checked = !node.checked
      else if (node.type === 'number') node.value = '23'
      else node.value = node.id === 'site-url' ? 'https://unsaved.example' : `unsaved-${node.id}`
    }
    get('provider').value = 'aliyun'
    get('provider').dispatchEvent(new window.Event('change'))
    get('edge-method').value = 'delete'
    get('periodic-scope').value = 'list'
    get('periodic-scope').dispatchEvent(new window.Event('change'))
    const before = formSnapshot(document)
    const storedBefore = JSON.stringify([...storage])
    switchTheme('light')
    for (const next of [...LOCALES, locale]) {
      switchLocale(next)
      assertStaticTranslations(document, next)
      assert.deepEqual(formSnapshot(document), before, `${next}: unsaved form`)
      assert.equal(JSON.stringify([...storage]), storedBefore, 'locale switch must not persist drafts')
      assert.equal(get('provider-badge').textContent, DICTIONARIES[next]['provider.aliyun'])
      assert.equal(get('aliyun-fields').hidden, false)
      assert.equal(get('resource-id-field').hidden, true)
      assert.equal(get('periodic-urls-field').hidden, false)
      assert.equal(get('save-status').textContent, DICTIONARIES[next]['config.scopeNote'])
      assert.equal(get('auto-check-result').textContent, DICTIONARIES[next]['auto.checkResultInit'])
      assert.equal(get('auto-plan').textContent, DICTIONARIES[next]['auto.planNone'])
      assert.equal(get('logs').textContent, DICTIONARIES[next]['logs.empty'])
      for (const root of [document.documentElement, document.body]) {
        assert.equal(root.classList.contains('light'), true)
        assert.equal(root.classList.contains('dark'), false)
      }
    }
    switchTheme('dark')
    assert.equal(document.body.classList.contains('dark'), true)
    // Provider options, badge, and provider-dependent resource label agree.
    for (const provider of ['cloudflare', 'edgeone', 'aliyun', 'aws']) {
      get('provider').value = provider
      get('provider').dispatchEvent(new window.Event('change'))
      assert.equal(get('provider-badge').textContent, DICTIONARIES[locale][`provider.${provider}`])
      assert.equal(get('resource-id-label').textContent, DICTIONARIES[locale][provider === 'edgeone' ? 'config.edgeZoneId' : 'config.zoneId'])
    }
  })

  test(`${locale}: 只读界面的服务商与无障碍标签随语言切换`, async (t) => {
    const { dom, window, storage, switchLocale } = await boot({ role: 'user', locale })
    t.after(() => dom.window.close())
    const { document } = window
    assert.equal(document.getElementById('public-ui').hidden, false)
    for (const next of [locale, ...LOCALES]) {
      switchLocale(next)
      assert.equal(document.getElementById('public-title').textContent, DICTIONARIES[next]['public.title'])
      assert.equal(document.querySelector('.public-providers').getAttribute('aria-label'), DICTIONARIES[next]['public.providersLabel'])
      assert.deepEqual([...document.querySelectorAll('.public-providers span')].map((node) => node.textContent),
        ['cloudflare', 'edgeone', 'aliyun', 'aws'].map((provider) => DICTIONARIES[next][`provider.${provider}`]))
      assert.equal(storage.size, 0)
    }
  })
}

test('缺失或抛错的翻译回退到原始中文，而不是上一语言', async (t) => {
  const { dom, window, switchLocale } = await boot({ locale: 'en-US' })
  t.after(() => dom.window.close())
  const { document } = window
  const assertFallback = () => {
    assert.equal(document.getElementById('save-btn').textContent, '保存配置')
    assert.equal(document.getElementById('cf-token').placeholder, '仅授予 Zone.Cache Purge')
    assert.equal(document.querySelector('.public-providers').getAttribute('aria-label'), '支持的 CDN 服务商')
    assert.equal(document.querySelector('option[value="aliyun"]').textContent, '阿里云 CDN')
  }
  switchLocale('missing', {})
  assertFallback()
  switchLocale('fr-FR', DICTIONARIES['fr-FR'])
  assert.equal(document.getElementById('save-btn').textContent, DICTIONARIES['fr-FR']['config.save'])
  window.Tapp.i18n.t = () => { throw new Error('bridge unavailable') }
  switchLocale('de-DE')
  assertFallback()
})

test('保存与刷新完成状态在七语切换后保留，不恢复初始文案', async (t) => {
  const { dom, window, switchLocale } = await boot({ locale: 'en-US' })
  t.after(() => dom.window.close())
  const { document } = window
  fillValidConfig(document)
  click(window, 'save-btn')
  await settle()
  click(window, 'auto-save-btn')
  await settle(30)
  document.getElementById('urls').value = 'https://myriad.example/page'
  click(window, 'purge-urls-btn')
  await settle(30)
  for (const locale of LOCALES) {
    switchLocale(locale)
    assert.equal(document.getElementById('save-status').textContent, DICTIONARIES[locale]['status.saved'])
    assert.equal(document.getElementById('auto-status').textContent, DICTIONARIES[locale]['status.saved'])
    assert.equal(document.getElementById('last-result').textContent, DICTIONARIES[locale]['msg.purgeSuccess'])
  }
})

for (const scenario of [
  { result: { checked: false }, key: 'msg.checkDisabled' },
  { result: { count: 3, reason: 'Phantasi 新订阅条目 +3 · 订阅源列表已变更' }, key: 'msg.found', reason: (locale) => translated(locale, 'reason.articles', { n: 3 }) + ' · ' + translated(locale, 'reason.sources') },
  { result: { count: 0, reason: '首次运行（已记录基线，不补刷历史内容）' }, key: 'msg.none', reason: (locale) => translated(locale, 'reason.firstInit') },
  { result: { count: 0, reason: 'Unknown provider detail' }, key: 'msg.none', reason: () => 'Unknown provider detail' },
  { error: true, key: 'msg.checkFailed' }
]) {
  test(`核对 ${scenario.key} 及原因在切换后重新翻译，不倒退到核对中`, async (t) => {
    const { dom, window, core, switchLocale } = await boot({ locale: 'zh-CN' })
    t.after(() => dom.window.close())
    let complete
    core.evaluate = () => new Promise((resolve, reject) => {
      complete = () => scenario.error ? reject(new Error('test failure')) : resolve(scenario.result)
    })
    click(window, 'auto-check-btn')
    await settle()
    switchLocale('en-US')
    assert.equal(window.document.getElementById('auto-check-result').textContent, DICTIONARIES['en-US']['msg.checking'])
    complete()
    await settle()
    for (const locale of LOCALES) {
      switchLocale(locale)
      const expected = translated(locale, scenario.key, { n: scenario.result?.count }) + (scenario.reason ? `（${scenario.reason(locale)}）` : '')
      assert.equal(window.document.getElementById('auto-check-result').textContent, expected)
      assert.equal(window.document.getElementById('auto-check-btn').disabled, false)
    }
  })
}

test('原始队列跳过原因覆盖旧的提交中状态，异常也不遗留提交中', async (t) => {
  const { dom, window, core, storage, switchLocale } = await boot({ locale: 'en-US' })
  t.after(() => dom.window.close())
  fillValidConfig(window.document)
  storage.set(core.QUEUE_KEY, { paths: ['https://myriad.example/'], from: 'test' })
  await window.__ui.refresh({ fill: false })
  core.flushPending = async () => ({ skipped: true, reason: 'Provider-specific raw reason' })
  click(window, 'auto-flush-btn')
  await settle()
  for (const locale of LOCALES) {
    switchLocale(locale)
    assert.equal(window.document.getElementById('auto-check-result').textContent, 'Provider-specific raw reason')
  }
  core.flushPending = async () => { throw new Error('test queue failure') }
  click(window, 'auto-flush-btn')
  await settle()
  for (const locale of LOCALES) {
    switchLocale(locale)
    assert.equal(window.document.getElementById('auto-check-result').textContent, DICTIONARIES[locale]['msg.queueIncomplete'])
  }
})

test('自动化时间和日志日期使用宿主当前语言，保留历史原文', async (t) => {
  const { dom, window, core, storage, switchLocale } = await boot({ locale: 'zh-CN' })
  t.after(() => dom.window.close())
  const timestamp = Date.parse('2026-09-18T13:24:35Z')
  storage.set(core.AUTO_KEY, {
    lastCheckAt: timestamp, lastSubmitAt: timestamp,
    logs: [{ ok: true, title: '历史原文', detail: 'opaque detail', time: new Date(timestamp).toISOString() }]
  })
  storage.set(core.LOG_KEY, [{ ok: true, title: 'Historical title', time: new Date(timestamp).toISOString() }])
  await window.__ui.refresh({ fill: false })
  for (const locale of LOCALES) {
    switchLocale(locale)
    const date = new window.Date(timestamp).toLocaleString(locale)
    assert.equal(window.document.getElementById('auto-last-check').textContent, date)
    assert.equal(window.document.getElementById('auto-last-submit').textContent, date)
    assert.deepEqual([...window.document.querySelectorAll('.log-time')].map((node) => node.textContent),
      [DICTIONARIES[locale]['label.auto'] + ' · ' + date, DICTIONARIES[locale]['label.manual'] + ' · ' + date])
    assert.deepEqual([...window.document.querySelectorAll('.log-title')].map((node) => node.textContent), ['历史原文', 'Historical title'])
  }
  window.Tapp.i18n.getLocale = () => 'invalid_locale'
  assert.doesNotThrow(() => switchLocale('en-US'))
  assert.equal(window.document.getElementById('auto-last-check').textContent, new window.Date(timestamp).toLocaleString())
  window.Tapp.i18n.getLocale = () => { throw new Error('bridge unavailable') }
  assert.doesNotThrow(() => switchLocale('fr-FR'))
})
