const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const player = require('../page/player.js');

function fakeEl() {
  return {
    attrs: {},
    textContent: '',
    placeholder: '',
    'aria-label': '',
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name]; },
  };
}

function setup(table) {
  const input = fakeEl();
  const hint = fakeEl();
  global.document = {
    getElementById: (id) => (id === 'player-input' ? input : id === 'player-platform-hint' ? hint : null),
  };
  global.MinecraftHub = {
    i18nT: (key, params, fallback) => (table[key] !== undefined ? table[key] : fallback),
  };
  return { input, hint };
}

test('switching player platform updates placeholder, aria and hint markers', () => {
  const table = {
    'player.inputPlaceholder': 'Enter a Java player name or UUID',
    'player.inputPlaceholderBedrock': 'Enter an Xbox Gamertag, XUID or Floodgate UUID',
    'player.inputPlaceholderNetease': 'Enter a NetEase player UID',
    'player.hintJava': 'Java hint',
    'player.hintBedrock': 'Bedrock hint',
    'player.hintNetease': 'NetEase hint',
  };
  const { input, hint } = setup(table);

  player.applyPlatformCopy('bedrock');
  assert.equal(input.attrs['data-i18n-placeholder'], 'player.inputPlaceholderBedrock');
  assert.equal(input.attrs['data-i18n-aria'], 'player.inputPlaceholderBedrock');
  assert.equal(input.placeholder, table['player.inputPlaceholderBedrock']);
  assert.equal(input.attrs['aria-label'], table['player.inputPlaceholderBedrock']);
  assert.equal(hint.attrs['data-i18n'], 'player.hintBedrock');
  assert.equal(hint.textContent, table['player.hintBedrock']);

  player.applyPlatformCopy('netease');
  assert.equal(input.attrs['data-i18n-placeholder'], 'player.inputPlaceholderNetease');
  assert.equal(input.attrs['data-i18n-aria'], 'player.inputPlaceholderNetease');
  assert.equal(hint.attrs['data-i18n'], 'player.hintNetease');
  assert.equal(hint.textContent, table['player.hintNetease']);

  player.applyPlatformCopy('java');
  assert.equal(input.attrs['data-i18n-placeholder'], 'player.inputPlaceholder');
  assert.equal(input.attrs['data-i18n-aria'], 'player.inputPlaceholder');
  assert.equal(hint.attrs['data-i18n'], 'player.hintJava');
  assert.equal(hint.textContent, table['player.hintJava']);
});

test('locale change re-applies the active platform copy without touching the query', () => {
  const src = fs.readFileSync(path.join(__dirname, '../page/player.js'), 'utf8');
  assert.match(
    src,
    /function onLocaleChange\(\)\{applyPlatformCopy\(platform\);if\(current\)renderProfile\(current\)\}/,
    'onLocaleChange must re-apply the selected platform copy',
  );
});
