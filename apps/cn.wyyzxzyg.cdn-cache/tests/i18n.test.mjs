import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

// Myriad preview/frontend/src/i18n/parseLocale.shared.js: isLocale().
const LOCALES = ['de-DE', 'en-US', 'fr-FR', 'ja-JP', 'ko-KR', 'zh-CN', 'zh-TW']
const APP = new URL('../', import.meta.url)
const json = async (path) => JSON.parse(await readFile(new URL(path, APP), 'utf8'))
const dictionaries = Object.fromEntries(await Promise.all(LOCALES.map(async (locale) => [locale, await json(`i18n/${locale}.json`)])))
const placeholders = (text) => [...text.matchAll(/\{([\w]+)\}/g)].map((match) => match[1]).sort()

test('字典覆盖 Myriad 当前支持的全部七种语言', async () => {
  assert.deepEqual((await readdir(new URL('i18n/', APP))).sort(), LOCALES.map((locale) => `${locale}.json`))
})

test('七语字典的键、非空文本和占位符一致', () => {
  const source = dictionaries['en-US']
  for (const [locale, dict] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(source).sort(), locale)
    for (const [key, text] of Object.entries(dict)) {
      assert.equal(typeof text, 'string', `${locale}: ${key}`)
      assert.ok(text.trim() && text !== key, `${locale}: ${key}`)
      assert.deepEqual(placeholders(text), placeholders(source[key]), `${locale}: ${key}`)
    }
  }
})

test('页面引用的静态键和动态枚举均有翻译', async () => {
  const html = await readFile(new URL('page.html', APP), 'utf8')
  const ui = await readFile(new URL('page/ui.js', APP), 'utf8')
  const used = new Set()
  for (const match of html.matchAll(/data-i18n(?:-placeholder|-aria-label)?="([^"]+)"/g)) used.add(match[1])
  for (const match of ui.matchAll(/\bt\('([\w.-]+)'/g)) if (!match[1].endsWith('.')) used.add(match[1])
  for (const match of ui.matchAll(/\bstatus\('[^']+',\s*'([\w.-]+)'/g)) used.add(match[1])
  for (const code of ['site.https', 'site.url', 'zone', 'cftoken', 'edgeone', 'aliyun', 'aws', 'awsdist', 'autosite']) used.add(`error.${code}`)
  for (const kind of ['info', 'success', 'warning', 'error']) used.add(`notify.${kind}`)
  for (const provider of ['cloudflare', 'edgeone', 'aliyun', 'aws']) used.add(`provider.${provider}`)
  for (const [locale, dict] of Object.entries(dictionaries)) {
    for (const key of used) assert.ok(Object.hasOwn(dict, key), `${locale}: missing ${key}`)
  }
})

test('应用及商店元信息覆盖六种非默认语言且段落正确换行', async () => {
  const manifest = await json('manifest.json')
  const catalog = await json('catalog.json')
  const nonDefault = LOCALES.filter((locale) => locale !== 'zh-CN')
  assert.equal(manifest.version, '1.3.0')
  assert.deepEqual(Object.keys(manifest.locales).sort(), nonDefault)
  assert.deepEqual(Object.keys(catalog.locales).sort(), nonDefault)
  for (const locale of nonDefault) {
    assert.ok(manifest.locales[locale].name.trim(), locale)
    assert.ok(manifest.locales[locale].description.trim(), locale)
  }
  for (const metadata of [catalog, ...Object.values(catalog.locales)]) {
    assert.ok(metadata.long_description.includes('\n\n'))
    assert.ok(!metadata.long_description.includes('\\n'))
  }
})
